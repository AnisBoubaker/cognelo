import { NextRequest } from "next/server";
import {
  resolvePluginAutomaticGrading,
  resolvePluginAiFeedbackHandler,
  resolvePluginAiFeedbackTeacherReviewHandler,
  resolvePluginAiGradingBatchHandler,
  type PluginAiFeedbackTeacherReviewContext,
  type PluginAiGradingBatchGuidance
} from "@cognelo/activity-sdk/server";
import { AppError, getActivityAttemptRegradeContext, getTeacherAttemptAiFeedbackReview, recordActivityAttemptAiFeedback, recordActivityAttemptGradingResult, recordAiFeedbackResearchEvent, prepareAiGradingAttempt, commitPreparedAiGrading, reviseTeacherAttemptAiFeedback, getActivityGradingReviews, resolveGradebookGradingReviews, synchronizeActivitySharedGrading } from "@cognelo/core";
import { prisma, type Prisma } from "@cognelo/db";
import { activityTeamworkEnabled, getCourseAssessmentFeedbackPolicy, regradeRubricUnit, regradeTestUnit } from "@cognelo/core";
import { z } from "zod";
import { handleRoute, json, options, readJson, requireUser } from "@/lib/http";
import { validateAiGradingTemplateAttemptIds } from "@/lib/ai-grading-batch";

type Params = { params: Promise<{ courseId: string; attemptId: string }> };

const generateSchema = z.object({
  triggerKind: z.enum(["teacher_single", "teacher_selection", "teacher_batch"]).optional(),
  instructions: z.string().trim().min(1).max(8000).optional(),
  templateAttemptIds: z.array(z.string().min(1)).max(3).optional()
}).strict();

const reviseSchema = z.object({
  feedback: z.unknown(),
  expectedFeedbackHash: z.string().nullable(),
  expectedGradingReviewRevision: z.string().nullable().optional()
}).strict();

export function OPTIONS() {
  return options();
}

export async function GET(_request: NextRequest, { params }: Params) {
  return handleRoute(async () => {
    const user = await requireUser();
    const { courseId, attemptId } = await params;
    const context = await getActivityAttemptRegradeContext(user, courseId, attemptId);
    const teacherReview = resolvePluginAiFeedbackTeacherReviewHandler(context.activityTypeKey);
    if (!teacherReview) {
      throw new AppError(409, "PLUGIN_AI_FEEDBACK_REVIEW_UNAVAILABLE", "This activity type does not provide a feedback review interface.");
    }
    const teacherReviewContext = {
      user,
      courseId: context.courseId,
      groupId: context.groupId,
      activityId: context.activityId,
      coreAttemptId: context.attemptId,
      pluginAttemptRef: context.pluginAttemptRef,
      activity: context.activity
    };
    const [review, submission] = await Promise.all([
      getTeacherAttemptAiFeedbackReview(user, courseId, attemptId),
      teacherReview.getSubmission(teacherReviewContext)
    ]);
    const feedback = review.feedback ?? await teacherReview.createFeedbackDraft(teacherReviewContext);
    return json({ review: { ...review, activityTypeKey: context.activityTypeKey, submission, feedback } });
  });
}

export async function PATCH(request: NextRequest, { params }: Params) {
  return handleRoute(async () => {
    const user = await requireUser();
    const { courseId, attemptId } = await params;
    const body = reviseSchema.parse(await readJson(request));
    const context = await getActivityAttemptRegradeContext(user, courseId, attemptId);
    const teacherReview = resolvePluginAiFeedbackTeacherReviewHandler(context.activityTypeKey);
    if (!teacherReview) {
      throw new AppError(409, "PLUGIN_AI_FEEDBACK_REVIEW_UNAVAILABLE", "This activity type does not provide a feedback review interface.");
    }
    const teacherReviewContext = {
      user,
      courseId: context.courseId,
      groupId: context.groupId,
      activityId: context.activityId,
      coreAttemptId: context.attemptId,
      pluginAttemptRef: context.pluginAttemptRef,
      activity: context.activity
    };
    const current = await getTeacherAttemptAiFeedbackReview(user, courseId, attemptId);
    const currentFeedback = current.feedback ?? await teacherReview.createFeedbackDraft(teacherReviewContext);
    const revision = await teacherReview.reviseFeedback({
      ...teacherReviewContext,
      currentFeedback,
      feedback: body.feedback
    });
    const saved = await prisma.$transaction(async tx => {
      const sharedFeedback = revision.synchronizeSharedGrading
        ? await synchronizeActivitySharedGrading(user, courseId, attemptId, tx, revision.feedback)
        : undefined;
      const revised = await reviseTeacherAttemptAiFeedback(
        user,
        courseId,
        attemptId,
        sharedFeedback ?? revision.feedback,
        body.expectedFeedbackHash,
        tx
      );
      let reviewPending = (await getActivityGradingReviews([attemptId], tx)).length > 0;
      if (revision.resolveRequiredReview && revision.gradingResult && (reviewPending || body.expectedGradingReviewRevision)) {
        const attempt = await tx.activityAttempt.findUniqueOrThrow({ where: { id: attemptId }, select: { gradebookItemId: true, participantId: true, attemptNumber: true } });
        const latest = await tx.activityAttempt.findFirst({ where: { gradebookItemId: attempt.gradebookItemId, participantId: attempt.participantId,
          assessmentMode: "summative", lifecycle: { in: ["submitted", "graded"] } }, orderBy: { attemptNumber: "desc" }, select: { id: true } });
        if (latest?.id !== attemptId) throw new AppError(409, "GRADING_REVIEW_CHANGED", "Reopen the latest submission before resolving its grading review.");
        await resolveGradebookGradingReviews(tx, { gradebookItemId: attempt.gradebookItemId, participantId: attempt.participantId,
          courseId, userId: user.id, expectedRevision: body.expectedGradingReviewRevision });
        reviewPending = false;
      }
      const revisedAiWeightPercent = (revised.feedback as Record<string, unknown>).aiWeightPercent;
      const preserveFinalOverride = revision.synchronizeSharedGrading !== undefined && revised.hasFinalOverride;
      const grading = revision.gradingResult && !reviewPending && !preserveFinalOverride
        ? await recordActivityAttemptGradingResult(user, {
            attemptId: context.attemptId,
            rawScore: revision.gradingResult.rawScore,
            rawMaxScore: revision.gradingResult.rawMaxScore,
            source: "regrade",
            isPass: revision.gradingResult.isPass,
            rawResult: {
              feedback: revised.feedback,
              analyticsPayload: revision.gradingResult.analyticsPayload ?? {}
            } as Prisma.InputJsonValue,
            normalizedResult: { ...(revision.gradingResult.metadata ?? {}), studentFeedback: revised.feedback } as Prisma.InputJsonValue,
            metadata: {
              aiFeedbackRef: revised.feedback.feedbackRef,
              aiFeedbackVersion: revised.feedback.feedbackVersion,
              feedbackHash: revised.feedbackHash,
              teacherFeedbackRevision: revised.teacherRevision,
              teacherRubricAdjusted: true
            } as Prisma.InputJsonValue,
            reason: "Teacher rubric review"
          }, tx, revision.synchronizeSharedGrading === undefined)
        : null;
      if (grading && revision.gradingResult) {
        await recordAiFeedbackResearchEvent({
          eventType: "feedback_teacher_grade_adjusted",
          courseId,
          groupId: context.groupId,
          activityId: context.activityId,
          groupActivityId: context.activity.assignment?.id ?? null,
          gradebookItemId: grading?.grade.gradebookItemId ?? null,
          attemptId: context.attemptId,
          actorUserId: user.id,
          pluginKey: context.activityTypeKey,
          feedbackRef: typeof revised.feedback.feedbackRef === "string" ? revised.feedback.feedbackRef : null,
          feedbackVersion: typeof revised.feedback.feedbackVersion === "number" ? revised.feedback.feedbackVersion : null,
          feedbackHash: revised.feedbackHash,
          aiContribution: typeof revisedAiWeightPercent === "number" ? revisedAiWeightPercent / 100 : null,
          assessmentMode: "summative",
          triggerKind: "teacher_feedback_review",
          outcome: "graded",
          metadata: {
            rawScore: revision.gradingResult.rawScore,
            rawMaxScore: revision.gradingResult.rawMaxScore,
            normalizedScore: grading?.grade.normalizedScore ?? null,
            normalizedMaxScore: grading?.grade.normalizedMaxScore ?? null
          }
        }, tx);
      }
      const finalReview = await getTeacherAttemptAiFeedbackReview(user, courseId, attemptId, tx);
      const finalGrade = grading ? await tx.grade.findUnique({ where: { id: grading.grade.id } }) : null;
      return { ...revised, feedback: finalReview.feedback ?? revised.feedback, feedbackHash: finalReview.feedback?.feedbackHash ?? revised.feedbackHash, gradeUpdatedAt: finalReview.gradeUpdatedAt, grade: finalGrade,
        gradingReviews: finalReview.gradingReviews, gradebookGradingReviews: finalReview.gradebookGradingReviews, gradingReviewRevision: finalReview.gradingReviewRevision };
    }, revision.synchronizeSharedGrading ? { isolationLevel: "Serializable" } : undefined).catch(error => {
      if (revision.synchronizeSharedGrading && ((error as { code?: string }).code === "P2034" || (error as { meta?: { code?: string } }).meta?.code === "40001")) {
        throw new AppError(409, "SHARED_REVIEW_CHANGED", "A teammate's review changed. Reload the latest shared rubric before saving.");
      }
      throw error;
    });
    return json(saved);
  });
}

export async function POST(request: NextRequest, { params }: Params) {
  return handleRoute(async () => {
    const user = await requireUser();
    const { courseId, attemptId } = await params;
    const body = generateSchema.parse(await readJson(request).catch(() => ({})));
    const triggerKind = body.triggerKind ?? "teacher_single";
    const context = await getActivityAttemptRegradeContext(user, courseId, attemptId);
    if (context.activityTypeKey === "test" && body.instructions !== undefined) {
      throw new AppError(400, "TEST_AI_INSTRUCTIONS_QUESTION_SPECIFIC", "A Test uses each question's saved AI grading instructions.");
    }
    await recordAiFeedbackResearchEvent({
      eventType: "teacher_evaluation_started",
      courseId,
      groupId: context.groupId,
      activityId: context.activityId,
      groupActivityId: context.activity.assignment?.id ?? null,
      attemptId: context.attemptId,
      actorUserId: user.id,
      pluginKey: context.activityTypeKey,
      assessmentMode: "summative",
      triggerKind,
      outcome: "started"
    });
    if (context.activityTypeKey === "test") {
      const prepared = await prepareAiGradingAttempt(user, courseId, attemptId, body);
      if (request.signal.aborted) throw new AppError(409, "AI_GRADING_STOPPED", "AI grading was interrupted. No grades were changed.");
      const result = await prisma.$transaction(tx => commitPreparedAiGrading(user, courseId, prepared, tx), { timeout: 30_000, isolationLevel: "Serializable" });
      return json({ evaluations: prepared.evaluations, result });
    }
    const automatic = resolvePluginAutomaticGrading(context.activityTypeKey);
    if (automatic && (automatic.stagedTests || automatic.sharedRubricComponentId) && activityTeamworkEnabled(context.activity.metadata)) {
      const choices = await automatic.list({ user, courseId, activityId: context.activityId, attempts: [{
        id: attemptId, groupId: context.groupId, pluginAttemptRef: context.pluginAttemptRef
      }] });
      if (automatic.stagedTests && choices.some(option => option.standaloneRegrade)) {
        if (!(await getCourseAssessmentFeedbackPolicy(user, courseId)).enabled) throw new AppError(409, "AI_FEEDBACK_DISABLED", "Configure the course assessment-feedback model first.");
        return json(await regradeTestUnit(user, courseId, context.activityId, attemptId, undefined, request.signal, "Homework assessment",
          { componentIds: choices.map(o => o.id), ...(triggerKind === "teacher_batch" && { instructions: body.instructions, templateAttemptIds: body.templateAttemptIds }) }));
      }
      if (choices.some(option => option.id === automatic.sharedRubricComponentId)) {
        return json(await regradeRubricUnit(user, courseId, context.activityId, attemptId, request.signal,
          { componentIds: choices.map(option => option.id), ...(triggerKind === "teacher_batch" && { instructions: body.instructions, templateAttemptIds: body.templateAttemptIds }) }));
      }
    }
    const evaluateAttempt = resolvePluginAiFeedbackHandler(context.activityTypeKey);
    if (!evaluateAttempt) {
      throw new AppError(409, "PLUGIN_AI_FEEDBACK_UNAVAILABLE", "This activity type does not support AI assessment feedback.");
    }
    const batchGuidance = triggerKind === "teacher_batch" && (body.instructions !== undefined || body.templateAttemptIds?.length)
      ? await resolveBatchGuidance({
          user,
          courseId,
          targetAttemptId: attemptId,
          targetActivityId: context.activityId,
          activityTypeKey: context.activityTypeKey,
          instructions: body.instructions,
          templateAttemptIds: body.templateAttemptIds ?? []
        })
      : undefined;
    const evaluation = await evaluateAttempt({
      user,
      courseId: context.courseId,
      groupId: context.groupId,
      activityId: context.activityId,
      coreAttemptId: context.attemptId,
      pluginAttemptRef: context.pluginAttemptRef,
      activity: context.activity,
      triggerKind,
      batchGuidance
    });
    const result = evaluation.gradingResult
      ? await recordActivityAttemptGradingResult(user, {
          attemptId: context.attemptId,
          rawScore: evaluation.gradingResult.rawScore,
          rawMaxScore: evaluation.gradingResult.rawMaxScore,
          source: context.lifecycle === "graded" ? "regrade" : "auto",
          isPass: evaluation.gradingResult.isPass,
          rawResult: {
            feedback: evaluation.feedback,
            analyticsPayload: evaluation.gradingResult.analyticsPayload ?? {}
          } as Prisma.InputJsonValue,
          normalizedResult: {
            ...(evaluation.gradingResult.metadata ?? {}),
            studentFeedback: {
              ...evaluation.feedback,
              feedbackRef: evaluation.feedbackRef,
              feedbackVersion: evaluation.feedbackVersion,
              feedbackHash: evaluation.feedbackHash,
              challengeAllowed: true
            }
          } as Prisma.InputJsonValue,
          metadata: {
            aiFeedbackRef: evaluation.feedbackRef,
            aiFeedbackVersion: evaluation.feedbackVersion
          }
        })
      : await recordActivityAttemptAiFeedback(user, courseId, {
          attemptId: context.attemptId,
          feedback: evaluation.feedback,
          feedbackRef: evaluation.feedbackRef,
          feedbackVersion: evaluation.feedbackVersion,
          feedbackHash: evaluation.feedbackHash
        });
    await recordAiFeedbackResearchEvent({
      eventType: "grade_feedback_recorded",
      courseId,
      groupId: context.groupId,
      activityId: context.activityId,
      groupActivityId: context.activity.assignment?.id ?? null,
      attemptId: context.attemptId,
      actorUserId: user.id,
      pluginKey: context.activityTypeKey,
      feedbackRef: evaluation.feedbackRef,
      feedbackVersion: evaluation.feedbackVersion,
      feedbackHash: evaluation.feedbackHash,
      assessmentMode: "summative",
      triggerKind,
      outcome: evaluation.gradingResult ? "graded" : "feedback_recorded"
    });
    return json({ evaluation, result });
  });
}

async function resolveBatchGuidance(input: {
  user: Awaited<ReturnType<typeof requireUser>>;
  courseId: string;
  targetAttemptId: string;
  targetActivityId: string;
  activityTypeKey: string;
  instructions?: string;
  templateAttemptIds: string[];
}): Promise<PluginAiGradingBatchGuidance> {
  const batchGrading = resolvePluginAiGradingBatchHandler(input.activityTypeKey);
  const teacherReview = resolvePluginAiFeedbackTeacherReviewHandler(input.activityTypeKey);
  if (!batchGrading || !teacherReview) {
    throw new AppError(409, "PLUGIN_AI_BATCH_GRADING_UNAVAILABLE", "This activity type does not support guided batch AI grading.");
  }
  const uniqueTemplateIds = validateAiGradingTemplateAttemptIds(input.targetAttemptId, input.templateAttemptIds);
  const templates = await Promise.all(uniqueTemplateIds.map(async (templateAttemptId) => {
    const context = await getActivityAttemptRegradeContext(input.user, input.courseId, templateAttemptId);
    if (context.activityId !== input.targetActivityId || context.activityTypeKey !== input.activityTypeKey || !["submitted", "graded"].includes(context.lifecycle)) {
      throw new AppError(400, "AI_BATCH_TEMPLATE_INVALID", "Every grading template must be a submitted attempt for the same activity.");
    }
    const reviewContext: PluginAiFeedbackTeacherReviewContext = {
      user: input.user,
      courseId: context.courseId,
      groupId: context.groupId,
      activityId: context.activityId,
      coreAttemptId: context.attemptId,
      pluginAttemptRef: context.pluginAttemptRef,
      activity: context.activity
    };
    const review = await getTeacherAttemptAiFeedbackReview(input.user, input.courseId, templateAttemptId);
    if (review.gradingReviews?.length || !review.feedback || !await batchGrading.isTemplateComplete({ ...reviewContext, feedback: review.feedback })) {
      throw new AppError(400, "AI_BATCH_TEMPLATE_INCOMPLETE", "Every grading template must contain a completed rubric and teacher comments.");
    }
    return {
      coreAttemptId: templateAttemptId,
      submission: await (batchGrading.getTemplateSubmission ?? teacherReview.getSubmission)(reviewContext),
      feedback: review.feedback
    };
  }));
  return { instructions: input.instructions, templates };
}
