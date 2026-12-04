import { exportWebDesignSubmission, exportStudentWebDesign } from "./submission-export";
import { webDesignWorkInspection } from "./work-inspection";
import { prisma } from "./db-client";
import { constrainWebDesignStudentFiles, parseWebDesignExerciseConfig } from "./web-design-coding-exercises";
import type { ServerActivityPlugin } from "@cognelo/activity-sdk/server";
import { webDesignExerciseExpectedResultRoute, webDesignExerciseReviewAllRoute, webDesignExerciseRunRoute, webDesignExerciseSubmitRoute, webDesignExerciseTestsRoute } from "./routes";
import { copyBankWebDesignExerciseData, copyBankWebDesignExerciseTestsToCourseActivity, copyCourseWebDesignExerciseData, copyCourseWebDesignExerciseDataToBankActivity, deleteBankWebDesignExerciseData, deleteCourseWebDesignExerciseData } from "./tests";
import { previewWebDesignExercise, submitWebDesignExercise, runWebDesignExercise, webDesignExerciseRunInputSchema } from "./executions";
import { AppError } from "@cognelo/core";
import { createWebDesignBankActivityVariation } from "./variation";

export const webDesignCodingExercisesServerPlugin: ServerActivityPlugin = {
  submissionExport: { activityTypeKeys: ["web-design-coding-exercise"], getContent: exportWebDesignSubmission },
  studentExport: { activityTypeKeys: ["web-design-coding-exercise"], getContent: exportStudentWebDesign },
  key: "web-design-coding-exercises",
  workInspection: webDesignWorkInspection,
  aiAuthoringContext: {
    activityTypeKeys: ["web-design-coding-exercise"],
    getContent: async ({ activity, scope }) => {
      const config = parseWebDesignExerciseConfig(activity.config);
      const reference = scope === "bank"
        ? await prisma.pluginBankWebDesignExerciseReferenceBundle.findUnique({ where: { bankActivityId: activity.id } })
        : await prisma.pluginWebDesignExerciseReferenceBundle.findUnique({ where: { activityId: activity.id } });
      const solution = reference ? parseWebDesignExerciseConfig({ ...activity.config, files: reference.files }) : null;
      return { blocks: [{ kind: "markdown", markdown: config.prompt },
        ...config.files.map(file => ({ kind: "code" as const, title: `Student scaffold: ${file.path}`, code: file.starterCode, language: file.language })),
        ...(solution?.files ?? []).map(file => ({ kind: "code" as const, title: `Reference solution: ${file.path}`, code: file.starterCode, language: file.language }))] };
    }
  },
  studentSolution: {
    activityTypeKeys: ["web-design-coding-exercise"],
    getSolution: async (activity) => {
      const reference = await prisma.pluginWebDesignExerciseReferenceBundle.findUnique({
        where: { activityId: activity.id }, select: { files: true }
      });
      if (!reference) return null;
      const config = parseWebDesignExerciseConfig({ ...activity.config, files: reference.files });
      return { blocks: config.files.map((file) => ({ kind: "code" as const, code: file.starterCode, language: file.language, title: file.path })) };
    }
  },
  attemptContinuation: {
    activityTypeKeys: ["web-design-coding-exercise"],
    reopen: async ({ activityId, userId, pluginAttemptRef, metadata, transaction }) => {
      if (!pluginAttemptRef && metadata.timedOut) return {};
      const [submission] = await transaction.query<Array<{ files: unknown }>>`
        SELECT files FROM "PluginWebDesignExerciseSubmission"
        WHERE id = ${pluginAttemptRef} AND "activityId" = ${activityId} AND "userId" = ${userId}`;
      if (!submission) throw new AppError(409, "SUBMISSION_STATE_MISSING", "The submitted files are unavailable.");
      return { responseState: { files: submission.files } };
    }
  },
  routes: [webDesignExerciseTestsRoute, webDesignExerciseExpectedResultRoute, webDesignExerciseRunRoute, webDesignExerciseSubmitRoute, webDesignExerciseReviewAllRoute],
  bankVariation: {
    activityTypeKeys: ["web-design-coding-exercise"],
    createVariation: createWebDesignBankActivityVariation
  },
  compositeExecution: {
    activityTypeKeys: ["web-design-coding-exercise"],
    deferSubmission: async ({ activity, payload }) => {
      const state = payload && typeof payload === "object" && !Array.isArray(payload) ? payload as Record<string, unknown> : {};
      return { state: { files: constrainWebDesignStudentFiles(activity.config, state.files) }, gradingResult: null };
    },
    regrade: async (input) => {
      const originalConfig = input.previousConfig && typeof input.previousConfig === "object" && !Array.isArray(input.previousConfig)
        ? input.previousConfig as Record<string, unknown> : input.activity.config;
      const result = await webDesignCodingExercisesServerPlugin.compositeExecution!.submit({
        ...input, activity: { ...input.activity, config: originalConfig }
      });
      // Current tests may change, but a regrade never rewrites submitted answers.
      return { ...result, state: { ...result.state, files: webDesignExerciseRunInputSchema.parse(input.payload).files } };
    },
    actions: {
      run: async ({ activity, payload, user }) => ({
        submission: await runWebDesignExercise({
          activityId: activity.id,
          activityConfig: activity.config,
          userId: user.id,
          input: webDesignExerciseRunInputSchema.parse(payload)
        })
      })
    },
    submit: async ({ activity, payload, user }) => {
      const input = webDesignExerciseRunInputSchema.parse(payload);
      const submission = await submitWebDesignExercise({ activityId: activity.id, activityConfig: activity.config, userId: user.id, input });
      if (submission.score === null || submission.maxScore === null || submission.maxScore <= 0) {
        throw new AppError(409, "WEB_DESIGN_RESULT_INVALID", "The web design exercise did not return a valid score.");
      }
      return {
        state: { files: submission.files, submissionId: submission.id },
        gradingResult: {
          rawScore: submission.score,
          rawMaxScore: submission.maxScore,
          analyticsPayload: { ...submission.resultSummary, tests: submission.testResults },
          metadata: { kind: "web-design-coding-exercise", submissionId: submission.id }
        }
      };
    }
  },
  studentPreview: {
    activityTypeKeys: ["web-design-coding-exercise"],
    actions: {
      run: async ({ activity, payload, user }) => ({
        submission: await previewWebDesignExercise({
          activityId: activity.id,
          activityConfig: activity.config,
          userId: user.id,
          kind: "run",
          input: webDesignExerciseRunInputSchema.parse(payload)
        })
      }),
      submit: async ({ activity, payload, user }) => ({
        submission: await previewWebDesignExercise({
          activityId: activity.id,
          activityConfig: activity.config,
          userId: user.id,
          kind: "submit",
          input: webDesignExerciseRunInputSchema.parse(payload)
        })
      })
    }
  },
  hooks: {
    onCourseActivityPublishedToBank: async ({ activity, bankActivityId }) => {
      if (activity.activityType.key === "web-design-coding-exercise") await copyCourseWebDesignExerciseDataToBankActivity({ activityId: activity.id, bankActivityId });
    },
    onCourseActivityDuplicated: async ({ sourceActivityId, activity }) => {
      if (activity.activityType.key === "web-design-coding-exercise") {
        await copyCourseWebDesignExerciseData({ sourceActivityId, activityId: activity.id });
      }
    },
    onCourseActivityCreatedFromBankVersion: async ({ activity, bankActivityId }) => {
      if (activity.activityType.key !== "web-design-coding-exercise") {
        return;
      }

      await copyBankWebDesignExerciseTestsToCourseActivity({
        bankActivityId,
        activityId: activity.id
      });
    },
    onBankActivityDeleted: async ({ activityTypeKey, bankActivityId }) => {
      if (activityTypeKey !== "web-design-coding-exercise") {
        return;
      }

      await deleteBankWebDesignExerciseData({ bankActivityId });
    },
    onBankActivityDuplicated: async ({ activityTypeKey, sourceBankActivityId, bankActivityId }) => {
      if (activityTypeKey === "web-design-coding-exercise") {
        await copyBankWebDesignExerciseData({ sourceBankActivityId, bankActivityId });
      }
    },
    onCourseActivityDeleted: async ({ activityTypeKey, activityId }) => {
      if (activityTypeKey === "web-design-coding-exercise") {
        await deleteCourseWebDesignExerciseData({ activityId });
      }
    }
  }
};
