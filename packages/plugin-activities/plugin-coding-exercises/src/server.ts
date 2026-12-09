import { getCodingAiAuthoringContext } from "./ai-authoring-context";
import { referenceCodingFiles, readCodingSourceFiles } from "./coding-files";
import { codingBlankReviewRequest } from "./review-request";
import { codingExerciseGradingInstructions } from "./grading-instructions";
import { getCodingExerciseMaxTestRuns, parseCodingExerciseConfig } from "./coding-exercises";
import { codingTestPracticeScope, getCodingPracticeRunAllowance, assertCodingPracticeRunsEnabled } from "./practice-runs";
import { readCodingBlankResponse } from "./code-blanks";
import { codingExerciseStudentProgress } from "./student-progress";
import { codingWorkInspection } from "./work-inspection";
import { exportCodingSubmission, exportStudentCoding } from "./submission-export";
import type { PluginAiFeedbackTeacherReviewContext, ServerActivityPlugin } from "@cognelo/activity-sdk/server";
import {
  codingExerciseGeneratePromptRoute,
  codingExerciseGenerateRubricRoute,
  codingExerciseRubricGuidanceRoute,
  codingExerciseGenerateSolutionRoute,
  codingExerciseGenerateTestsRoute,
  codingExerciseHistoryRoute,
  codingExerciseHiddenTestsRoute,
  codingExerciseRunRoute,
  codingExerciseReviewAllRoute,
  codingExerciseSubmitRoute
} from "./routes";
import { copyBankCodingExerciseData, copyBankCodingExerciseDataToCourseActivity, copyCourseCodingExerciseData, copyCourseCodingExerciseDataToBankActivity, deleteBankCodingExerciseData, deleteCourseCodingExerciseData } from "./hidden-tests";
import {
  getCodingExerciseReferenceSolution,
  codingExerciseRequiresTeacherReview,
  codingExerciseRunInputSchema,
  codingExerciseSubmitInputSchema,
  prepareDeferredCodingExerciseSubmission,
  runCodingExercise,
  runCodingExercisePreview,
  submitCodingExercise,
  submitCodingExercisePreview
} from "./executions";
import { AppError, getCourseAssessmentFeedbackPolicy } from "@cognelo/core";
import { getCodingExercisePrivateConfig } from "./executions";
import {
  createCodingExerciseTeacherFeedbackDraft,
  evaluateCodingExerciseAttemptWithAi,
  getCodingExerciseAiFeedbackTeacherSubmission,
  getCodingExerciseAiGradingInstructions,
  isCodingExerciseAiGradingTemplateComplete,
  reviseCodingExerciseAiFeedback,
  snapshotCodingExerciseAiFeedbackConfig,
  updateCodingExerciseAiGradingInstructions
} from "./ai-feedback";
import { regradeCodingExerciseAttempt } from "./regrading";
import { getCodingExerciseStudentGradeReport } from "./student-grade-report";
import { getCodingExerciseGradeCompletions } from "./grade-completion";
import { createCodingExerciseBankActivityVariation } from "./variation";
import { listCodingExerciseProgrammingLanguages } from "./judge0";
import { prisma } from "./db-client";
import { resolveCodingSavedStandaloneResponse, resolveCodingTestSubmission } from "./submission-reference";

export { listCodingExerciseProgrammingLanguages } from "./judge0";

export const codingExercisesServerPlugin: ServerActivityPlugin = {
  submissionExport: { activityTypeKeys: ["coding-exercise"], getContent: exportCodingSubmission },
  studentExport: { activityTypeKeys: ["coding-exercise"], getContent: exportStudentCoding },
  key: "coding-exercises",
  studentProgress: codingExerciseStudentProgress,
  workInspection: codingWorkInspection,
  aiAuthoringContext: { activityTypeKeys: ["coding-exercise"], getContent: getCodingAiAuthoringContext },
  studentSolution: {
    activityTypeKeys: ["coding-exercise"],
    getSolution: async (activity) => {
      const reference = await getCodingExerciseReferenceSolution({ activityId: activity.id });
      if (reference && Array.isArray(activity.config?.files)) return { blocks: referenceCodingFiles(parseCodingExerciseConfig(activity.config), reference.privateConfig, reference.sourceCode).map(file => ({ kind: "code" as const, title: file.name, code: file.sourceCode, language: String(activity.config?.language ?? "text") })) };
      return reference?.sourceCode.trim()
        ? { blocks: [{ kind: "code", code: reference.sourceCode, language: String(activity.config?.language ?? "text") }] }
        : null;
    }
  },
  attemptContinuation: {
    activityTypeKeys: ["coding-exercise"],
    reopen: async ({ activityId, userId, pluginAttemptRef, metadata, transaction }) => {
      if (!pluginAttemptRef && metadata.timedOut) return {};
      const [execution] = await transaction.query<Array<{ sourceCode: string; sourceFiles?: unknown; resultSummary: Record<string, unknown> }>>`
        SELECT "sourceCode", "sourceFiles", "resultSummary" FROM "PluginCodingExerciseExecution"
        WHERE id = ${pluginAttemptRef} AND "activityId" = ${activityId} AND "userId" = ${userId}`;
      if (!execution) throw new AppError(409, "SUBMISSION_STATE_MISSING", "The submitted code is unavailable.");
      return { responseState: { sourceCode: execution.sourceCode, ...(readCodingSourceFiles(execution.sourceFiles) ? { files: readCodingSourceFiles(execution.sourceFiles) } : {}), ...(readCodingBlankResponse(execution.resultSummary?.blankResponse) ?? {}) } };
    }
  },
  hostCapabilities: {
    "programming-languages": listCodingExerciseProgrammingLanguages
  },
  routes: [
    codingExerciseRunRoute,
    codingExerciseReviewAllRoute,
    codingExerciseSubmitRoute,
    codingExerciseHistoryRoute,
    codingExerciseHiddenTestsRoute,
    codingExerciseGeneratePromptRoute,
    codingExerciseGenerateSolutionRoute,
    codingExerciseGenerateRubricRoute,
    codingExerciseRubricGuidanceRoute,
    codingExerciseGenerateTestsRoute
  ],
  bankVariation: {
    activityTypeKeys: ["coding-exercise"],
    createVariation: createCodingExerciseBankActivityVariation
  },
  grading: {
    gradeAttempt: async ({ user, courseId, groupId, activityId, coreAttemptId, pluginAttemptRef, activity }) => {
      if (!pluginAttemptRef) {
        throw new AppError(409, "CODING_EXERCISE_SUBMISSION_REQUIRED", "This attempt does not reference a coding exercise submission.");
      }
      return regradeCodingExerciseAttempt({
        user, courseId, groupId, activityId, coreAttemptId, executionId: pluginAttemptRef, activity
      });
    }
  },
  automaticGrading: {
    activityTypeKeys: ["coding-exercise"],
    async list({ user, courseId, activityId, attempts }) {
      const attemptIds = attempts.filter(attempt => attempt.pluginAttemptRef).map(attempt => attempt.id);
      if (!attemptIds.length) return [];
      const { aiFeedback } = await getCodingExercisePrivateConfig({ activityId });
      const runnable = aiFeedback.testsEnabled !== false && await prisma.pluginCodingExerciseHiddenTest.findFirst({ where: { activityId, isEnabled: true }, select: { id: true } });
      const aiReady = aiFeedback.enabled && (await getCourseAssessmentFeedbackPolicy(user, courseId)).enabled;
      return [
        ...(runnable ? [{ id: "regrade", kind: "regrade" as const, attemptIds }] : []),
        ...(aiReady ? [{ id: "ai", kind: "ai" as const, attemptIds }] : [])
      ];
    }
  },
  studentGradeReport: {
    activityTypeKeys: ["coding-exercise"],
    getReport: getCodingExerciseStudentGradeReport
  },
  gradeCompletion: {
    activityTypeKeys: ["coding-exercise"],
    getCompletions: getCodingExerciseGradeCompletions
  },
  aiGradingInstructions: codingExerciseGradingInstructions,
  aiFeedback: {
    publishEvaluation: async ({ activityId, coreAttemptId, feedbackRef, transaction }) => {
      const changed = await transaction.execute`UPDATE "PluginCodingExerciseAiEvaluation" SET status = 'completed'
        WHERE id = ${feedbackRef} AND "activityId" = ${activityId} AND "coreAttemptId" = ${coreAttemptId} AND status = 'staged'`;
      if (changed !== 1 && !feedbackRef.startsWith("coding-exercise-empty:")) throw new AppError(409, "AI_GRADING_CONFLICT", "The prepared feedback is no longer available.");
    },
    evaluateAttempt: async ({ user, courseId, groupId, activityId, coreAttemptId, pluginAttemptRef, activity, triggerKind, batchGuidance, testItemAttempt, deferPublication }) => {
      return evaluateCodingExerciseAttemptWithAi({
        user,
        courseId,
        groupId,
        activityId,
        coreAttemptId,
        deferPublication,
        executionId: pluginAttemptRef ?? null,
        testItemAttemptId: testItemAttempt?.id,
        activity,
        assessmentMode: "summative",
        triggerKind,
        batchGuidance
      });
    },
    teacherReview: {
      createFeedbackDraft: async (context) => {
        return createCodingExerciseTeacherFeedbackDraft({ activityId: context.activityId, executionId: await teacherReviewExecution(context) });
      },
      getSubmission: async (context) => {
        const executionId = await teacherReviewExecution(context);
        const savedSourceCode = context.testItemAttempt
          ? typeof context.testItemAttempt.state.sourceCode === "string" ? context.testItemAttempt.state.sourceCode : ""
          : !executionId ? await resolveCodingSavedStandaloneResponse(context) : undefined;
        return getCodingExerciseAiFeedbackTeacherSubmission({ activityId: context.activityId,
          executionId, activity: context.activity, savedSourceCode });
      },
      reviseFeedback: async ({ activityId, currentFeedback, feedback, pluginAttemptRef }) => {
        const reviewRequired = await codingExerciseRequiresTeacherReview(activityId, pluginAttemptRef ?? null);
        const revisedFeedback: Record<string, unknown> = { ...reviseCodingExerciseAiFeedback(currentFeedback, feedback), reviewRequired,
          ...(reviewRequired ? { deterministicScore: null, combinedScore: null } : {}) };
        const combinedScore = numberValue(revisedFeedback.combinedScore);
        const rubricScoreChanged = haveRubricScoresChanged(currentFeedback.criteria, revisedFeedback.criteria);
        return {
          feedback: revisedFeedback,
          ...(!reviewRequired && revisedFeedback.gradingEnabled === true && combinedScore !== null && rubricScoreChanged ? {
            gradingResult: {
              rawScore: combinedScore,
              rawMaxScore: 100,
              analyticsPayload: {
                deterministicScore: revisedFeedback.deterministicScore,
                aiScore: revisedFeedback.aiScore,
                combinedScore,
                feedbackRef: revisedFeedback.feedbackRef
              },
              metadata: {
                kind: "coding-exercise",
                ...(pluginAttemptRef ? { executionId: pluginAttemptRef } : {}),
                deterministicScore: revisedFeedback.deterministicScore,
                aiScore: revisedFeedback.aiScore,
                combinedScore
              }
            }
          } : {})
        };
      }
    },
    batchGrading: {
      getInstructions: ({ activityId }) => getCodingExerciseAiGradingInstructions(activityId),
      updateInstructions: ({ activityId, instructions }) => updateCodingExerciseAiGradingInstructions(activityId, instructions),
      isTemplateComplete: ({ feedback }) => isCodingExerciseAiGradingTemplateComplete(feedback)
    }
  },
  compositeExecution: {
    activityTypeKeys: ["coding-exercise"],
    deferSubmission: async ({ activity, payload }) => ({ state: prepareDeferredCodingExerciseSubmission(activity.config, payload), gradingResult: null }),
    regrade: async (input) => {
      const state = input.payload as Record<string, unknown>;
      if (typeof state.executionId !== "string") {
        return codingExercisesServerPlugin.compositeExecution!.submit(input);
      }
      const execution = await prisma.pluginCodingExerciseExecution.findFirst({
        where: { id: state.executionId, activityId: input.activity.id, userId: input.user.id, kind: "submit" }
      });
      if (!execution || execution.sourceCode !== state.sourceCode) {
        throw new AppError(409, "CODING_EXERCISE_EXECUTION_NOT_FOUND", "The saved response does not match the original submission.");
      }
      const grading = await regradeCodingExerciseAttempt({
        user: input.actor, courseId: input.courseId, groupId: input.groupId,
        activityId: input.activity.id, coreAttemptId: input.parentAttemptId,
        executionId: execution.id, activity: input.activity,
        feedback: (input.feedback.aiFeedback ?? {}) as Record<string, unknown>
      });
      return { state, pluginAttemptRef: execution.id,
        ...("deferred" in grading && grading.reviewRequired ? { reviewRequired: grading.reviewRequired } : {}), gradingResult: "deferred" in grading ? null : {
        ...grading,
        feedback: Object.keys(grading.feedback ?? {}).length ? { aiFeedback: grading.feedback } : {}
      } };
    },
    actions: {
      practiceRunAllowance: async ({ activity, user, parentAttemptId, testItemId }) => ({
        practiceRuns: await getCodingPracticeRunAllowance({ activityId: activity.id, userId: user.id,
          activityConfig: activity.config, scope: codingTestPracticeScope(parentAttemptId, testItemId) })
      }),
      run: async ({ activity, payload, user, parentAttemptId, testItemId }) => {
        assertCodingPracticeRunsEnabled(activity.config);
        const practiceScope = codingTestPracticeScope(parentAttemptId, testItemId);
        const execution = await runCodingExercise({
          activityId: activity.id,
          userId: user.id,
          activityConfig: activity.config,
          input: codingExerciseRunInputSchema.parse(payload), practiceScope
        });
        const practiceRuns = await getCodingPracticeRunAllowance({ activityId: activity.id, userId: user.id,
          activityConfig: activity.config, scope: practiceScope });
        return { execution, ...(practiceRuns.limit === null ? {} : { practiceRuns }) };
      }
    },
    submit: async ({ activity, payload, user }) => {
      const input = codingExerciseSubmitInputSchema.parse(payload);
      const execution = await submitCodingExercise({
        activityId: activity.id,
        userId: user.id,
        activityConfig: activity.config,
        input
      });
      await snapshotCodingExerciseAiFeedbackConfig({ activityId: activity.id, executionId: execution.id });
      const earnedWeight = numberValue(execution.resultSummary.earnedWeight);
      const totalWeight = numberValue(execution.resultSummary.totalWeight);
      if (earnedWeight === null || totalWeight === null || totalWeight < 0) {
        throw new AppError(409, "CODING_EXERCISE_RESULT_INVALID", "The coding exercise did not return a valid weighted result.");
      }
      return {
        state: { sourceCode: execution.sourceCode ?? input.sourceCode, executionId: execution.id,
          ...(execution.files ? { files: execution.files } : {}),
          ...(readCodingBlankResponse(execution.resultSummary.blankResponse) ?? {}) },
        pluginAttemptRef: execution.id,
        ...(execution.resultSummary.reviewRequired === true ? { reviewRequired: codingBlankReviewRequest(execution.id) } : {}),
        gradingResult: totalWeight === 0 || execution.resultSummary.reviewRequired === true ? null : {
          rawScore: earnedWeight,
          rawMaxScore: totalWeight,
          analyticsPayload: execution.resultSummary,
          metadata: { kind: "coding-exercise", executionId: execution.id }
        }
      };
    }
  },
  studentPreview: {
    activityTypeKeys: ["coding-exercise"],
    actions: {
      practiceRunAllowance: async ({ activity }) => {
        const limit = getCodingExerciseMaxTestRuns(parseCodingExerciseConfig(activity.config));
        return { executions: [], practiceRuns: { limit, used: 0, remaining: limit } };
      },
      run: async ({ activity, payload, user }) => ({
        execution: await runCodingExercisePreview({
          activityId: activity.id,
          userId: user.id,
          activityConfig: activity.config,
          input: codingExerciseRunInputSchema.parse(payload)
        })
      }),
      submit: async ({ activity, payload, user }) => ({
        execution: await submitCodingExercisePreview({
          activityId: activity.id,
          userId: user.id,
          activityConfig: activity.config,
          input: codingExerciseSubmitInputSchema.parse(payload)
        }),
        availability: { canStart: true, reason: null, maxAttempts: null, usedAttempts: 0, attemptsRemaining: null },
        aiFeedback: null,
        aiFeedbackError: null
      })
    }
  },
  hooks: {
    onCourseActivityPublishedToBank: async ({ activity, bankActivityId }) => {
      if (activity.activityType.key === "coding-exercise") await copyCourseCodingExerciseDataToBankActivity({ activityId: activity.id, bankActivityId });
    },
    onCourseActivityDuplicated: async ({ sourceActivityId, activity }) => {
      if (activity.activityType.key === "coding-exercise") {
        await copyCourseCodingExerciseData({ sourceActivityId, activityId: activity.id });
      }
    },
    onCourseActivityCreatedFromBankVersion: async ({ activity, bankActivityId }) => {
      if (activity.activityType.key !== "coding-exercise") {
        return;
      }

      await copyBankCodingExerciseDataToCourseActivity({
        bankActivityId,
        activityId: activity.id
      });
    },
    onBankActivityDeleted: async ({ activityTypeKey, bankActivityId }) => {
      if (activityTypeKey !== "coding-exercise") {
        return;
      }

      await deleteBankCodingExerciseData({ bankActivityId });
    },
    onBankActivityDuplicated: async ({ activityTypeKey, sourceBankActivityId, bankActivityId }) => {
      if (activityTypeKey === "coding-exercise") {
        await copyBankCodingExerciseData({ sourceBankActivityId, bankActivityId });
      }
    },
    onCourseActivityDeleted: async ({ activityTypeKey, activityId }) => {
      if (activityTypeKey === "coding-exercise") {
        await deleteCourseCodingExerciseData({ activityId });
      }
    }
  }
};

async function teacherReviewExecution(context: PluginAiFeedbackTeacherReviewContext) {
  if (context.testItemAttempt) return resolveCodingTestSubmission({ courseId: context.courseId, activityId: context.activityId,
    parentAttemptId: context.coreAttemptId, itemAttemptId: context.testItemAttempt.id, allowMissingExecution: true });
  if (!context.pluginAttemptRef) {
    await resolveCodingSavedStandaloneResponse(context);
    return null;
  }
  return context.pluginAttemptRef;
}

function numberValue(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function haveRubricScoresChanged(currentValue: unknown, revisedValue: unknown) {
  const current = rubricScoresById(currentValue);
  const revised = rubricScoresById(revisedValue);
  return revised.size !== current.size || [...revised].some(([id, score]) => current.get(id) !== score);
}

function rubricScoresById(value: unknown) {
  const scores = new Map<string, number>();
  if (!Array.isArray(value)) return scores;
  value.forEach((entry) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) return;
    const criterion = entry as Record<string, unknown>;
    const score = numberValue(criterion.scorePercent);
    if (typeof criterion.id === "string" && score !== null) scores.set(criterion.id, score);
  });
  return scores;
}
