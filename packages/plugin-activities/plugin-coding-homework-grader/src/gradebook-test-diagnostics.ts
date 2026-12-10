import type { PluginRouteDefinition } from "@cognelo/activity-sdk/server";
import { AppError, getActivityAttemptRegradeContext } from "@cognelo/core";
import { z } from "zod";
import { prisma } from "./db-client";
import { runSavedHomeworkTests } from "./function-test-service";
import type { HomeworkTestResult, HomeworkTestRun } from "./function-tests";
import { homeworkGradingPolicy } from "./rubric";
import { homeworkReviewSubmission } from "./rubric-grading";

const inputSchema = z.object({ coreAttemptId: z.string().min(1).max(80) }).strict();

export const homeworkTestDiagnosticsRoute: PluginRouteDefinition = {
  path: "coding-homework-grader/gradebook-test-diagnostics", activityTypeKeys: ["coding-homework-grader"],
  methods: { POST: async ({ context, request, readJson }) => {
    const { coreAttemptId } = inputSchema.parse(await readJson());
    if (!context.courseId || !context.groupId) throw new AppError(400, "GROUP_CONTEXT_REQUIRED", "Test diagnostics require a course and group context.");
    const review = await getActivityAttemptRegradeContext(context.user, context.courseId, coreAttemptId);
    if (review.groupId !== context.groupId || review.activityId !== context.activity.id) {
      throw new AppError(404, "HOMEWORK_SUBMISSION_NOT_FOUND", "The submitted work was not found.");
    }
    const scope = { user: context.user, courseId: context.courseId, groupId: context.groupId, activityId: review.activityId,
      coreAttemptId, pluginAttemptRef: review.pluginAttemptRef, activity: review.activity };
    const { submission } = await homeworkReviewSubmission(scope);
    const assignment = await prisma.pluginCodingHomeworkAssignment.findUniqueOrThrow({ where: { activityId: review.activityId } });
    const policy = homeworkGradingPolicy(assignment.settings);
    const suites = policy.testsEnabled === false ? [] : policy.functionTests ?? [];
    if (!suites.length) throw new AppError(409, "HOMEWORK_TEST_SETUP", "Save function tests to collect diagnostics for this submission.");
    const cases: HomeworkTestResult[] = [];
    let error: string | undefined;
    let interrupted: true | undefined;
    try {
      await runSavedHomeworkTests(review.activityId, assignment.languageKey, suites, submission.files, cases, request.signal);
    } catch (cause) {
      if (request.signal.aborted || !cases.length) throw cause;
      interrupted = true;
      if (cause instanceof AppError && cause.status < 500) error = cause.message.slice(0, 1000);
    }
    request.signal.throwIfAborted();
    await homeworkReviewSubmission(scope);
    const current = await prisma.pluginCodingHomeworkAssignment.findUnique({ where: { activityId: review.activityId }, select: { updatedAt: true } });
    if (current?.updatedAt.getTime() !== assignment.updatedAt.getTime()) {
      throw new AppError(409, "HOMEWORK_GRADING_CONFLICT", "The tests changed during the run. Refresh and retry.");
    }
    const run: HomeworkTestRun = { finishedAt: new Date().toISOString(), cases, interrupted, error };
    request.signal.throwIfAborted();
    const saved = await prisma.$executeRaw`UPDATE "PluginCodingHomeworkSubmission"
      SET metadata=jsonb_set(metadata,'{privateDiagnosticTestRun}',${JSON.stringify(run)}::jsonb), "updatedAt"=NOW()
      WHERE id=${submission.id} AND "coreAttemptId"=${coreAttemptId} AND kind='final' AND status<>'cancelled' AND NOT(metadata ? 'deletion')`;
    if (!saved) throw new AppError(409, "HOMEWORK_SUBMISSION_CHANGED", "The submitted work changed. Reopen the review.");
    return { run };
  } }
};
