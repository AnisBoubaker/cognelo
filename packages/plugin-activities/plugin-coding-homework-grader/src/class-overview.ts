import type { GradebookActionContext } from "@cognelo/activity-sdk/server";
import type { ActivityClassAssessmentOverview } from "@cognelo/contracts";
import { hashAiFeedbackValue } from "@cognelo/core";
import { prisma } from "./db-client";
import { record } from "./file-preparation";
import { homeworkTestPlan, type HomeworkPlannedTest, type HomeworkTestOverrides, type HomeworkTestRun } from "./function-tests";
import { currentHomeworkReportTargets } from "./gradebook-actions";
import { selectedComponents } from "./grading-components";
import { manualHomeworkTestReview } from "./manual-test-review";
import { isProvided } from "./provided-targets";
import { homeworkGradingPolicy, isHomeworkFeedback, type HomeworkCriterion, type HomeworkRubricFeedback, type HomeworkRubricScore } from "./rubric";
import { suitesToRun } from "./rubric-grading";
import { savedProvidedTargets } from "./saved-provided-targets";

type HandInRow = {
  id: string; sharedSourceId: string | null; metadata: unknown; sourceMetadata: unknown; feedback: unknown;
};
type HandIn = HandInRow & { feedback: HomeworkRubricFeedback[]; members: number; run?: HomeworkTestRun };
type CaseOutcome = "passed" | "failed" | "skipped" | "notRun";
const caseKey = ({ filePath, name, title }: HomeworkPlannedTest) => JSON.stringify([filePath, name, title]);

function latestRun(metadata: unknown) {
  const run = record(record(metadata).privateLatestTestRun);
  return typeof run.finishedAt === "string" && Array.isArray(run.cases) ? run as HomeworkTestRun : undefined;
}

function groupHandIns(rows: HandInRow[]) {
  const handIns = new Map<string, HandIn>();
  for (const row of rows) {
    const key = row.sharedSourceId ?? row.id;
    const run = latestRun(row.metadata);
    const current = handIns.get(key) ?? { ...row, feedback: [], members: 0 };
    if (run && (!current.run || run.finishedAt > current.run.finishedAt)) {
      current.run = run;
      current.metadata = row.metadata;
    }
    if (isHomeworkFeedback(row.feedback)) current.feedback.push(row.feedback);
    current.members++;
    handIns.set(key, current);
  }
  return [...handIns.values()];
}

function caseOutcomes(handIn: HandIn, plan: HomeworkPlannedTest[], assignmentVersion: string) {
  const previous = handIn.feedback[0];
  // Preserve unanimous legacy decisions without treating one teammate's older override as a team verdict.
  const candidates = handIn.feedback.map(feedback => feedback.privateTestOverrides ?? {});
  const legacyOverrides: HomeworkTestOverrides = candidates.length === handIn.members &&
    candidates.every(candidate => hashAiFeedbackValue(candidate) === hashAiFeedbackValue(candidates[0])) ? candidates[0] : {};
  const feedback = previous && { ...previous, privateTestOverrides: legacyOverrides };
  const manual = manualHomeworkTestReview(handIn.metadata, handIn.sourceMetadata, plan, assignmentVersion,
    { shared: Boolean(handIn.sharedSourceId), feedback })?.review;
  const unscored = record(record(handIn.metadata).unscoredTestRun).privateTestCases;
  const results = handIn.run?.cases ?? previous?.privateTestCases ?? (Array.isArray(unscored) ? unscored as HomeworkTestRun["cases"] : []);
  const cases = manual?.cases ?? results.map(test => ({ test, assessed: test.referencePassed !== false }));
  const decisions = manual?.outcomes ?? legacyOverrides;
  const remaining = cases.map((entry, index) => ({ ...entry, decision: decisions[index] }));
  return plan.map((item): CaseOutcome => {
    const index = remaining.findIndex(({ test }) => caseKey(test) === caseKey(item) &&
      (test.expectedOutput === undefined || test.expectedOutput === item.expectedOutput) &&
      (test.outputMatchMode === undefined || test.outputMatchMode === (item.outputMatchMode ?? "exact")));
    if (index < 0) return "notRun";
    const [{ test, assessed, decision }] = remaining.splice(index, 1);
    if (decision) return decision;
    if (test.skippedReason) return "skipped";
    if (!assessed || test.referencePassed === false || test.execution === null) return "notRun";
    return test.passed ? "passed" : "failed";
  });
}

function criterionScore(rubric: HomeworkRubricScore, id: string) {
  const score = rubric.criteria.find(criterion => criterion.id === id)?.scorePercent;
  return typeof score === "number" && Number.isFinite(score) && score >= 0 && score <= 100 ? score : null;
}

function summarizeCriterion(criterion: HomeworkCriterion, scores: Array<number | null>) {
  const recorded = scores.filter((score): score is number => score !== null);
  const bands = [0, 0, 0, 0, 0];
  for (const score of recorded) bands[Math.min(4, Math.floor(score / 20))]++;
  return { id: criterion.id, title: criterion.title, weightPercent: criterion.weightPercent, count: recorded.length,
    average: recorded.length ? recorded.reduce((total, score) => total + score, 0) / recorded.length : null, bands };
}

export async function homeworkClassOverview(context: GradebookActionContext): Promise<ActivityClassAssessmentOverview> {
  const activityId = context.activity.id;
  const [assignment, targets, provided] = await Promise.all([
    prisma.pluginCodingHomeworkAssignment.findUnique({ where: { activityId }, select: { settings: true, updatedAt: true } }),
    currentHomeworkReportTargets(context),
    savedProvidedTargets(activityId)
  ]);
  if (!assignment) return { handIns: 0, tests: [], rubrics: [] };
  const rows = targets.length ? await prisma.$queryRaw<HandInRow[]>`
    SELECT s.id,s."sharedSourceId",
      jsonb_build_object('privateLatestTestRun',s.metadata->'privateLatestTestRun','unscoredTestRun',s.metadata->'unscoredTestRun') AS metadata,
      jsonb_build_object('privateTestCaseReview',COALESCE(source.metadata,s.metadata)->'privateTestCaseReview',
        'sharedCodeRubric',source.metadata->'sharedCodeRubric') AS "sourceMetadata",
      COALESCE(g."normalizedResult"->'studentFeedback',a.metadata->'teacherFeedback') AS feedback
    FROM "PluginCodingHomeworkSubmission" s
    JOIN "CourseGroupActivity" ga ON ga."activityId"=s."activityId" AND ga."groupId"=s."groupId"
    LEFT JOIN "PluginCodingHomeworkSubmission" source ON source.id=s."sharedSourceId"
    LEFT JOIN "ActivityAttempt" a ON a.id=s."coreAttemptId"
    LEFT JOIN "Grade" g ON g."gradebookItemId"=a."gradebookItemId" AND g."participantId"=a."participantId" AND g."isActive"
      AND (g."selectedAttemptId"=a.id OR g."selectedAttemptId" IS NULL AND g.source IN ('manual','override'))
    WHERE s.id=ANY(${targets.map(target => target.submissionId)}::text[])
      AND (a.id IS NULL OR a."assessmentMode"::text=CASE WHEN ga.metadata->>'assessmentMode' IN ('formative','formative_ai') THEN 'formative' ELSE 'summative' END)
    ORDER BY s.id` : [];
  const handIns = groupHandIns(rows);
  const policy = homeworkGradingPolicy(assignment.settings);
  const enabled = selectedComponents(policy, true);
  const plan = policy.enabled ? homeworkTestPlan(suitesToRun(policy).filter(suite => !isProvided(provided, suite.filePath, suite.name))) : [];
  const tests = plan.map((test, index) => ({ id: String(index), title: test.title, functionName: test.name, filePath: test.filePath,
    scored: (test.weight ?? 0) > 0, passed: 0, failed: 0, skipped: 0, notRun: 0 }));
  for (const handIn of handIns) {
    caseOutcomes(handIn, plan, assignment.updatedAt.toISOString()).forEach((outcome, index) => { tests[index][outcome]++; });
  }
  const rubrics: ActivityClassAssessmentOverview["rubrics"] = [];
  if (policy.enabled && enabled.code && policy.code.criteria.length) {
    const policyHash = hashAiFeedbackValue(policy.code);
    rubrics.push({ kind: "code", criteria: policy.code.criteria.map(criterion => summarizeCriterion(criterion, handIns.map(handIn => {
      const shared = record(record(handIn.sourceMetadata).sharedCodeRubric);
      const code = record(shared.code);
      if (handIn.sharedSourceId && shared.policyHash === policyHash && Array.isArray(code.criteria)) {
        return criterionScore(code as HomeworkRubricScore, criterion.id);
      }
      const scores = handIn.feedback.map(feedback => criterionScore(feedback.code, criterion.id)).filter(score => score !== null);
      return scores.length && scores.every(score => score === scores[0]) ? scores[0] : null;
    }))) });
  }
  if (policy.enabled && enabled.questions && policy.questions.criteria.length) {
    rubrics.push({ kind: "answers", criteria: policy.questions.criteria.map(criterion => summarizeCriterion(criterion, rows.map(({ feedback }) => {
      if (!isHomeworkFeedback(feedback)) return null;
      const scores = feedback.questions.map(question => criterionScore(question, criterion.id)).filter(score => score !== null);
      return scores.length ? scores.reduce((total, score) => total + score, 0) / scores.length : null;
    }))) });
  }
  return { handIns: handIns.length, tests, rubrics };
}
