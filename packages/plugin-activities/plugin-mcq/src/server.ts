import { constrainMcqAnswers } from "./mcq";
import { exportMcqSubmission, exportStudentMcq } from "./submission-export";
import { mcqWorkInspection } from "./work-inspection";
import { AppError, getCourseAssessmentFeedbackPolicy } from "@cognelo/core";
import { prisma } from "@cognelo/db";
import { prisma as mcqPrisma } from "./db-client";
import type { ServerActivityPlugin } from "@cognelo/activity-sdk/server";
import { buildMcqGradingResultFromConfig } from "./grading";
import { z } from "zod";
import { mcqFormativeFeedbackRoute, mcqGenerateRoute, mcqGradebookAttemptsRoute, mcqSubmissionRoute, submittedAnswersFromMetadata } from "./routes";
import { evaluateMcqWithAi, reviseMcqAiFeedback } from "./ai-feedback";
import { createMcqBankActivityVariation } from "./variation";
import { reconcileMcqResponseState } from "./mcq";

export const mcqServerPlugin: ServerActivityPlugin = {
  submissionExport: { activityTypeKeys: ["mcq"], getContent: exportMcqSubmission },
  studentExport: { activityTypeKeys: ["mcq"], getContent: exportStudentMcq },
  key: "mcq",
  workInspection: mcqWorkInspection,
  aiAuthoringContext: {
    activityTypeKeys: ["mcq"],
    getContent: async ({ activity }) => ({ blocks: [{ kind: "markdown", markdown: String(activity.config?.source ?? "") }] })
  },
  studentSolution: {
    activityTypeKeys: ["mcq"],
    getSolution: async (activity) => ({ blocks: [{ kind: "markdown", markdown: String(activity.config?.source ?? "") }] })
  },
  attemptContinuation: {
    activityTypeKeys: ["mcq"],
    reopen: async ({ metadata }) => metadata.timedOut && !metadata.submittedAnswers
      ? {} : ({ responseState: { answers: submittedAnswersFromMetadata(metadata) } })
  },
  routes: [mcqGenerateRoute, mcqSubmissionRoute, mcqFormativeFeedbackRoute, mcqGradebookAttemptsRoute],
  bankVariation: {
    activityTypeKeys: ["mcq"],
    createVariation: createMcqBankActivityVariation
  },
  automaticGrading: {
    activityTypeKeys: ["mcq"],
    async list({ user, courseId, activityId, attempts }) {
      const attemptIds = attempts.map(attempt => attempt.id);
      if (!attemptIds.length) return [];
      const activity = await prisma.activity.findUnique({ where: { id: activityId }, select: { config: true } });
      const config = activity?.config as { aiFeedbackEnabled?: boolean; aiFeedbackInstructions?: string } | undefined;
      const aiReady = config?.aiFeedbackEnabled && config.aiFeedbackInstructions?.trim() && (await getCourseAssessmentFeedbackPolicy(user, courseId)).enabled;
      return [{ id: "regrade", kind: "regrade", attemptIds, labels: {
        en: "Regrade with the answer key", fr: "Recalculer avec le corrigé", zh: "按答案重新评分", ar: "إعادة التصحيح بمفتاح الإجابات"
      } }, ...(aiReady ? [{ id: "ai", kind: "ai" as const, attemptIds, labels: {
        en: "Regenerate AI feedback", fr: "Régénérer la rétroaction avec l’IA", zh: "重新生成 AI 反馈", ar: "إعادة إنشاء الملاحظات بالذكاء الاصطناعي"
      } }] : [])];
    }
  },
  aiFeedback: {
    publishEvaluation: async ({ activityId, coreAttemptId, feedbackRef, transaction }) => {
      const changed = await transaction.execute`UPDATE "PluginMcqAiEvaluation" SET status = 'completed'
        WHERE id = ${feedbackRef} AND "activityId" = ${activityId} AND "coreAttemptId" = ${coreAttemptId} AND status = 'staged'`;
      if (changed !== 1) throw new AppError(409, "AI_GRADING_CONFLICT", "The prepared feedback is no longer available.");
    },
    evaluateAttempt: async ({ user, courseId, groupId, activityId, coreAttemptId, activity, triggerKind, testItemAttempt, deferPublication }) => {
      const attempt = testItemAttempt ? null : await prisma.activityAttempt.findUnique({ where: { id: coreAttemptId }, select: { metadata: true } });
      if (!attempt && !testItemAttempt) throw new AppError(404, "MCQ_ATTEMPT_NOT_FOUND", "The MCQ attempt was not found.");
      return evaluateMcqWithAi({
        user,
        courseId,
        groupId,
        activityId,
        coreAttemptId,
        deferPublication,
        activity,
        answers: testItemAttempt ? submittedAnswersFromMetadata({ submittedAnswers: testItemAttempt.state.answers }) : submittedAnswersFromMetadata(attempt?.metadata),
        assessmentMode: "summative",
        triggerKind
      });
    },
    teacherReview: {
      createFeedbackDraft: () => ({
        kind: "assessment_feedback",
        summary: "",
        questionFeedback: []
      }),
      getSubmission: async ({ coreAttemptId, activity, testItemAttempt }) => {
        const attempt = testItemAttempt
          ? { metadata: { submittedAnswers: testItemAttempt.state.answers }, submittedAt: null }
          : await prisma.activityAttempt.findUnique({ where: { id: coreAttemptId }, select: { metadata: true, submittedAt: true } });
        if (!attempt) throw new AppError(404, "MCQ_ATTEMPT_NOT_FOUND", "The MCQ attempt was not found.");
        return {
          kind: "mcq",
          answers: submittedAnswersFromMetadata(attempt.metadata),
          source: typeof activity.config?.source === "string" ? activity.config.source : "",
          defaultCodeLanguage: typeof activity.config?.defaultCodeLanguage === "string" ? activity.config.defaultCodeLanguage : "none",
          submittedAt: attempt.submittedAt?.toISOString() ?? null
        };
      },
      reviseFeedback: ({ currentFeedback, feedback }) => ({ feedback: reviseMcqAiFeedback(currentFeedback, feedback) })
    }
  },
  grading: {
    gradeAttempt: async ({ activity, coreAttemptId }) => {
      const attempt = await prisma.activityAttempt.findUnique({
        where: { id: coreAttemptId },
        select: { metadata: true }
      });
      if (!attempt) {
        throw new AppError(404, "MCQ_ATTEMPT_NOT_FOUND", "The MCQ attempt was not found.");
      }
      const answers = submittedAnswersFromMetadata(attempt.metadata);
      return buildMcqGradingResultFromConfig(activity.config, answers);
    }
  },
  compositeExecution: {
    activityTypeKeys: ["mcq"],
    regrade: async ({ activity, payload, previousConfig }) => {
      const state = payload as Record<string, unknown>;
      const reconciled = reconcileMcqResponseState(previousConfig, activity.config, state);
      return { state, gradingResult: buildMcqGradingResultFromConfig(activity.config, reconciled.answers) };
    },
    submit: async ({ activity, payload }) => {
      const input = z.object({
        answers: z.record(z.string(), z.array(z.string().min(1).max(120)).default([])).prefault({})
      }).parse(payload);
      input.answers = constrainMcqAnswers(activity.config, input.answers);
      return {
        state: { answers: input.answers },
        gradingResult: buildMcqGradingResultFromConfig(activity.config, input.answers)
      };
    }
  },
  studentPreview: {
    activityTypeKeys: ["mcq"],
    actions: {
      submit: async ({ activity, payload }) => {
        const input = z.object({ answers: z.record(z.string(), z.array(z.string().min(1).max(120)).default([])).prefault({}) }).parse(payload);
        input.answers = constrainMcqAnswers(activity.config, input.answers);
        return {
          submission: {
            id: `student-preview-${crypto.randomUUID()}`,
            attemptNumber: 1,
            lifecycle: "submitted",
            submittedAt: new Date().toISOString(),
            gradedAt: null,
            answers: input.answers
          },
          gradingResult: buildMcqGradingResultFromConfig(activity.config, input.answers)
        };
      },
      feedback: async ({ activity, payload }) => {
        const input = z.object({ answers: z.record(z.string(), z.array(z.string().min(1).max(120)).default([])).prefault({}) }).parse(payload);
        input.answers = constrainMcqAnswers(activity.config, input.answers);
        return { feedback: buildMcqGradingResultFromConfig(activity.config, input.answers).feedback ?? {} };
      }
    }
  },
  hooks: {
    onCourseActivityDeleted: async ({ activityId, activityTypeKey }) => {
      if (activityTypeKey === "mcq") await mcqPrisma.pluginMcqAiEvaluation.deleteMany({ where: { activityId } });
    }
  }
} as const;
