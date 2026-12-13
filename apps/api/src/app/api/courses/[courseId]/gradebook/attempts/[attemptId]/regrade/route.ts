import { NextRequest } from "next/server";
import { resolvePluginAutomaticGrading, resolvePluginGradingHandler } from "@cognelo/activity-sdk/server";
import { regradeTestUnit } from "@cognelo/core";
import { AppError, assertGradingTeamAttempts, getActivityAttemptRegradeContext, getActivityGradingReviews, recordActivityAttemptAiFeedback, recordActivityAttemptGradingResult, regradeTestAttempt, requestActivityGradingReview } from "@cognelo/core";
import { GradingTeamScopeSchema } from "@cognelo/contracts";
import { prisma, type Prisma } from "@cognelo/db";
import type { TestRegradeProgress } from "@cognelo/contracts";
import { handleRoute, json, options, progressJson, readJson, requireUser } from "@/lib/http";

type Params = { params: Promise<{ courseId: string; attemptId: string }> };

export function OPTIONS() {
  return options();
}

export async function POST(request: NextRequest, { params }: Params) {
  return handleRoute(async () => {
    const user = await requireUser();
    const { courseId, attemptId } = await params;
    const body = (await readJson(request)) as { reason?: unknown; teamScope?: unknown };
    const reason = typeof body.reason === "string" ? body.reason : null;
    const context = await getActivityAttemptRegradeContext(user, courseId, attemptId);
    const teamScope = GradingTeamScopeSchema.optional().parse(body.teamScope);
    if (teamScope) await assertGradingTeamAttempts(courseId, context.activityId, teamScope, [attemptId]);
    if (context.activityTypeKey === "test") {
      if (request.headers.get("accept")?.includes("application/x-ndjson")) {
        return progressJson<TestRegradeProgress>((report) => regradeTestAttempt(user, courseId, attemptId, reason, report));
      }
      return json(await regradeTestAttempt(user, courseId, attemptId, reason));
    }
    if (resolvePluginAutomaticGrading(context.activityTypeKey)?.stagedTests) return json(await regradeTestUnit(
      user, courseId, context.activityId, attemptId, teamScope, request.signal, reason ?? undefined
    ));
    const gradeAttempt = resolvePluginGradingHandler(context.activityTypeKey);

    if (!gradeAttempt) {
      throw new AppError(409, "PLUGIN_REGRADING_UNAVAILABLE", "This activity type does not support automatic regrading.");
    }

    const gradingResult = await gradeAttempt({
      user,
      courseId: context.courseId,
      groupId: context.groupId,
      activityId: context.activityId,
      coreAttemptId: context.attemptId,
      pluginAttemptRef: context.pluginAttemptRef,
      activity: context.activity,
      signal: request.signal
    });

    request.signal.throwIfAborted();
    if ("deferred" in gradingResult) {
      if (gradingResult.reviewRequired) {
        const input = { attemptId, review: gradingResult.reviewRequired };
        if (teamScope) await prisma.$transaction(async tx => {
          await assertGradingTeamAttempts(courseId, context.activityId, teamScope, [attemptId], tx);
          await requestActivityGradingReview(user, input, tx);
        }, { isolationLevel: "Serializable" });
        else await requestActivityGradingReview(user, input);
      }
      return json({ result: null, deferred: gradingResult.reason, metadata: gradingResult.metadata ?? {} });
    }

    const input = {
      attemptId: context.attemptId,
      rawScore: gradingResult.rawScore,
      rawMaxScore: gradingResult.rawMaxScore,
      source: "regrade" as const,
      expectedVersions: gradingResult.expectedVersions,
      isPass: gradingResult.isPass,
      rawResult: {
        feedback: gradingResult.feedback ?? {},
        analyticsPayload: gradingResult.analyticsPayload ?? {}
      } as Prisma.InputJsonValue,
      normalizedResult: (gradingResult.metadata ?? {}) as Prisma.InputJsonValue,
      reason
    };
    const feedback = gradingResult.componentFeedback;
    if (!feedback && !teamScope) return json({ result: await recordActivityAttemptGradingResult(user, input) });
    return json(await prisma.$transaction(async tx => {
      if (teamScope) await assertGradingTeamAttempts(courseId, context.activityId, teamScope, [attemptId], tx);
      if (!feedback) return { result: await recordActivityAttemptGradingResult(user, input, tx) };
      const [attempt] = await tx.$queryRaw<Array<{ gradebookItemId: string; participantId: string; updatedAt: Date }>>`
        SELECT "gradebookItemId", "participantId", "updatedAt" FROM "ActivityAttempt" WHERE id=${attemptId} FOR UPDATE`;
      if (!attempt) throw new AppError(409, "GRADING_CONFLICT", "The submitted attempt changed during grading. Refresh and retry.");
      const [current] = await tx.$queryRaw<Array<{ updatedAt: Date; source: string; isActive: boolean }>>`
        SELECT "updatedAt", source, "isActive" FROM "Grade"
        WHERE "gradebookItemId"=${attempt.gradebookItemId} AND "participantId"=${attempt.participantId} FOR UPDATE`;
      const reviewPending = (await getActivityGradingReviews([attemptId], tx)).length > 0;
      const finalOverride = current?.isActive && ["manual", "override"].includes(current.source);
      request.signal.throwIfAborted();
      if (!reviewPending && !finalOverride) return { result: await recordActivityAttemptGradingResult(user, input, tx) };
      const expected = gradingResult.expectedVersions;
      if (!expected || expected.attemptUpdatedAt !== attempt.updatedAt.toISOString() ||
        expected.gradeUpdatedAt !== (current?.updatedAt.toISOString() ?? null)) {
        throw new AppError(409, "GRADING_CONFLICT", "The submission or grade changed during grading. Refresh and retry.");
      }
      await recordActivityAttemptAiFeedback(user, courseId, { ...feedback, attemptId, allowUngradedFeedback: true, preserveFinalGradeOverride: true }, tx);
      return { result: null, componentSaved: true };
    }, teamScope ? { isolationLevel: "Serializable" } : undefined));
  });
}
