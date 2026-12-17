import { getActivityResponseDraft } from "@cognelo/core";
import { canShowStudentActivityGrade } from "@cognelo/core";
import type { PluginRouteDefinition } from "@cognelo/activity-sdk/server";
import {
  AppError,
  assertCanManageCourseOrViewGradebook,
  assertCanViewCourseGradebook,
  getActivityAttemptAvailability,
  clearActivityResponseDraft,
  recordActivityAttemptGradingResult,
  startActivityAttempt,
  submitActivityAttempt
} from "@cognelo/core";
import {
  listRecentWebDesignExerciseSubmissions,
  listWebDesignExerciseReviewSubmissionAttempts,
  runWebDesignExercise,
  submitWebDesignExercise,
  webDesignExerciseRunInputSchema
} from "./executions";
import {
  getBankWebDesignExpectedResult,
  getWebDesignExpectedResult,
  listBankWebDesignExerciseTests,
  listWebDesignExerciseTests,
  replaceBankWebDesignExerciseTests,
  replaceWebDesignExerciseTests
} from "./tests";
import { prisma, type Prisma } from "@cognelo/db";

export const webDesignExerciseTestsRoute: PluginRouteDefinition = {
  bankReadable: true,
  bankWriteMethods: { PUT: true },
  path: "web-design-coding-exercises/tests",
  activityTypeKeys: ["web-design-coding-exercise"],
  courseAuthorization: { GET: "view_gradebook" },
  methods: {
    GET: async ({ context }) => {
      if (context.activityBankId) {
        return listBankWebDesignExerciseTests({
          bankActivityId: context.activity.id
        });
      }
      if (!context.courseId) {
        throw new AppError(400, "COURSE_CONTEXT_REQUIRED", "This plugin route requires a course or activity bank context.");
      }
      await assertCanManageCourseOrViewGradebook(context.user, context.courseId);
      return listWebDesignExerciseTests({
        activityId: context.activity.id
      });
    },
    PUT: async ({ context, readJson }) => {
      if (context.activityBankId) {
        return replaceBankWebDesignExerciseTests({
          activityBankId: context.activityBankId,
          bankActivityId: context.activity.id,
          activityConfig: context.activity.config,
          user: context.user,
          input: await readJson()
        });
      }
      if (!context.courseId) {
        throw new AppError(400, "COURSE_CONTEXT_REQUIRED", "This plugin route requires a course or activity bank context.");
      }
      return replaceWebDesignExerciseTests({
        activityId: context.activity.id,
        activityConfig: context.activity.config,
        courseId: context.courseId,
        user: context.user,
        input: await readJson()
      });
    }
  }
};

export const webDesignExerciseExpectedResultRoute: PluginRouteDefinition = {
  bankReadable: true,
  path: "web-design-coding-exercises/expected-result",
  activityTypeKeys: ["web-design-coding-exercise"],
  methods: {
    GET: async ({ context }) => {
      if (context.activityBankId) {
        return getBankWebDesignExpectedResult({
          bankActivityId: context.activity.id,
          activityConfig: context.activity.config
        });
      }
      return getWebDesignExpectedResult({
        activityId: context.activity.id,
        activityConfig: context.activity.config
      });
    }
  }
};

export const webDesignExerciseRunRoute: PluginRouteDefinition = {
  path: "web-design-coding-exercises/run",
  activityTypeKeys: ["web-design-coding-exercise"],
  methods: {
    GET: async ({ context }) => {
      const submissions = await listRecentWebDesignExerciseSubmissions({
        activityId: context.activity.id,
        userId: context.user.id,
        kind: "run"
      });

      return { submissions: await studentSubmissions(context, submissions) };
    },
    POST: async ({ context, readJson }) => {
      const input = webDesignExerciseRunInputSchema.parse(await readJson());
      const submission = await runWebDesignExercise({
        activityId: context.activity.id,
        activityConfig: context.activity.config,
        userId: context.user.id,
        input
      });

      return { submission };
    }
  }
};

export const webDesignExerciseSubmitRoute: PluginRouteDefinition = {
  path: "web-design-coding-exercises/submit",
  activityTypeKeys: ["web-design-coding-exercise"],
  allowExpiredTimedAttemptMethods: ["POST"],
  expiredAttemptInput: async (context) => (await getActivityResponseDraft(context.user, context.courseId!, context.groupId!, context.activity.id))?.state ?? { files: [] },
  methods: {
    GET: async ({ context }) => {
      const submissions = await listRecentWebDesignExerciseSubmissions({
        activityId: context.activity.id,
        userId: context.user.id,
        kind: "submit"
      });

      return { submissions: await studentSubmissions(context, submissions) };
    },
    POST: async ({ context, readJson }) => {
      const input = webDesignExerciseRunInputSchema.parse(await readJson());
      if (context.courseId && context.groupId) {
        const availability = await getActivityAttemptAvailability(context.user, {
          courseId: context.courseId, groupId: context.groupId, activityId: context.activity.id
        });
        if (!availability.canStart) throw new AppError(409, availability.reason ?? "ATTEMPT_UNAVAILABLE", "No submission attempt is currently available.");
      }
      const submission = await submitWebDesignExercise({
        activityId: context.activity.id,
        activityConfig: context.activity.config,
        userId: context.user.id,
        input
      });
      if (context.courseId && context.groupId) {
        if (submission.score === null || submission.maxScore === null || !Number.isFinite(submission.score) || !Number.isFinite(submission.maxScore) || submission.maxScore <= 0) {
          throw new AppError(502, "WEB_DESIGN_RESULT_INVALID", "The execution service did not return a valid result. Try again shortly.");
        }
        const assessmentMode = context.activity.assignment?.metadata?.assessmentMode === "summative" ? "summative" : "formative";
        const metadata = {
          mode: assessmentMode,
          submissionId: submission.id,
          submittedFiles: submission.files
        } as Prisma.InputJsonValue;
        const coreAttempt = await startActivityAttempt(context.user, {
          courseId: context.courseId,
          groupId: context.groupId,
          activityId: context.activity.id,
          pluginKey: "web-design-coding-exercises",
          pluginVersion: "0.1.0",
          pluginAttemptRef: submission.id,
          assessmentMode,
          metadata
        });
        const submittedAttempt = await submitActivityAttempt(context.user, {
          attemptId: coreAttempt.id,
          pluginAttemptRef: submission.id,
          metadata
        });
        if (assessmentMode === "summative") {
          await recordActivityAttemptGradingResult(context.user, {
            attemptId: submittedAttempt.id,
            rawScore: submission.score,
            rawMaxScore: submission.maxScore,
            source: "auto",
            rawResult: {
              ...submission.resultSummary,
              tests: submission.testResults
            } as Prisma.InputJsonValue,
            normalizedResult: {
              kind: "web-design-coding-exercise",
              submissionId: submission.id
            } as Prisma.InputJsonValue
          });
        }
        await clearActivityResponseDraft(context.user, context.courseId, context.groupId, context.activity.id).catch(() => undefined);
      }

      return { submission: (await studentSubmissions(context, [submission]))[0] };
    }
  }
};

export const webDesignExerciseReviewAllRoute: PluginRouteDefinition = {
  path: "web-design-coding-exercises/review-all",
  activityTypeKeys: ["web-design-coding-exercise"],
  courseAuthorization: { GET: "view_gradebook" },
  methods: {
    GET: async ({ context }) => {
      if (!context.courseId) throw new AppError(400, "COURSE_CONTEXT_REQUIRED", "This plugin route requires a course context.");
      const capabilities = await assertCanViewCourseGradebook(context.user, context.courseId);
      const participants = await prisma.courseGroupParticipant.findMany({
        where: {
          group: {
            courseId: context.courseId,
            ...(capabilities.gradingGroupIds !== null ? { id: { in: capabilities.gradingGroupIds } } : {})
          },
          role: "student",
          userId: { not: null }
        },
        select: { id: true, userId: true }
      });
      const submissions = await listWebDesignExerciseReviewSubmissionAttempts({ activityId: context.activity.id, userIds: participants.flatMap((participant) => participant.userId ? [participant.userId] : []) });
      const byUserId = new Map<string, typeof submissions>();
      for (const submission of submissions) {
        byUserId.set(submission.userId, [...(byUserId.get(submission.userId) ?? []), submission]);
      }
      return {
        submissions: participants.flatMap((participant) => {
          const attempts = participant.userId ? byUserId.get(participant.userId) ?? [] : [];
          return attempts.length ? [{ participantId: participant.id, submission: attempts[0], attempts }] : [];
        })
      };
    }
  }
};

async function studentSubmissions(context: Parameters<typeof canShowStudentActivityGrade>[0], submissions: Awaited<ReturnType<typeof listRecentWebDesignExerciseSubmissions>>) {
  const visible = await canShowStudentActivityGrade(context);
  return submissions.map((submission) => submission.kind !== "submit" || visible ? submission : {
    ...submission, status: "completed" as const, score: null, maxScore: null, message: null, resultSummary: { gradingWithheld: true }, testResults: []
  });
}
