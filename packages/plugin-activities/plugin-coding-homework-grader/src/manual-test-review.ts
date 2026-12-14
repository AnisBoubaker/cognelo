import { z } from "zod";
import type { PluginRouteDefinition } from "@cognelo/activity-sdk/server";
import { AppError, assertCanGradeGroup, hashAiFeedbackValue, saveTestUnitReview } from "@cognelo/core";
import { prisma as core } from "@cognelo/db";
import { prisma } from "./db-client";
import { record } from "./file-preparation";
import { homeworkFunctionTestScore, type HomeworkFunctionResult, type HomeworkManualTestReview,
  type HomeworkPlannedTest, type HomeworkTestOverrides, type HomeworkTestResult, type HomeworkTestRun } from "./function-tests";
import { isHomeworkFeedback } from "./rubric";

const completedCaseSchema = z.object({
  filePath: z.string(), name: z.string(), title: z.string(), passed: z.boolean()
}).passthrough() as z.ZodType<HomeworkTestResult>;

const storedSchema = z.object({
  planKey: z.string().length(64),
  revision: z.uuid(),
  outcomes: z.record(z.string().regex(/^(0|[1-9][0-9]?)$/), z.enum(["passed", "failed"])),
  completed: z.object({ cases: z.array(completedCaseSchema).min(1), finishedAt: z.string().optional() }).optional()
});
export const testReviewDecisionSchema = z.object({ version: z.string().length(64), outcomes: storedSchema.shape.outcomes }).strict();
const inputSchema = testReviewDecisionSchema.extend({ attemptId: z.string().min(1).max(120) }).strict();
export type StoredTestReview = z.infer<typeof storedSchema>;

export function readStoredTestReview(metadata: unknown) {
  return storedSchema.safeParse(record(metadata).privateTestCaseReview).data ?? null;
}

export async function homeworkTestReviewOwner(submission: { id: string; sharedSourceId: string | null; activityId: string; groupId: string; metadata: unknown }) {
  if (!submission.sharedSourceId) return submission;
  const source = await prisma.pluginCodingHomeworkSubmission.findFirst({
    where: { id: submission.sharedSourceId, activityId: submission.activityId, groupId: submission.groupId, kind: "team_source", status: { not: "cancelled" } },
    select: { id: true, metadata: true }
  });
  if (!source || record(source.metadata).deletion) throw new AppError(409, "HOMEWORK_GRADING_CONFLICT", "The team hand-in changed.");
  return source;
}

export function manualHomeworkTestReview(metadata: unknown, ownerMetadata: unknown, configured: HomeworkPlannedTest[], assignmentVersion: string,
  options: { shared?: boolean; feedback?: unknown } = {}) {
  const value = record(metadata);
  const savedRun = record(value.privateLatestTestRun);
  const run = typeof savedRun.finishedAt === "string" && Array.isArray(savedRun.cases) ? savedRun as HomeworkTestRun : undefined;
  const stored = readStoredTestReview(ownerMetadata);
  const feedback = isHomeworkFeedback(options.feedback) ? options.feedback : undefined;
  if (!configured.length) return null;
  const archivedPlan = run?.assignmentVersion === assignmentVersion ? run?.plannedCases : undefined;
  const interrupted = run?.interrupted && (!stored?.completed?.finishedAt || run.finishedAt > stored.completed.finishedAt);
  const completed = options.shared && !interrupted
    ? stored?.completed ?? (run?.cases.length ? { cases: run.cases, finishedAt: run.finishedAt }
      : feedback?.privateTestCases?.length ? { cases: feedback.privateTestCases, finishedAt: feedback.privateGradedTestRunAt } : undefined)
    : undefined;
  if (completed) {
    const cases = completed.cases.map(test => {
      const current = configured.find(item => item.filePath === test.filePath && item.name === test.name && item.title === test.title);
      const previous = feedback?.testResults?.find(item => item.filePath === test.filePath && item.name === test.name);
      return { ...test, weight: test.weight ?? previous?.weight ?? current?.weight };
    });
    const plan = cases.map(({ filePath, name, title, weight, expectedOutput, outputMatchMode }) => ({
      filePath, name, title, weight, expectedOutput, outputMatchMode: outputMatchMode ?? "exact"
    }));
    const matchesConfigured = plan.length === configured.length && plan.every((test, index) =>
      hashAiFeedbackValue(test) === hashAiFeedbackValue({ ...configured[index], outputMatchMode: configured[index].outputMatchMode ?? "exact" }));
    const planKey = hashAiFeedbackValue([assignmentVersion, matchesConfigured ? configured : plan]);
    const hasSavedDecisions = stored?.planKey === planKey;
    const previousCases = feedback?.privateTestCases;
    const sameCases = previousCases?.length === completed.cases.length && completed.cases.every((test, index) => {
      const previous = previousCases[index];
      return previous.filePath === test.filePath && previous.name === test.name && previous.title === test.title && previous.passed === test.passed;
    });
    const individualOutcomes = !stored && sameCases ? feedback?.privateTestOverrides ?? {} : {};
    const outcomes = hasSavedDecisions ? stored.outcomes : individualOutcomes;
    const version = hashAiFeedbackValue([planKey, stored?.revision, completed.finishedAt, individualOutcomes]);
    return { planKey, stored, completed: { ...completed, cases }, review: { version, outcomes, hasSavedDecisions,
      canShareExistingOutcomes: Object.keys(individualOutcomes).length > 0,
      cases: cases.map(test => ({ test, assessed: test.referencePassed !== false }))
    } satisfies HomeworkManualTestReview };
  }
  if (run ? !run.interrupted : Boolean(feedback?.privateTestCases?.length && !stored || value.unscoredTestRun)) return null;
  const plan = archivedPlan?.length ? archivedPlan : configured;
  const planKey = hashAiFeedbackValue([assignmentVersion, plan]);
  const version = hashAiFeedbackValue([planKey, stored?.revision, run?.finishedAt]);
  const recorded = [...run?.cases ?? []];
  const cases = plan.map((test, index) => {
    const observed = recorded.findIndex(item => item.filePath === test.filePath && item.name === test.name &&
      item.title === test.title && item.expectedOutput === test.expectedOutput && item.outputMatchMode === (test.outputMatchMode ?? "exact"));
    const result = observed < 0 ? undefined : recorded.splice(observed, 1)[0];
    // The evaluator records the failed case before raising the interruption. Earlier completed cases can still be used.
    const assessed = Boolean(archivedPlan?.length && result && index < (run?.cases.length ?? 0) - 1 &&
      (result.execution || result.skippedReason) && result.referencePassed !== false);
    return { test: result ?? { ...test, passed: false, execution: null }, assessed };
  });
  return { planKey, stored, completed, review: { version, cases, hasSavedDecisions: stored?.planKey === planKey,
    outcomes: stored?.planKey === planKey ? stored.outcomes : {} } satisfies HomeworkManualTestReview };
}

export function scoreManualTestReview(review: HomeworkManualTestReview, outcomes: HomeworkTestOverrides) {
  if (Object.keys(outcomes).some(index => !review.cases[Number(index)])) {
    throw new AppError(400, "HOMEWORK_TEST_CASE_INVALID", "Choose outcomes for cases in the displayed test plan.");
  }
  const functions = new Map<string, { result: HomeworkFunctionResult; pending: boolean; cases: HomeworkTestResult[] }>();
  for (const [index, { test, assessed }] of review.cases.entries()) {
    const key = JSON.stringify([test.filePath, test.name]);
    const group = functions.get(key) ?? {
      result: { filePath: test.filePath, name: test.name, weight: test.weight ?? 0, passed: 0, total: 0 },
      pending: false, cases: []
    };
    const decision = outcomes[index];
    const passed = decision ? decision === "passed" : test.passed;
    group.pending ||= !decision && !assessed;
    group.result.total++;
    if (passed) group.result.passed++;
    group.cases.push({ filePath: test.filePath, name: test.name, title: test.title, weight: test.weight, passed });
    functions.set(key, group);
  }
  const groups = [...functions.values()];
  if (groups.some(group => group.pending && group.result.weight > 0)) return null;
  const completed = groups.filter(group => !group.pending);
  const testResults = completed.map(group => group.result);
  const testScore = homeworkFunctionTestScore(testResults);
  return testScore === null ? null : { testScore, testResults, privateTestCases: completed.flatMap(group => group.cases) };
}

export const homeworkManualTestReviewRoute: PluginRouteDefinition = {
  path: "coding-homework-grader/test-outcomes", activityTypeKeys: ["coding-homework-grader"],
  methods: {
    PUT: async ({ context, readJson }) => {
      const { user, courseId, groupId, activityId } = context;
      if (!courseId || !groupId) throw new AppError(400, "GROUP_CONTEXT_REQUIRED", "Test outcomes require a course and section.");
      await assertCanGradeGroup(user, courseId, groupId);
      const { attemptId, ...decision } = inputSchema.parse(await readJson());
      const attempt = await core.activityAttempt.findFirst({
        where: { id: attemptId, courseId, groupId, activityId, assessmentMode: "summative", lifecycle: { in: ["submitted", "graded"] } },
        select: { id: true }
      });
      if (!attempt) throw new AppError(404, "ATTEMPT_NOT_FOUND", "The submitted attempt was not found.");
      await saveTestUnitReview(user, courseId, activityId, attemptId, decision);
      return { saved: true };
    }
  }
};
