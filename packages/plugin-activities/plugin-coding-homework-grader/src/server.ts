import { stagedHomeworkTests } from "./staged-tests";
import { homeworkSourceLanguage } from "./source-language";
import { homeworkGenerateFunctionTests, homeworkApproveFunctionTest, homeworkValidateFunctionTests } from "./function-test-service";
import { homeworkGradebookActionService } from "./gradebook-actions";
import { evaluateHomeworkWithAi, createHomeworkFeedbackDraft, getHomeworkTeacherSubmission, reviseHomeworkTeacherFeedback, homeworkGradeCompletions, getHomeworkGradingTemplate, homeworkChallengeAssessmentActions, homeworkEvaluationFlags, homeworkAutomaticGrading } from "./rubric-grading";
import { calculatedHomeworkFinal, homeworkSharedGrading } from "./shared-rubric";
import { exportHomeworkGradingReport } from "./grading-report";
import { homeworkRubricRoutes } from "./rubric-routes";
import { getHomeworkStudentGradeReport } from "./rubric-report";
import { isHomeworkFeedback, objectRecord } from "./rubric";
import { homeworkStudentProgressService } from "./student-progress";
import { homeworkReports } from "./reports";
import { homeworkWorkInspection } from "./work-inspection";
import { prepareHomeworkStageActivation, applyHomeworkStageActivation } from "./stage-activation";
import { homeworkStageConfiguration } from "./stage-activation-state";
import { homeworkMaterialReferences } from "./material-references";
import { homeworkTeamworkService } from "./team-workspaces";
import { homeworkWorkflowRoutes } from "./workflow-routes";
import { codingHomeworkGradebookFileRoute } from "./gradebook-file";
import { homeworkTestContextRoute } from "./test-context";
import { homeworkManualTestReviewRoute } from "./manual-test-review";
import { finalizeHomeworkSavedAnswers } from "./deadline";
import { homeworkPreparationRoute, homeworkPreparedFileRoute, homeworkTeacherSolutionRoute, homeworkSelectFunctionsRoute } from "./preparation-routes";
import { exportHomeworkSubmission, exportStudentHomework } from "./submission-export";
import type { ServerActivityPlugin } from "@cognelo/activity-sdk/server";
import { AppError } from "@cognelo/core";
import { prisma } from "./db-client";
import {
  copyBankCodingHomeworkAuthoringToCourseActivity,
  copyBankCodingHomeworkAuthoring,
  copyCourseCodingHomeworkAuthoring,
  copyCourseCodingHomeworkAuthoringToBankActivity,
  deleteBankCodingHomeworkAuthoring,
  deleteCourseCodingHomeworkData
} from "./authoring";
import {
  codingHomeworkAssignmentPdfRoute,
  codingHomeworkActivityFileRoute,
  codingHomeworkAuthoringRoute,
  codingHomeworkChallengeAnswersRoute,
  codingHomeworkChallengeGenerationRoute,
  codingHomeworkDocumentationExtractionRoute,
  codingHomeworkDocumentationPreviewRoute,
  codingHomeworkDocumentationSnapshotRoute,
  codingHomeworkGradebookAttemptsRoute,
  codingHomeworkPreflightRoute,
  codingHomeworkProvidedFilesRoute,
  codingHomeworkProvidedFilesWorkspaceRoute,
  codingHomeworkProvidedFilesDownloadRoute,
  codingHomeworkProcessingJobRoute,
  codingHomeworkReprocessRoute,
  codingHomeworkReferenceSearchRoute,
  codingHomeworkRequirementsUploadRoute,
  codingHomeworkStudentAssignmentRoute,
  codingHomeworkSubmissionAnalysisRoute,
  codingHomeworkSubmissionRoute
} from "./routes";
import { registerCodingHomeworkBackgroundJobs } from "./background-processing";
import { markCodingHomeworkSubmissionDeleted } from "./submission-deletion";

registerCodingHomeworkBackgroundJobs();

export const codingHomeworkGraderServerPlugin: ServerActivityPlugin = {
  aiAuthoringContext: {
    activityTypeKeys: ["coding-homework-grader"],
    getContent: async ({ activity, scope }) => {
      const owner = { ownerKind: scope === "bank" ? "bank_activity" as const : "course_activity" as const, ownerId: activity.id };
      const solution = await prisma.pluginCodingHomeworkTeacherSolution.findUnique({ where: { ownerKind_ownerId: owner } });
      const files = Array.isArray(solution?.files) ? solution.files : [];
      return { blocks: files.flatMap(value => {
        const file = objectRecord(value);
        return typeof file.path === "string" && typeof file.text === "string"
          ? [{ kind: "code" as const, title: `Reference solution: ${file.path}`, code: file.text, language: homeworkSourceLanguage(file.path) ?? "text" }] : [];
      }) };
    }
  },
  sharedGrading: homeworkSharedGrading,
  automaticGrading: { ...homeworkAutomaticGrading, stagedTests: stagedHomeworkTests },
  gradeCompletion: { activityTypeKeys: ["coding-homework-grader"], getCompletions: homeworkGradeCompletions },
  evaluationFlags: { activityTypeKeys: ["coding-homework-grader"], getFlags: homeworkEvaluationFlags },
  studentGradeReport: { activityTypeKeys: ["coding-homework-grader"], getReport: getHomeworkStudentGradeReport },
  gradingReportExport: { activityTypeKeys: ["coding-homework-grader"], getContent: exportHomeworkGradingReport },
  aiFeedback: {
    evaluateAttempt: evaluateHomeworkWithAi,
    additionalActions: homeworkChallengeAssessmentActions,
    publishEvaluation: async ({ activityId, coreAttemptId, feedbackRef, transaction }) => {
      const count = await transaction.execute`WITH pending AS MATERIALIZED (
          SELECT r.id AS "reviewId", s.id AS "submissionId", r.metadata->'privateTestRun' AS report
          FROM "PluginCodingHomeworkReview" r JOIN "PluginCodingHomeworkSubmission" s ON r."submissionId"=s.id
          JOIN "PluginCodingHomeworkAssignment" a ON a."activityId"=s."activityId"
          WHERE r.id=${feedbackRef} AND s."activityId"=${activityId} AND s."coreAttemptId"=${coreAttemptId}
            AND (r.metadata->>'gradingAssignmentVersion' IS NULL OR
              (r.metadata->>'gradingAssignmentVersion')::timestamptz = a."updatedAt" AT TIME ZONE 'UTC')
            AND r.metadata->>'status'='staged' FOR UPDATE OF r
        ), saved_report AS (
          UPDATE "PluginCodingHomeworkSubmission" s
          SET metadata=jsonb_set(s.metadata,'{privateLatestTestRun}',pending.report), "updatedAt"=NOW()
          FROM pending WHERE s.id=pending."submissionId" AND pending.report IS NOT NULL
            AND s.kind='final' AND s.status<>'cancelled' AND NOT(s.metadata ? 'deletion')
            AND coalesce(s.metadata->'privateLatestTestRun'->>'finishedAt','') <= pending.report->>'finishedAt'
        ) UPDATE "PluginCodingHomeworkReview" r SET metadata=jsonb_set(r.metadata,'{status}','"completed"'::jsonb)
          FROM pending WHERE r.id=pending."reviewId"`;
      if (count !== 1) throw new AppError(409, "AI_GRADING_CONFLICT", "The prepared homework assessment is no longer available.");
    },
    teacherReview: { calculateFinalGrade: calculatedHomeworkFinal, createFeedbackDraft: createHomeworkFeedbackDraft, getSubmission: getHomeworkTeacherSubmission, reviseFeedback: reviseHomeworkTeacherFeedback },
    batchGrading: {
      getTemplateSubmission: getHomeworkGradingTemplate,
      getInstructions: async ({ activityId }) => {
        const settings = objectRecord((await prisma.pluginCodingHomeworkAssignment.findUnique({ where: { activityId } }))?.settings);
        return typeof settings.gradingBatchInstructions === "string" ? settings.gradingBatchInstructions : "Apply the code and question rubrics and their saved grading directions consistently.";
      },
      updateInstructions: async ({ activityId, instructions }) => {
        await prisma.$executeRaw`UPDATE "PluginCodingHomeworkAssignment" SET settings=jsonb_set(settings,'{gradingBatchInstructions}',${JSON.stringify(instructions)}::jsonb), "updatedAt"=NOW() WHERE "activityId"=${activityId}`;
      },
      isTemplateComplete: ({ feedback }) => isHomeworkFeedback(feedback) && feedback.combinedScore !== null
        && [...(feedback.codeWeightPercent > 0 ? [feedback.code] : []), ...(feedback.questionsWeightPercent > 0 ? feedback.questions : [])].every(rubric => rubric.criteria.every(item => item.scorePercent !== null && item.feedback.trim()))
    }
  },
  studentProgress: homeworkStudentProgressService,
  reports: homeworkReports,
  workInspection: homeworkWorkInspection,
  submissionStages: {
    activityTypeKeys: ["coding-homework-grader"],
    async configuration({ activityId }) {
      const assignment = await prisma.pluginCodingHomeworkAssignment.findUnique({ where: { activityId }, select: { settings: true } });
      const configuration = homeworkStageConfiguration(assignment?.settings);
      return { activeStageIds: configuration.stages.filter(stage => stage.active).map(stage => stage.id), defaults: configuration.defaults };
    },
    prepareActivation: prepareHomeworkStageActivation,
    activationChanged: applyHomeworkStageActivation
  },
  teamwork: homeworkTeamworkService,
  gradebookActions: homeworkGradebookActionService,
  materialReferences: homeworkMaterialReferences,
  submissionExport: { activityTypeKeys: ["coding-homework-grader"], getContent: exportHomeworkSubmission },
  studentExport: { activityTypeKeys: ["coding-homework-grader"], getContent: exportStudentHomework },
  key: "coding-homework-grader",
  timedFinalization: { activityTypeKeys: ["coding-homework-grader"], finalize: finalizeHomeworkSavedAnswers },
  attemptContinuation: {
    activityTypeKeys: ["coding-homework-grader"],
    reopen: async ({ activityId, userId, pluginAttemptRef, metadata, transaction }) => {
      if (!pluginAttemptRef && metadata.timedOut) return {};
      const [submission] = await transaction.query<Array<{ id: string; status: string; metadata: unknown }>>`
        SELECT id, status, metadata FROM "PluginCodingHomeworkSubmission"
        WHERE id = ${pluginAttemptRef} AND "activityId" = ${activityId} AND "userId" = ${userId}`;
      if (!submission) throw new AppError(409, "SUBMISSION_STATE_MISSING", "The submitted answers are unavailable.");
      const questions = await transaction.query<Array<Record<string, unknown>>>`
        SELECT id, "studentAnswer", "answerSubmittedAt" FROM "PluginCodingHomeworkChallengeQuestion" WHERE "submissionId" = ${pluginAttemptRef}`;
      await transaction.execute`UPDATE "PluginCodingHomeworkSubmission" SET status = 'challenge_ready', "updatedAt" = NOW()
        WHERE id = ${pluginAttemptRef}`;
      await transaction.execute`UPDATE "PluginCodingHomeworkChallengeQuestion" SET "answerSubmittedAt" = NULL, "updatedAt" = NOW()
        WHERE "submissionId" = ${pluginAttemptRef}`;
      return { audit: { submission, questions: JSON.parse(JSON.stringify(questions)) } };
    }
  },
  routes: [
    homeworkGenerateFunctionTests, homeworkApproveFunctionTest, homeworkValidateFunctionTests,
    ...homeworkRubricRoutes,
    ...homeworkWorkflowRoutes,
    homeworkPreparationRoute, homeworkPreparedFileRoute, homeworkTeacherSolutionRoute, homeworkSelectFunctionsRoute,
    codingHomeworkAuthoringRoute,
    codingHomeworkAssignmentPdfRoute,
    codingHomeworkActivityFileRoute,
    codingHomeworkProvidedFilesRoute,
    codingHomeworkProvidedFilesWorkspaceRoute,
    codingHomeworkProvidedFilesDownloadRoute,
    codingHomeworkRequirementsUploadRoute,
    codingHomeworkDocumentationPreviewRoute,
    codingHomeworkDocumentationSnapshotRoute,
    codingHomeworkDocumentationExtractionRoute,
    codingHomeworkReferenceSearchRoute,
    codingHomeworkPreflightRoute,
    codingHomeworkStudentAssignmentRoute,
    codingHomeworkSubmissionRoute,
    codingHomeworkProcessingJobRoute,
    codingHomeworkSubmissionAnalysisRoute,
    codingHomeworkChallengeGenerationRoute,
    codingHomeworkChallengeAnswersRoute,
    codingHomeworkGradebookAttemptsRoute,
    codingHomeworkGradebookFileRoute,
    homeworkTestContextRoute,
    homeworkManualTestReviewRoute,
    codingHomeworkReprocessRoute
  ],
  hooks: {
    onCourseActivityPublishedToBank: async ({ activity, bankActivityId }) => {
      if (activity.activityType.key === "coding-homework-grader") await copyCourseCodingHomeworkAuthoringToBankActivity({ activityId: activity.id, bankActivityId });
    },
    onCourseActivityDuplicated: async ({ user, courseId, sourceActivityId, activity }) => {
      if (activity.activityType.key === "coding-homework-grader") {
        await copyCourseCodingHomeworkAuthoring({ user, courseId, sourceActivityId, activityId: activity.id });
      }
    },
    onCourseActivityCreatedFromBankVersion: async ({ activity, bankActivityId }) => {
      if (activity.activityType.key !== "coding-homework-grader") {
        return;
      }

      await copyBankCodingHomeworkAuthoringToCourseActivity({
        bankActivityId,
        activityId: activity.id
      });
    },
    onBankActivityDeleted: async ({ activityTypeKey, bankActivityId }) => {
      if (activityTypeKey !== "coding-homework-grader") {
        return;
      }

      await deleteBankCodingHomeworkAuthoring({ bankActivityId });
    },
    onBankActivityDuplicated: async ({ activityTypeKey, sourceBankActivityId, bankActivityId }) => {
      if (activityTypeKey === "coding-homework-grader") {
        await copyBankCodingHomeworkAuthoring({ sourceBankActivityId, bankActivityId });
      }
    },
    onCourseActivityDeleted: async ({ activityTypeKey, activityId }) => {
      if (activityTypeKey === "coding-homework-grader") {
        await deleteCourseCodingHomeworkData({ activityId });
      }
    },
    onActivityAttemptDeleted: async ({ activityId, coreAttemptId, deletedAt, groupId, pluginAttemptRef, reason, user }) => {
      await markCodingHomeworkSubmissionDeleted({
        activityId,
        coreAttemptId,
        deletedAt,
        deletedByUserId: user.id,
        groupId,
        pluginAttemptRef,
        reason
      });
    }
  }
};
