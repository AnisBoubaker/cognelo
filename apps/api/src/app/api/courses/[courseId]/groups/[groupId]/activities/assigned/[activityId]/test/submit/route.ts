import { activityContentResponse } from "@/lib/activity-content-response";
import { NextRequest } from "next/server";
import { z } from "zod";
import { resolveCompositeExecutionDeferredSubmissionHandler, resolveCompositeExecutionSubmissionHandler } from "@cognelo/activity-sdk/server";
import {
  AppError,
  assertActivityTypePluginEnabled,
  claimTestAttemptSubmission,
  completeTestAttemptSubmission,
  getTestItemExecutionContext,
  getTestRuntime,
  releaseTestAttemptSubmission,
  submitTestAttempt,
  submitTestItemAttemptResult
} from "@cognelo/core";
import { handleRoute, json, options, readJson, requireUser } from "@/lib/http";
import { requireSafeExamBrowserAccess } from "@/lib/safe-exam-browser";

type Params = { params: Promise<{ courseId: string; groupId: string; activityId: string }> };

const inputSchema = z.object({ parentAttemptId: z.string().min(1), sessionId: z.string().min(1).max(200), onlyIfExpired: z.boolean().optional() });

export function OPTIONS() {
  return options();
}

export async function POST(request: NextRequest, { params }: Params) {
  return handleRoute(async () => {
    const user = await requireUser();
    const { courseId, groupId, activityId } = await params;
    const access = await requireSafeExamBrowserAccess(request, user, courseId, groupId, activityId, { allowFinalization: true });
    const input = inputSchema.parse(await readJson(request));
    let runtime = await getTestRuntime(user, courseId, groupId, activityId, "attempt", input.sessionId);
    if (!runtime.attempt || runtime.attempt.id !== input.parentAttemptId || runtime.attempt.lifecycle !== "started") {
      const previousRuntime = await getTestRuntime(user, courseId, groupId, activityId, "previous");
      if (previousRuntime.attempt?.id === input.parentAttemptId) {
        return json(await activityContentResponse(user, courseId, groupId, activityId, { runtime: previousRuntime }, access?.hideAfterAttempts === true));
      }
      throw new AppError(404, "TEST_ATTEMPT_NOT_FOUND", "The active Test attempt was not found.");
    }

    if (input.onlyIfExpired && !runtime.timing.isExpired && !access?.contentClosed) return json({ runtime });

    if (!(await claimTestAttemptSubmission(input.parentAttemptId))) {
      throw new AppError(409, "TEST_SUBMISSION_IN_PROGRESS", "This Test submission is already being processed.");
    }

    try {
      runtime = await getTestRuntime(user, courseId, groupId, activityId, "attempt", input.sessionId);
      if (input.onlyIfExpired && !runtime.timing.isExpired && !access?.contentClosed) {
        await releaseTestAttemptSubmission(input.parentAttemptId);
        return json({ runtime });
      }
      let deferRunnerExecutions: boolean | undefined;
      for (const item of runtime.test.items) {
        if (item.itemAttempt?.lifecycle === "submitted" || item.itemAttempt?.lifecycle === "graded") {
          continue;
        }
        const context = await getTestItemExecutionContext(
          user,
          courseId,
          groupId,
          activityId,
          input.parentAttemptId,
          item.id,
          { allowExpiredParent: true, allowResumePolicyBypass: true }
        );
        const activityTypeKey = context.item.activity.activityType.key;
        deferRunnerExecutions ??= asRecord(asRecord(context.assignedActivity.metadata).allGroupsAssignment).deferTestRunnerExecutions !== false;
        await assertActivityTypePluginEnabled(activityTypeKey);
        const deferredHandler = deferRunnerExecutions ? resolveCompositeExecutionDeferredSubmissionHandler(activityTypeKey) : null;
        const handler = deferredHandler ?? resolveCompositeExecutionSubmissionHandler(activityTypeKey);
        if (!handler) {
          throw new AppError(409, "TEST_ITEM_COMPOSITE_UNSUPPORTED", `${context.item.activity.title} does not support Test submission yet.`);
        }
        const execution = await handler({
          user,
          courseId,
          groupId,
          parentAttemptId: input.parentAttemptId,
          testItemId: item.id,
          activity: {
            id: context.item.activity.id,
            bankActivityId: context.item.activity.bankActivityId,
            activityVersionId: context.item.activity.activityVersionId,
            title: context.item.activity.title,
            description: context.item.activity.description,
            lifecycle: context.item.activity.lifecycle,
            config: asRecord(context.item.activity.config),
            metadata: asRecord(context.item.activity.metadata),
            activityType: {
              key: activityTypeKey,
              name: context.item.activity.activityType.name,
              description: context.item.activity.activityType.description
            }
          },
          payload: deferredHandler ? asRecord(asRecord(context.itemAttempt?.result).state) : item.itemAttempt?.state ?? {}
        });
        if (deferredHandler && (execution.gradingResult || execution.reviewRequired || execution.pluginAttemptRef)) {
          throw new AppError(500, "TEST_DEFERRED_RESULT_INVALID", "A deferred activity cannot return a grade or execution reference.");
        }
        await submitTestItemAttemptResult(
          user,
          courseId,
          groupId,
          activityId,
          input.parentAttemptId,
          item.id,
          execution
        );
      }
      const submitted = await submitTestAttempt(user, courseId, groupId, activityId, input.parentAttemptId);
      await completeTestAttemptSubmission(input.parentAttemptId);
      return json(await activityContentResponse(user, courseId, groupId, activityId, { runtime: submitted }, access?.hideAfterAttempts === true));
    } catch (error) {
      await releaseTestAttemptSubmission(input.parentAttemptId).catch(() => undefined);
      throw error;
    }
  });
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
