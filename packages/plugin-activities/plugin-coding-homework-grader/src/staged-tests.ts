import { randomUUID } from "node:crypto";
import type { PluginGradingDeferredResult, PluginGradingResult, StagedTestGrading, TestGradingUnitContext, TestReviewRecovery } from "@cognelo/activity-sdk/server";
import { AppError, getTeacherAttemptAiFeedbackReview, gradingReviewRevision } from "@cognelo/core";
import { prisma as core } from "@cognelo/db";
import { prisma } from "./db-client";
import { HomeworkIsolationReview } from "./function-isolation";
import { runSavedHomeworkTests } from "./function-test-service";
import { homeworkTestPlan, type HomeworkPlannedTest, type HomeworkTestResult, type HomeworkTestRun } from "./function-tests";
import { readHomeworkTestContext } from "./test-context";
import { homeworkGradingPolicy } from "./rubric";
import { createHomeworkFeedbackDraft, homeworkReviewSubmission, isolationReview, scoredHomeworkTests, suitesToRun } from "./rubric-grading";
import { homeworkTestReviewOwner, manualHomeworkTestReview, readStoredTestReview, scoreManualTestReview, testReviewDecisionSchema, type StoredTestReview } from "./manual-test-review";
import { isProvided } from "./provided-targets";
import { savedProvidedTargets } from "./saved-provided-targets";

type Member = {
  attemptId: string; submissionId: string; updatedAt: string;
  result: PluginGradingResult | PluginGradingDeferredResult; reviewRecovery?: TestReviewRecovery;
};
type Prepared = { assignmentVersion: string; referenceVersion: string; sourceId: string; members: Member[]; report: HomeworkTestRun;
  unscored?: Record<string, unknown>; previousReviewRevision?: string | null; manualReview?: StoredTestReview };
const changed = () => new AppError(409, "HOMEWORK_GRADING_CONFLICT", "The homework, team hand-in or grade changed. Refresh and rerun the tests.");

async function gradingInputs({ user, courseId, activityId, teamId, targets }: TestGradingUnitContext) {
  const assignment = await prisma.pluginCodingHomeworkAssignment.findUniqueOrThrow({ where: { activityId } });
  const reference = await prisma.pluginCodingHomeworkTeacherSolution.findUniqueOrThrow({ where: { ownerKind_ownerId: { ownerKind: "course_activity", ownerId: activityId } }, select: { updatedAt: true } });
  const provided = await savedProvidedTargets(activityId);
  const suites = suitesToRun(homeworkGradingPolicy(assignment.settings)).filter(suite => !isProvided(provided, suite.filePath, suite.name));
  if (!suites.length) throw new AppError(409, "HOMEWORK_TESTS_INCOMPLETE", "No eligible function tests are configured.");
  const members = await Promise.all(targets.map(async target => {
    const context = { user, courseId, activityId, groupId: target.groupId, coreAttemptId: target.attemptId, pluginAttemptRef: target.pluginAttemptRef };
    const { attempt, submission } = await homeworkReviewSubmission(context);
    const [grade, review, draft] = await Promise.all([
      core.grade.findUnique({ where: { gradebookItemId_participantId: { gradebookItemId: attempt.gradebookItemId, participantId: attempt.participantId } }, select: { updatedAt: true } }),
      getTeacherAttemptAiFeedbackReview(user, courseId, attempt.id), createHomeworkFeedbackDraft(context)
    ]);
    return { attempt, submission, draft, previous: review.feedback, gradingReviews: review.gradingReviews,
      expected: { attemptUpdatedAt: attempt.updatedAt.toISOString(), gradeUpdatedAt: grade?.updatedAt.toISOString() ?? null } };
  }));
  const first = members[0].submission;
  const sourceId = first.sharedSourceId ?? first.id;
  if (teamId && !first.sharedSourceId || members.some(m => (m.submission.workspace?.teamId ?? undefined) !== teamId ||
    (m.submission.sharedSourceId ?? m.submission.id) !== sourceId)) throw changed();
  const owner = await homeworkTestReviewOwner(first);
  const testContext = await readHomeworkTestContext(first);
  return { assignment, reference, suites, members, first, sourceId, owner, testContext };
}

export const stagedHomeworkTests: StagedTestGrading = {
  async prepare({ signal, report: progress, ...scope }) {
    const { assignment, reference, suites, members, first, sourceId, owner, testContext } = await gradingInputs(scope);
    const files = first.sharedSourceId ? await prisma.pluginCodingHomeworkSubmissionFile.findMany({ where: { submissionId: sourceId }, orderBy: { path: "asc" } }) : first.files;
    const cases: HomeworkTestResult[] = [];
    const plannedCases: HomeworkPlannedTest[] = [];
    let result: Awaited<ReturnType<typeof runSavedHomeworkTests>> | undefined;
    let isolation: HomeworkIsolationReview | undefined;
    try { result = await runSavedHomeworkTests(scope.activityId, assignment.languageKey, suites, files,
      { cases, plannedCases, globalContext: testContext.code, signal, report: progress }); }
    catch (error) {
      signal.throwIfAborted();
      if (!(error instanceof HomeworkIsolationReview)) throw error;
      isolation = error;
    }
    signal.throwIfAborted();
    const report: HomeworkTestRun = { cases, plannedCases, testContextRevision: testContext.revision, assignmentVersion: assignment.updatedAt.toISOString(), finishedAt: new Date().toISOString(),
      ...(isolation && { interrupted: true, error: isolation.message }) };
    const prepared: Prepared = { assignmentVersion: assignment.updatedAt.toISOString(), referenceVersion: reference.updatedAt.toISOString(), sourceId, report,
      previousReviewRevision: readStoredTestReview(owner.metadata)?.revision ?? null,
      ...(result?.testScore === null && { unscored: { testResults: result.testResults, privateTestCases: result.privateTestCases, finishedAt: report.finishedAt } }),
      members: members.map(m => {
        const review = m.gradingReviews.find(item => item.reasonCode === "coding-homework-grader.isolation" && item.testItemAttemptId === null);
        const affectedFunction = review?.message.match(/isolating (\S+) loses required context/)?.[1];
        const recoveredCases = cases.filter(item => item.name === affectedFunction && item.weight);
        const revision = review && testContext.code && result?.testScore != null && recoveredCases.length &&
          recoveredCases.every(item => item.execution && item.execution.status !== "Compilation Error") ? gradingReviewRevision([review]) : null;
        return { attemptId: m.attempt.id, submissionId: m.submission.id, updatedAt: m.submission.updatedAt.toISOString(),
          reviewRecovery: revision && review ? { reasonCode: review.reasonCode, revision } : undefined,
          result: isolation ? { deferred: true, reason: isolation.message, reviewRequired: isolationReview(isolation, m.submission.id) } :
            result && result.testScore !== null ? scoredHomeworkTests(m.draft, m.previous, result, report, m.expected) :
            { deferred: true, reason: "Unscored function test results are available in Review and grade." } };
      })
    };
    return { payload: prepared, reviewReason: isolation?.message, feedbackByAttempt: Object.fromEntries(prepared.members.flatMap(m =>
      "deferred" in m.result || !m.result.componentFeedback ? [] : [[m.attemptId, m.result.componentFeedback.feedback]])),
      reviewRecoveryByAttempt: Object.fromEntries(prepared.members.flatMap(m => m.reviewRecovery ? [[m.attemptId, m.reviewRecovery]] : [])) };
  },
  async prepareManualReview(scope) {
    const { assignment, reference, suites, members, sourceId, owner, testContext } = await gradingInputs(scope);
    const picked = members.find(member => member.attempt.id === scope.attemptId);
    if (!picked) throw changed();
    const assignmentVersion = assignment.updatedAt.toISOString();
    const displayed = manualHomeworkTestReview(picked.submission.metadata, owner.metadata, homeworkTestPlan(suites), assignmentVersion,
      { shared: Boolean(picked.submission.sharedSourceId), feedback: picked.previous });
    const { version, outcomes } = testReviewDecisionSchema.parse(scope.decision);
    if (!displayed || displayed.review.version !== version) throw changed();
    const score = scoreManualTestReview(displayed.review, outcomes);
    const reviewedFunctions = new Set(displayed.review.cases.filter((_, index) => outcomes[index]).map(({ test }) => test.name));
    const prepared: Prepared = {
      assignmentVersion, referenceVersion: reference.updatedAt.toISOString(), sourceId,
      report: { cases: [], finishedAt: new Date().toISOString(), testContextRevision: testContext.revision },
      previousReviewRevision: displayed.stored?.revision ?? null,
      manualReview: { planKey: displayed.planKey, revision: randomUUID(), outcomes, completed: displayed.completed },
      members: members.map(member => {
        const review = member.gradingReviews.find(item => item.reasonCode === "coding-homework-grader.isolation" && item.testItemAttemptId === null);
        const affected = review?.message.match(/isolating (\S+) loses required context/)?.[1];
        const revision = score && review && affected && reviewedFunctions.has(affected) ? gradingReviewRevision([review]) : null;
        return { attemptId: member.attempt.id, submissionId: member.submission.id, updatedAt: member.submission.updatedAt.toISOString(),
          reviewRecovery: revision && review ? { reasonCode: review.reasonCode, revision } : undefined,
          result: score ? scoredHomeworkTests(member.draft, member.previous, score, undefined, member.expected, Boolean(displayed.completed))
            : { deferred: true, reason: "Test outcomes saved. The test score is pending." } };
      })
    };
    return { payload: prepared, audit: { handInId: sourceId, planKey: displayed.planKey, outcomeRevision: prepared.manualReview?.revision,
      previousOutcomes: displayed.review.outcomes, outcomes, completed: Boolean(score) } };
  },
  async publish({ activityId, targets, payload, transaction }) {
    const prepared = payload as Prepared;
    if (targets.length !== prepared.members.length) throw changed();
    const [source] = await transaction.query<Array<{ revision: string | null; reviewRevision: string | null }>>`
      SELECT metadata#>>'{privateTestContext,revision}' AS revision, metadata#>>'{privateTestCaseReview,revision}' AS "reviewRevision" FROM "PluginCodingHomeworkSubmission"
      WHERE id=${prepared.sourceId} AND "activityId"=${activityId} AND status<>'cancelled' AND NOT(metadata ? 'deletion')
      FOR UPDATE`;
    if (!source || source.revision !== (prepared.report.testContextRevision ?? null) ||
      source.reviewRevision !== (prepared.previousReviewRevision ?? null)) throw changed();
    for (const member of prepared.members) {
      if (!targets.some(t => t.attemptId === member.attemptId && t.pluginAttemptRef === member.submissionId)) throw changed();
      const rows = await transaction.query<Array<{ id: string }>>`SELECT s.id FROM "PluginCodingHomeworkSubmission" s
        JOIN "PluginCodingHomeworkAssignment" a ON a."activityId"=s."activityId"
        WHERE s.id=${member.submissionId} AND s."coreAttemptId"=${member.attemptId}
        AND s."activityId"=a."activityId" AND a."activityId"=${activityId} AND a."updatedAt"=${new Date(prepared.assignmentVersion)}
        AND EXISTS (SELECT 1 FROM "PluginCodingHomeworkTeacherSolution" ref WHERE ref."ownerKind"='course_activity' AND ref."ownerId"=a."activityId" AND ref."updatedAt"=${new Date(prepared.referenceVersion)})
        AND s."updatedAt"=${new Date(member.updatedAt)} AND COALESCE(s."sharedSourceId",s.id)=${prepared.sourceId}
        AND s.kind='final' AND s.status<>'cancelled' AND NOT(s.metadata ? 'deletion')
        AND (s."workspaceMemberId" IS NULL OR EXISTS (SELECT 1 FROM "PluginCodingHomeworkWorkspaceMember" m
          JOIN "PluginCodingHomeworkWorkspace" w ON w.id=m."workspaceId" WHERE m.id=s."workspaceMemberId"
          AND m."currentSubmissionId"=s.id AND w."currentSubmissionId"=s."sharedSourceId"))
        FOR UPDATE OF s`;
      if (rows.length !== 1) throw changed();
      if (!prepared.manualReview) await transaction.execute`UPDATE "PluginCodingHomeworkSubmission"
        SET metadata=metadata || ${JSON.stringify({ privateLatestTestRun: prepared.report, ...(prepared.unscored && { unscoredTestRun: prepared.unscored }) })}::jsonb, "updatedAt"=now()
        WHERE id=${member.submissionId}`;
    }
    if (prepared.manualReview || source.reviewRevision !== null && !prepared.report.interrupted) await transaction.execute`UPDATE "PluginCodingHomeworkSubmission"
      SET metadata=CASE WHEN ${Boolean(prepared.manualReview)}
        THEN metadata || ${JSON.stringify({ privateTestCaseReview: prepared.manualReview })}::jsonb
        ELSE metadata-'privateTestCaseReview' END, "updatedAt"=now()
      WHERE id=${prepared.sourceId}`;
    return prepared.members.map(({ attemptId, result, reviewRecovery }) => ({ attemptId, result, reviewRecovery }));
  }
};
