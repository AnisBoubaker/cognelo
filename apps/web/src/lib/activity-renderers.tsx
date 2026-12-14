import type { ReportTestRun } from "@cognelo/activity-ui";
import type { ComponentProps, ComponentType, ElementType, ReactNode } from "react";
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { getActivityDefinition, listActivityDefinitions, validateStudentViewClientContracts, type TimedActivityAutoSubmit } from "@cognelo/activity-sdk";
import "@cognelo/plugin-registry/activity";
import { CodeRenderer } from "@cognelo/activity-ui";
import {
  CodingExerciseActivityView,
  CodingExerciseAiFeedbackReview,
  CodingExerciseManualGradingPanel,
  getCodingExerciseGradingBreakdown
} from "@cognelo/plugin-coding-exercises";
import {
  CodingHomeworkGraderActivityView,
  CodingHomeworkManualGradingPanel,
  HomeworkRubricReview,
  isHomeworkFeedback,
  calculateHomeworkFeedback,
  createCodingHomeworkGraderClient,
  type CodingHomeworkGradebookAttemptRecord,
  type HomeworkTestGenerationProgress
} from "@cognelo/plugin-coding-homework-grader";
import {
  createParsonsClient,
  createInitialParsonsAttemptState,
  parsonsAttemptStateSchema,
  parseParsonsConfig,
  ParsonsActivityView,
  ParsonsManualGradingPanel,
  type ParsonsGenerationInput,
  type ParsonsGradebookAttemptRecord
} from "@cognelo/plugin-parsons";
import {
  createMcqClient,
  MarkdownBlocksView,
  McqAiFeedbackReview,
  McqActivityView,
  McqManualGradingPanel,
  parseMcqSource,
  type McqSubmission
} from "@cognelo/plugin-mcq";
import { WebDesignCodingExerciseActivityView } from "@cognelo/plugin-web-design-coding-exercises";
import { TestActivityView, type TestStudentItemRendererContext } from "@/components/test-activity-view";
import { TestManualGradingPanel } from "@/components/test-manual-grading-panel";
import { useActivityEditorGradingPortalTarget, useActivityEditorSolutionPortalTarget, useActivityEditorPreviewPortalTarget } from "@/components/activity-editor-tabs";
import { createStandaloneActivityDraftHost } from "@/lib/activity-response-draft-host";
import { createStudentPreviewStateHost } from "@/lib/student-preview-state-host";
import { isTestItemAnswered } from "@/lib/test-item-answer-status";
import { useI18n, type Locale } from "@/lib/i18n";
import {
  itemScorePercentage,
  respondentsForMcqChoice,
  summarizeMcqQuestionResponses,
  summarizeNumbers,
  type TestReviewAllItemContext
} from "@/lib/test-review-all";
import {
  api,
  apiAbsoluteUrl,
  apiRequest,
  type CodingExerciseExecution,
  type CodingExerciseReviewAttempt,
  type CodingExerciseHiddenTest,
  type CourseGradebookRow,
  type CourseTestAttemptReview,
  type TeacherAiFeedbackReview,
  type WebDesignExerciseReferenceBundle,
  type WebDesignExerciseSubmission,
  type WebDesignExerciseTest
} from "@/lib/api";

type ActivityRendererProps<T extends ElementType> = ComponentProps<T> & {
  activityRouteCourseId?: string;
  groupId?: string;
  hasQuestionAuthoringAgent?: boolean;
  onSubmitted?: () => void;
  showReleasedAnswers?: boolean;
  releasedMaxScore?: number;
  studentViewMode?: "attempt" | "previous";
  onNewAttemptAvailabilityChange?: (canStartNewAttempt: boolean) => void;
  onPreviousSubmissionsAvailabilityChange?: (hasPreviousSubmissions: boolean) => void;
  studentPreview?: { sessionId: string };
  timedAutoSubmit?: TimedActivityAutoSubmit;
  onAssessmentAccessRequested?: () => void;
  onAssessmentStarted?: () => void;
};

type RenderableActivity = {
  id: string;
  title: string;
  description: string;
  lifecycle: string;
  config?: Record<string, unknown>;
  metadata?: Record<string, unknown>;
  assignment?: {
    id: string;
    metadata?: Record<string, unknown>;
  };
  activityType: {
    id: string;
    key: string;
    name: string;
    description: string;
  };
};

type SaveActivity = (input: { title: string; description: string; config: Record<string, unknown> }) => Promise<RenderableActivity>;

type BankActivityRendererContext = {
  activity: RenderableActivity;
  activityBankId: string;
  bankActivityId: string;
  bankTitle: string;
  hasQuestionAuthoringAgent: boolean;
  locale: Locale;
  onSave: SaveActivity;
  t: (key: string, params?: Record<string, string | number>) => string;
};

type ManualGradingRendererContext = {
  embedded?: boolean;
  courseId: string;
  row: CourseGradebookRow;
  activityConfig?: Record<string, unknown>;
  locale: Locale;
  attempts: Array<ParsonsGradebookAttemptRecord | McqSubmission | CodingHomeworkGradebookAttemptRecord | CourseTestAttemptReview | CodingExerciseReviewAttempt>;
  attemptCount: number;
  selectedAttempt: ParsonsGradebookAttemptRecord | McqSubmission | CodingHomeworkGradebookAttemptRecord | CourseTestAttemptReview | CodingExerciseReviewAttempt | null;
  selectedIndex: number;
  includeAttempts: boolean;
  loading: boolean;
  error: string;
  readOnly?: boolean;
  isSavingOverride: boolean;
  isSavingRegrade: boolean;
  isSavingDelete: boolean;
  onClose: () => void;
  onIncludeAttemptsChange: (includeAttempts: boolean) => void;
  onSelectAttemptIndex: (index: number) => void;
  onOverrideGrade: (input: { score: number; maxScore: number; reason: string | null; feedbackText?: string | null }) => Promise<void>;
  onRegradeAttempt: () => Promise<void>;
  onDeleteSubmission: () => Promise<void>;
  onTestReviewSaved?: () => Promise<void>;
  onDirtyChange?: (dirty: boolean) => void;
  onSavingChange?: (saving: boolean) => void;
  t: (key: string, params?: Record<string, string | number>) => string;
};

export type AiFeedbackReviewRendererContext = {
  finalOverrideAction?: React.ReactNode;
  feedback: Record<string, unknown>;
  submission: Record<string, unknown>;
  onFeedbackChange: (feedback: Record<string, unknown>) => void;
  onRunTests?: (signal: AbortSignal, report: ReportTestRun) => Promise<void>;
  onTestDraftDirtyChange?: (dirty: boolean) => void;
  onTestOutcomesSaved?: (review: TeacherAiFeedbackReview) => Promise<void>;
  testOutcomeSaveBlocked?: boolean;
  readOnly?: boolean;
  maxScore?: number;
  recordedGrade?: number | null;
  t: (key: string, params?: Record<string, string | number>) => string;
};

function isAttemptAvailability(value: unknown): value is { canStart: boolean; reason: string | null } {
  return Boolean(value && typeof value === "object" && "canStart" in value && typeof (value as { canStart?: unknown }).canStart === "boolean");
}

function useStandaloneResponseDraftHost(input: {
  activityId: string;
  canManage: boolean;
  courseId?: string;
  groupActivityId?: string;
  groupId?: string;
  studentPreview?: { sessionId: string };
}) {
  return useMemo(() => {
    if (input.studentPreview && input.courseId && input.groupId) {
      return createStudentPreviewStateHost<Record<string, unknown>>({
        courseId: input.courseId,
        groupId: input.groupId,
        activityId: input.activityId,
        sessionId: input.studentPreview.sessionId
      });
    }
    if (input.canManage || !input.courseId || !input.groupId || !input.groupActivityId) {
      return undefined;
    }
    return createStandaloneActivityDraftHost({
      groupActivityId: input.groupActivityId,
      client: {
        load: async () => (await api.activityResponseDraft(input.courseId!, input.groupId!, input.activityId)).draft?.state ?? null,
        save: async (state) => (await api.saveActivityResponseDraft(input.courseId!, input.groupId!, input.activityId, state)).draft.state,
        clear: async () => {
          await api.clearActivityResponseDraft(input.courseId!, input.groupId!, input.activityId);
        }
      }
    });
  }, [input.activityId, input.canManage, input.courseId, input.groupActivityId, input.groupId, input.studentPreview]);
}

function ParsonsActivityRenderer(props: ActivityRendererProps<typeof ParsonsActivityView>) {
  const authoringPreviewPortalTarget = useActivityEditorPreviewPortalTarget();
  const {
    activityRouteCourseId,
    groupId,
    hasQuestionAuthoringAgent,
    onSubmitted,
    showReleasedAnswers: _showReleasedAnswers,
    releasedMaxScore: _releasedMaxScore,
    studentViewMode,
    onNewAttemptAvailabilityChange,
    onPreviousSubmissionsAvailabilityChange,
    studentPreview,
    ...activityProps
  } = props;
  const courseId = activityRouteCourseId ?? activityProps.course?.id;
  const previewStateHost = useStandaloneResponseDraftHost({
    activityId: activityProps.activity.id,
    canManage: false,
    courseId,
    groupActivityId: activityProps.activity.assignment?.id,
    groupId,
    studentPreview
  });
  const parsonsClient = useMemo(() => createParsonsClient(apiRequest), []);
  const aiGenerationClient = useMemo(
    () =>
      activityProps.canManage && hasQuestionAuthoringAgent && courseId
        ? {
            generate: (input: ParsonsGenerationInput) =>
              parsonsClient.generate(courseId, activityProps.activity.id, input)
          }
        : undefined,
    [activityProps.activity.id, activityProps.canManage, courseId, hasQuestionAuthoringAgent, parsonsClient]
  );
  const attemptsClient = useMemo(
    () => studentPreview && previewStateHost ? ({
      ensureAttempt: async (_activityId: string, _courseId: string, input?: { forceNew?: boolean }) => {
        if (input?.forceNew) await previewStateHost.clear?.();
        const stored = input?.forceNew ? null : await previewStateHost.load();
        const parsed = parsonsAttemptStateSchema.safeParse(stored);
        const latestState = parsed.success ? parsed.data : createInitialParsonsAttemptState(parseParsonsConfig(activityProps.activity.config));
        if (!parsed.success) await previewStateHost.save(latestState);
        const now = new Date().toISOString();
        return { attempt: { id: `student-preview-${studentPreview.sessionId}`, status: "in_progress" as const, startedAt: now, lastInteractionAt: now, completedAt: null, latestState }, attemptAvailability: { canStart: true, reason: null } };
      },
      listSubmissions: async () => ({ submissions: [] }),
      updateAttempt: async (_activityId: string, _courseId: string, input: { state?: ReturnType<typeof createInitialParsonsAttemptState>; result?: unknown; submit?: boolean; complete?: boolean }) => {
        const stored = await previewStateHost.load();
        const parsed = parsonsAttemptStateSchema.safeParse(input.state ?? stored);
        let latestState = parsed.success ? parsed.data : createInitialParsonsAttemptState(parseParsonsConfig(activityProps.activity.config));
        if (input.result) latestState = { ...latestState, lastEvaluation: input.result as typeof latestState.lastEvaluation };
        await previewStateHost.save(latestState);
        const now = new Date().toISOString();
        const completed = input.submit === true || input.complete === true;
        return { attempt: { id: `student-preview-${studentPreview.sessionId}`, status: completed ? "completed" as const : "in_progress" as const, startedAt: now, lastInteractionAt: now, completedAt: completed ? now : null, latestState } };
      }
    }) : ({
      ensureAttempt: async (activityId: string, courseId: string, input?: { forceNew?: boolean }) => {
        const result = groupId
          ? await parsonsClient.ensureGroupAttempt(courseId, groupId, activityId, input)
          : await parsonsClient.ensureAttempt(courseId, activityId, input);
        const attemptAvailability =
          "attemptAvailability" in result && isAttemptAvailability(result.attemptAvailability) ? result.attemptAvailability : undefined;
        return { attempt: result.attempt, attemptAvailability };
      },
      listSubmissions: groupId ? async (activityId: string, courseId: string) => parsonsClient.groupSubmissions(courseId, groupId, activityId) : undefined,
      updateAttempt: async (
        activityId: string,
        courseId: string,
        input: {
          attemptId: string;
          state?: Parameters<typeof parsonsClient.updateAttempt>[2]["state"];
          event?: Parameters<typeof parsonsClient.updateAttempt>[2]["event"];
          result?: Parameters<typeof parsonsClient.updateAttempt>[2]["result"];
          submit?: boolean;
          complete?: boolean;
          abandon?: boolean;
        }
      ) => {
        const result = groupId
          ? await parsonsClient.updateGroupAttempt(courseId, groupId, activityId, input)
          : await parsonsClient.updateAttempt(courseId, activityId, input);
        return { attempt: result.attempt };
      }
    }),
    [activityProps.activity.config, groupId, parsonsClient, previewStateHost, studentPreview]
  );
  return (
    <ParsonsActivityView
      {...activityProps}
      authoringPreviewPortalTarget={authoringPreviewPortalTarget}
      aiGenerationClient={aiGenerationClient}
      attemptsClient={attemptsClient}
      onSubmitted={onSubmitted}
      onNewAttemptAvailabilityChange={onNewAttemptAvailabilityChange}
      onPreviousSubmissionsAvailabilityChange={onPreviousSubmissionsAvailabilityChange}
      studentViewMode={studentViewMode}
    />
  );
}

function CodingExerciseActivityRenderer(props: ActivityRendererProps<typeof CodingExerciseActivityView>) {
  const authoringGradingPortalTarget = useActivityEditorGradingPortalTarget();
  const authoringSolutionPortalTarget = useActivityEditorSolutionPortalTarget();
  const {
    activityRouteCourseId,
    groupId,
    hasQuestionAuthoringAgent,
    onSubmitted,
    showReleasedAnswers: _showReleasedAnswers,
    releasedMaxScore: _releasedMaxScore,
    studentViewMode,
    onNewAttemptAvailabilityChange,
    onPreviousSubmissionsAvailabilityChange,
    studentPreview,
    ...activityProps
  } = props;
  const courseId = activityRouteCourseId ?? activityProps.course?.id;
  const executionStateHost = useStandaloneResponseDraftHost({
    activityId: activityProps.activity.id,
    canManage: activityProps.canManage,
    courseId,
    groupActivityId: activityProps.activity.assignment?.id,
    groupId,
    studentPreview
  });
  const aiGenerationClient = useMemo(
    () =>
      activityProps.canManage && hasQuestionAuthoringAgent && courseId
        ? {
            generatePrompt: (input: Parameters<typeof api.generateCodingExercisePrompt>[2]) =>
              api.generateCodingExercisePrompt(courseId, activityProps.activity.id, input),
            generateSolution: (input: Parameters<typeof api.generateCodingExerciseSolution>[2]) =>
              api.generateCodingExerciseSolution(courseId, activityProps.activity.id, input),
            generateRubric: (input: Parameters<typeof api.generateCodingExerciseRubric>[2], signal?: AbortSignal) =>
              api.generateCodingExerciseRubric(courseId, activityProps.activity.id, input, signal),
            saveRubricGuidance: (guidance: string) => api.saveCodingExerciseRubricGuidance(courseId, activityProps.activity.id, guidance),
            generateTests: (input: Parameters<typeof api.generateCodingExerciseTests>[2]) =>
              api.generateCodingExerciseTests(courseId, activityProps.activity.id, input)
          }
        : undefined,
    [activityProps.activity.id, activityProps.canManage, courseId, hasQuestionAuthoringAgent]
  );
  const codingClient = useMemo(
    () => ({
      listProgrammingLanguages: () => api.programmingLanguages(),
      listHiddenTests: async (courseId: string, activityId: string) => {
        const result = groupId
          ? await api.groupCodingExerciseHiddenTests(courseId, groupId, activityId)
          : await api.codingExerciseHiddenTests(courseId, activityId);
        return {
          tests: result.tests as CodingExerciseHiddenTest[],
          referenceSolution: result.referenceSolution
        };
      },
      saveHiddenTests: async (
        courseId: string,
        activityId: string,
        input: Parameters<typeof api.saveCodingExerciseHiddenTests>[2]
      ) => {
        const result = groupId
          ? await api.saveGroupCodingExerciseHiddenTests(courseId, groupId, activityId, input)
          : await api.saveCodingExerciseHiddenTests(courseId, activityId, input);
        return {
          tests: result.tests as CodingExerciseHiddenTest[],
          referenceSolution: result.referenceSolution,
          validationReceipt: result.validationReceipt
        };
      },
      runCode: async (courseId: string, activityId: string, input: Parameters<typeof api.runCodingExercise>[2]) => {
        const result = studentPreview && groupId
          ? await api.executeStudentPreviewAction<{ execution: CodingExerciseExecution }>(courseId, groupId, activityId, "run", input)
          : groupId
          ? await api.runGroupCodingExercise(courseId, groupId, activityId, input)
          : await api.runCodingExercise(courseId, activityId, input);
        return { execution: result.execution as CodingExerciseExecution, practiceRuns: "practiceRuns" in result ? result.practiceRuns as import("@cognelo/plugin-coding-exercises").CodingPracticeRunAllowance : undefined };
      },
      listRuns: async (courseId: string, activityId: string) => {
        if (studentPreview && groupId) return api.executeStudentPreviewAction<{ executions: CodingExerciseExecution[]; practiceRuns?: import("@cognelo/plugin-coding-exercises").CodingPracticeRunAllowance }>(courseId, groupId, activityId, "practiceRunAllowance", {});
        const result = groupId
          ? await api.groupCodingExerciseRuns(courseId, groupId, activityId)
          : await api.codingExerciseRuns(courseId, activityId);
        return { executions: result.executions as CodingExerciseExecution[], practiceRuns: result.practiceRuns };
      },
      submitCode: async (courseId: string, activityId: string, input: Parameters<typeof api.submitCodingExercise>[2]) => {
        const result = studentPreview && groupId
          ? await api.executeStudentPreviewAction<Awaited<ReturnType<typeof api.submitGroupCodingExercise>>>(courseId, groupId, activityId, "submit", input)
          : groupId
          ? await api.submitGroupCodingExercise(courseId, groupId, activityId, input)
          : await api.submitCodingExercise(courseId, activityId, input);
        return {
          execution: result.execution as CodingExerciseExecution,
          availability: result.availability,
          aiFeedback: result.aiFeedback,
          aiFeedbackError: result.aiFeedbackError
        };
      },
      listSubmissions: async (courseId: string, activityId: string) => {
        if (studentPreview) return { executions: [] };
        const result = groupId
          ? await api.groupCodingExerciseSubmissions(courseId, groupId, activityId)
          : await api.codingExerciseSubmissions(courseId, activityId);
        return { executions: result.executions as CodingExerciseExecution[] };
      },
      listHistory: async (courseId: string, activityId: string) => {
        if (studentPreview) return { currentRuns: [], attempts: [], availability: { canStart: true, reason: null, maxAttempts: null, usedAttempts: 0, attemptsRemaining: null } };
        const result = groupId
          ? await api.groupCodingExerciseHistory(courseId, groupId, activityId)
          : await api.codingExerciseHistory(courseId, activityId);
        return result;
      }
    }),
    [groupId, studentPreview]
  );
  return (
    <CodingExerciseActivityView
      {...activityProps}
      aiGenerationClient={aiGenerationClient}
      codingClient={codingClient}
      executionStateHost={executionStateHost}
      studentViewMode={studentViewMode}
      onNewAttemptAvailabilityChange={onNewAttemptAvailabilityChange}
      onPreviousSubmissionsAvailabilityChange={onPreviousSubmissionsAvailabilityChange}
      onSubmitted={onSubmitted}
      authoringGradingPortalTarget={authoringGradingPortalTarget}
      authoringSolutionPortalTarget={authoringSolutionPortalTarget}
    />
  );
}

function CodingHomeworkGraderActivityRenderer(props: ActivityRendererProps<typeof CodingHomeworkGraderActivityView>) {
  const authoringGradingPortalTarget = useActivityEditorGradingPortalTarget();
  const {
    activityRouteCourseId,
    groupId,
    hasQuestionAuthoringAgent: _hasQuestionAuthoringAgent,
    onSubmitted,
    showReleasedAnswers: _showReleasedAnswers,
    releasedMaxScore: _releasedMaxScore,
    studentViewMode: _studentViewMode,
    onNewAttemptAvailabilityChange: _onNewAttemptAvailabilityChange,
    onPreviousSubmissionsAvailabilityChange: _onPreviousSubmissionsAvailabilityChange,
    studentPreview,
    ...activityProps
  } = props;
  const courseId = activityRouteCourseId ?? activityProps.course?.id;
  const codingHomeworkClient = useMemo(() => createCodingHomeworkGraderClient(apiRequest), []);
  const authoringClient = useMemo(() => {
    if (!activityProps.canManage || !courseId) {
      return undefined;
    }
    return {
      get: (activityId: string) => codingHomeworkClient.getCourseAuthoring(courseId, activityId),
      createDocumentationSnapshot: (activityId: string) =>
        groupId
          ? codingHomeworkClient.createGroupDocumentationSnapshot(courseId, groupId, activityId)
          : codingHomeworkClient.createCourseDocumentationSnapshot(courseId, activityId),
      getDocumentationPreview: (activityId: string) =>
        groupId
          ? codingHomeworkClient.previewGroupDocumentation(courseId, groupId, activityId)
          : codingHomeworkClient.previewCourseDocumentation(courseId, activityId),
      extractDocumentation: (activityId: string, input?: { snapshotId?: string | null }) =>
        groupId
          ? codingHomeworkClient.extractGroupDocumentation(courseId, groupId, activityId, input)
          : codingHomeworkClient.extractCourseDocumentation(courseId, activityId, input),
      importRequirements: (activityId: string, input: Parameters<typeof codingHomeworkClient.importCourseRequirements>[2]) =>
        codingHomeworkClient.importCourseRequirements(courseId, activityId, input),
      save: (activityId: string, input: Parameters<typeof codingHomeworkClient.saveCourseAuthoring>[2]) =>
        codingHomeworkClient.saveCourseAuthoring(courseId, activityId, input),
      deleteProvidedFile: (activityId: string, attachmentId: string) =>
        codingHomeworkClient.deleteCourseProvidedFile(courseId, activityId, attachmentId),
      uploadProvidedFile: (activityId: string, input: Parameters<typeof codingHomeworkClient.uploadCourseProvidedFile>[2]) =>
        codingHomeworkClient.uploadCourseProvidedFile(courseId, activityId, input),
      uploadAssignmentPdf: (activityId: string, input: Parameters<typeof codingHomeworkClient.uploadCourseAssignmentPdf>[2]) =>
        codingHomeworkClient.uploadCourseAssignmentPdf(courseId, activityId, input)
    };
  }, [activityProps.canManage, codingHomeworkClient, courseId, groupId]);
  const preflightClient = useMemo(() => {
    if (!courseId) {
      return undefined;
    }
    return {
      run: (activityId: string, input: Parameters<typeof codingHomeworkClient.runCoursePreflight>[2], signal?: AbortSignal) =>
        groupId ? codingHomeworkClient.runGroupPreflight(courseId, groupId, activityId, input, signal) : codingHomeworkClient.runCoursePreflight(courseId, activityId, input, signal)
    };
  }, [codingHomeworkClient, courseId, groupId]);
  const submissionClient = useMemo(() => {
    if (studentPreview) return undefined;
    if (!courseId || !groupId) {
      return undefined;
    }
    return {
      getAssignment: (activityId: string) => codingHomeworkClient.getGroupStudentAssignment(courseId, groupId, activityId),
      getLatestSubmission: (activityId: string) => codingHomeworkClient.getGroupSubmission(courseId, groupId, activityId),
      saveAnswers: (activityId: string, input: Parameters<typeof codingHomeworkClient.saveGroupChallengeAnswers>[3]) =>
        codingHomeworkClient.saveGroupChallengeAnswers(courseId, groupId, activityId, input),
      submit: (activityId: string, input: Parameters<typeof codingHomeworkClient.submitGroupSubmission>[3]) =>
        codingHomeworkClient.submitGroupSubmission(courseId, groupId, activityId, input),
      submitAnswers: (activityId: string, input: Parameters<typeof codingHomeworkClient.submitGroupChallengeAnswers>[3]) =>
        codingHomeworkClient.submitGroupChallengeAnswers(courseId, groupId, activityId, input)
    };
  }, [codingHomeworkClient, courseId, groupId, studentPreview]);
  const workflowRequest = useMemo(() => !courseId || studentPreview ? undefined : <T,>(route: string, init?: RequestInit, onProgress?: (progress: HomeworkTestGenerationProgress) => void) => apiRequest<T, HomeworkTestGenerationProgress>(
    `/courses/${courseId}/${activityProps.canManage ? `activities/${activityProps.activity.id}` : `groups/${groupId}/activities/assigned/${activityProps.activity.id}`}/coding-homework-grader/${route}`, init, onProgress), [courseId, groupId, studentPreview, activityProps.canManage, activityProps.activity.id]);
  return (
    <CodingHomeworkGraderActivityView
      {...activityProps}
      authoringGradingPortalTarget={authoringGradingPortalTarget}
      activityFileUrl={(attachmentId) =>
        apiAbsoluteUrl(
          groupId
            ? `/courses/${courseId}/groups/${groupId}/activities/assigned/${activityProps.activity.id}/coding-homework-grader/activity-file?attachmentId=${encodeURIComponent(attachmentId)}`
            : `/courses/${courseId}/activities/${activityProps.activity.id}/coding-homework-grader/activity-file?attachmentId=${encodeURIComponent(attachmentId)}`
        )
      }
      providedFilesUrl={apiAbsoluteUrl(groupId
        ? `/courses/${courseId}/groups/${groupId}/activities/assigned/${activityProps.activity.id}/coding-homework-grader/provided-files-download`
        : `/courses/${courseId}/activities/${activityProps.activity.id}/coding-homework-grader/provided-files-download`)}
      submittedFilesUrl={groupId ? apiAbsoluteUrl(`/courses/${courseId}/groups/${groupId}/activities/assigned/${activityProps.activity.id}/coding-homework-grader/submitted-download`) : undefined}
      workflowRequest={workflowRequest}
      authoringClient={authoringClient}
      preflightClient={preflightClient}
      submissionClient={submissionClient}
      onSubmitted={onSubmitted}
    />
  );
}

function WebDesignCodingExerciseActivityRenderer(props: ActivityRendererProps<typeof WebDesignCodingExerciseActivityView>) {
  const {
    activityRouteCourseId,
    groupId,
    hasQuestionAuthoringAgent: _hasQuestionAuthoringAgent,
    onSubmitted,
    showReleasedAnswers: _showReleasedAnswers,
    releasedMaxScore: _releasedMaxScore,
    studentViewMode: _studentViewMode,
    onNewAttemptAvailabilityChange: _onNewAttemptAvailabilityChange,
    onPreviousSubmissionsAvailabilityChange: _onPreviousSubmissionsAvailabilityChange,
    studentPreview,
    ...activityProps
  } = props;
  const courseId = activityRouteCourseId ?? activityProps.course?.id;
  const executionStateHost = useStandaloneResponseDraftHost({
    activityId: activityProps.activity.id,
    canManage: activityProps.canManage,
    courseId,
    groupActivityId: activityProps.activity.assignment?.id,
    groupId,
    studentPreview
  });
  return (
    <WebDesignCodingExerciseActivityView
      {...activityProps}
      webDesignClient={{
        listTests: async (courseId, activityId) => {
          const result = groupId
            ? await api.groupWebDesignExerciseTests(courseId, groupId, activityId)
            : await api.webDesignExerciseTests(courseId, activityId);
          return {
            tests: result.tests as WebDesignExerciseTest[],
            referenceBundle: result.referenceBundle as WebDesignExerciseReferenceBundle | null
          };
        },
        saveTests: async (courseId, activityId, input) => {
          const result = groupId
            ? await api.saveGroupWebDesignExerciseTests(courseId, groupId, activityId, input)
            : await api.saveWebDesignExerciseTests(courseId, activityId, input);
          return {
            tests: result.tests as WebDesignExerciseTest[],
            referenceBundle: result.referenceBundle as WebDesignExerciseReferenceBundle | null
          };
        },
        getExpectedResult: async (courseId, activityId) => {
          return groupId
            ? await api.groupWebDesignExerciseExpectedResult(courseId, groupId, activityId)
            : await api.webDesignExerciseExpectedResult(courseId, activityId);
        },
        runCode: async (courseId, activityId, input) => {
          const result = studentPreview && groupId
            ? await api.executeStudentPreviewAction<{ submission: WebDesignExerciseSubmission }>(courseId, groupId, activityId, "run", input)
            : groupId
            ? await api.runGroupWebDesignExercise(courseId, groupId, activityId, input)
            : await api.runWebDesignExercise(courseId, activityId, input);
          return { submission: result.submission as WebDesignExerciseSubmission };
        },
        listRuns: async (courseId, activityId) => {
          if (studentPreview) return { submissions: [] };
          const result = groupId
            ? await api.groupWebDesignExerciseRuns(courseId, groupId, activityId)
            : await api.webDesignExerciseRuns(courseId, activityId);
          return { submissions: result.submissions as WebDesignExerciseSubmission[] };
        },
        submitCode: async (courseId, activityId, input) => {
          const result = studentPreview && groupId
            ? await api.executeStudentPreviewAction<{ submission: WebDesignExerciseSubmission }>(courseId, groupId, activityId, "submit", input)
            : groupId
            ? await api.submitGroupWebDesignExercise(courseId, groupId, activityId, input)
            : await api.submitWebDesignExercise(courseId, activityId, input);
          return { submission: result.submission as WebDesignExerciseSubmission };
        },
        listSubmissions: async (courseId, activityId) => {
          if (studentPreview) return { submissions: [] };
          const result = groupId
            ? await api.groupWebDesignExerciseSubmissions(courseId, groupId, activityId)
            : await api.webDesignExerciseSubmissions(courseId, activityId);
          return { submissions: result.submissions as WebDesignExerciseSubmission[] };
        }
      }}
      executionStateHost={executionStateHost}
      onSubmitted={onSubmitted}
    />
  );
}

function McqActivityRenderer(props: ActivityRendererProps<typeof McqActivityView>) {
  const {
    activityRouteCourseId,
    groupId,
    hasQuestionAuthoringAgent,
    onSubmitted,
    showReleasedAnswers,
    releasedMaxScore,
    studentViewMode,
    onNewAttemptAvailabilityChange,
    onPreviousSubmissionsAvailabilityChange,
    studentPreview,
    ...activityProps
  } = props;
  const courseId = activityRouteCourseId;
  const mcqClient = useMemo(() => createMcqClient(apiRequest), []);
  const responseDraftHost = useStandaloneResponseDraftHost({
    activityId: activityProps.activity.id,
    canManage: activityProps.canManage,
    courseId,
    groupActivityId: activityProps.activity.assignment?.id,
    groupId,
    studentPreview
  });
  const submissionClient = useMemo(() => {
    if (!courseId || !groupId) {
      return undefined;
    }
    if (studentPreview && responseDraftHost) {
      return {
        getStatus: async () => ({
          submission: null,
          draft: (await responseDraftHost.load()) as { answers: Record<string, string[]> } | null,
          grade: null,
          attempts: [],
          availability: { attemptsRemaining: null, canStart: true, reason: null, gradesReleased: false }
        }),
        save: async (_activityId: string, answers: Record<string, string[]>) => { await responseDraftHost.save({ answers }); },
        submit: async (activityId: string, answers: Record<string, string[]>) => {
          const result = await api.executeStudentPreviewAction<{ submission: { answers: Record<string, string[]> } }>(courseId, groupId, activityId, "submit", { answers });
          await responseDraftHost.save({ answers });
          return result;
        },
        feedback: async (activityId: string, answers: Record<string, string[]>) =>
          (await api.executeStudentPreviewAction<{ feedback: Record<string, unknown> }>(courseId, groupId, activityId, "feedback", { answers })).feedback
      };
    }
    return {
      getStatus: async (activityId: string) => {
        const [status, draftState] = await Promise.all([
          mcqClient.groupSubmissionStatus(courseId, groupId, activityId),
          responseDraftHost?.load() ?? Promise.resolve(null)
        ]);
        return {
          ...status,
          draft: draftState ? { answers: asStudentAnswers(draftState.answers) } : null
        };
      },
      save: responseDraftHost
        ? async (_activityId: string, answers: Record<string, string[]>) => {
            await responseDraftHost.save({ answers });
          }
        : undefined,
      submit: async (activityId: string, answers: Record<string, string[]>) => {
        const result = await mcqClient.submitGroup(courseId, groupId, activityId, { answers });
        await responseDraftHost?.clear?.().catch(() => undefined);
        return { submission: result.submission };
      },
      feedback: async (activityId: string, answers: Record<string, string[]>) => {
        const result = await api.groupMcqFormativeFeedback(courseId, groupId, activityId, answers);
        return { ...result.evaluation?.feedback, deterministicGrade: result.grade };
      }
    };
  }, [courseId, groupId, mcqClient, responseDraftHost, studentPreview]);
  return (
    <McqActivityView
      {...activityProps}
      submissionClient={submissionClient}
      onSubmitted={onSubmitted}
      showCorrectAnswers={Boolean(showReleasedAnswers)}
      releasedMaxScore={releasedMaxScore}
      studentViewMode={studentViewMode}
      onNewAttemptAvailabilityChange={onNewAttemptAvailabilityChange}
      onPreviousSubmissionsAvailabilityChange={onPreviousSubmissionsAvailabilityChange}
      aiGenerationClient={
        activityProps.canManage && hasQuestionAuthoringAgent && courseId
          ? {
              generate: (input) => mcqClient.generate(courseId, activityProps.activity.id, input)
            }
          : undefined
      }
    />
  );
}

type TestItemRendererProps = TestStudentItemRendererContext & {
  courseId: string;
  locale: Locale;
  t: (key: string, params?: Record<string, string | number>) => string;
};

function McqTestItemRenderer({ executionHost, runtime, item }: TestItemRendererProps) {
  const submissionClient = useMemo(() => ({
    getStatus: async () => {
      const savedState = await executionHost.load();
      const itemAttempt = item.itemAttempt;
      const answers = asStudentAnswers(savedState?.answers);
      const completed = itemAttempt?.lifecycle === "submitted" || itemAttempt?.lifecycle === "graded";
      return {
        submission: itemAttempt || savedState ? { answers, lifecycle: itemAttempt?.lifecycle ?? "started" } : null,
        // A compound Test exposes one released parent grade. Child scores remain
        // private here and are shown only through the released Test breakdown.
        grade: null,
        availability: {
          attemptsRemaining: completed ? 0 : 1,
          canStart: !completed && runtime.attempt?.lifecycle === "started",
          reason: completed ? "This Test activity has already been submitted." : null
        }
      };
    },
    save: async (_activityId: string, answers: Record<string, string[]>) => {
      await executionHost.save({ answers });
    }
  }), [executionHost, item.itemAttempt, runtime.attempt]);

  return (
    <McqActivityView
      activity={{
        ...item.activity,
        assignment: {
          metadata: { assessmentMode: "summative" }
        }
      }}
      canManage={false}
      onSave={async () => item.activity}
      submissionClient={submissionClient}
      deferSubmission
      autosaveDelayMs={0}
      showCorrectAnswers={false}
      studentViewMode={runtime.attempt?.lifecycle === "started" ? "attempt" : "previous"}
    />
  );
}

const testItemRenderers: Record<string, ComponentType<TestItemRendererProps>> = {
  mcq: McqTestItemRenderer,
  "parsons-problem": ParsonsTestItemRenderer,
  "coding-exercise": CodingExerciseTestItemRenderer,
  "web-design-coding-exercise": WebDesignCodingExerciseTestItemRenderer
};

function CodingExerciseTestItemRenderer({ courseId, executionHost, item, locale, runtime }: TestItemRendererProps) {
  const readOnly = runtime.attempt?.lifecycle !== "started";
  const codingClient = useMemo(() => ({
    listHiddenTests: async () => ({ tests: [], referenceSolution: null }),
    saveHiddenTests: async () => ({ tests: [], referenceSolution: null }),
    runCode: async (_courseId: string, _activityId: string, input: unknown) => {
      if (!executionHost.executeAction) throw new Error("This Test cannot run sample code.");
      return executionHost.executeAction<{ execution: CodingExerciseExecution; practiceRuns?: import("@cognelo/plugin-coding-exercises").CodingPracticeRunAllowance }>("run", input);
    },
    listRuns: async () => {
      if (!executionHost.executeAction) return { executions: [] };
      const result = await executionHost.executeAction<{ practiceRuns: import("@cognelo/plugin-coding-exercises").CodingPracticeRunAllowance }>("practiceRunAllowance", {});
      return { executions: [], ...result };
    },
    submitCode: async () => { throw new Error("Submit the whole Test to grade this activity."); },
    listSubmissions: async () => ({ executions: [] })
  }), [executionHost]);
  return (
    <CodingExerciseActivityView
      activity={item.activity}
      canManage={false}
      course={{ id: courseId, title: runtime.test.activity.title }}
      onSave={async () => item.activity}
      codingClient={codingClient}
      executionStateHost={executionHost}
      deferSubmission
      readOnly={readOnly}
      locale={locale}
    />
  );
}

function WebDesignCodingExerciseTestItemRenderer({ courseId, executionHost, item, locale, runtime }: TestItemRendererProps) {
  const readOnly = runtime.attempt?.lifecycle !== "started";
  const webDesignClient = useMemo(() => ({
    listTests: async () => ({ tests: [], referenceBundle: null }),
    saveTests: async () => ({ tests: [], referenceBundle: null }),
    getExpectedResult: async () => ({ imageDataUrl: null }),
    runCode: async (_courseId: string, _activityId: string, input: unknown) => {
      if (!executionHost.executeAction) throw new Error("This Test cannot run sample code.");
      return executionHost.executeAction<{ submission: WebDesignExerciseSubmission }>("run", input);
    },
    listRuns: async () => ({ submissions: [] }),
    submitCode: async () => { throw new Error("Submit the whole Test to grade this activity."); },
    listSubmissions: async () => ({ submissions: [] })
  }), [executionHost]);
  return (
    <WebDesignCodingExerciseActivityView
      activity={item.activity}
      canManage={false}
      course={{ id: courseId }}
      onSave={async () => item.activity}
      webDesignClient={webDesignClient}
      executionStateHost={executionHost}
      deferSubmission
      readOnly={readOnly}
      locale={locale}
    />
  );
}

function ParsonsTestItemRenderer({ courseId, executionHost, item, locale, runtime, t }: TestItemRendererProps) {
  const config = useMemo(() => parseParsonsConfig(item.activity.config), [item.activity.config]);
  const completed = runtime.attempt?.lifecycle !== "started";
  const attemptId = item.itemAttempt?.id ?? `${runtime.attempt?.id ?? "test"}:${item.id}`;
  const startedAt = runtime.attempt?.startedAt ?? new Date().toISOString();
  const completedAt = completed ? runtime.attempt?.submittedAt ?? runtime.attempt?.gradedAt ?? startedAt : null;
  const attemptsClient = useMemo(() => {
    async function currentAttempt() {
      const saved = await executionHost.load();
      const parsed = parsonsAttemptStateSchema.safeParse(saved);
      const latestState = parsed.success ? parsed.data : createInitialParsonsAttemptState(config);
      if (!parsed.success && !completed) {
        // Persist the shuffled arrangement immediately. Otherwise an untouched
        // item could be graded from a newly randomized arrangement at submit.
        await executionHost.save({ ...latestState, hasAnswer: false });
      }
      return {
        id: attemptId,
        status: completed ? "completed" as const : "in_progress" as const,
        startedAt,
        lastInteractionAt: completedAt ?? startedAt,
        completedAt,
        latestState
      };
    }
    return {
      ensureAttempt: async () => ({ attempt: await currentAttempt(), attemptAvailability: { canStart: !completed, reason: null } }),
      listSubmissions: async () => ({ submissions: completed ? [{ attempt: await currentAttempt(), grade: null }] : [] }),
      updateAttempt: async (_activityId: string, _courseId: string, input: { state?: unknown; event?: { type: string } }) => {
        if (input.state) await executionHost.save({
          ...input.state as Record<string, unknown>,
          hasAnswer: input.event?.type !== "reset"
        });
        return { attempt: await currentAttempt() };
      }
    };
  }, [attemptId, completed, completedAt, config, executionHost, startedAt]);

  return (
    <ParsonsActivityView
      activity={{ ...item.activity, assignment: { id: runtime.attempt?.id ?? item.id, metadata: { assessmentMode: "summative" } } }}
      course={{ id: courseId, title: runtime.test.activity.title }}
      canManage={false}
      onSave={async () => item.activity}
      attemptsClient={attemptsClient}
      studentViewMode={completed ? "previous" : "attempt"}
      deferSubmission
      locale={locale}
      t={t}
    />
  );
}

type TestReviewItem = CourseTestAttemptReview["items"][number];

function McqTestGradebookReview({ item }: { item: TestReviewItem }) {
  const submissionClient = useMemo(() => ({
    getStatus: async () => ({
      submission: { answers: asStudentAnswers(item.itemAttempt.state.answers), lifecycle: item.itemAttempt.lifecycle },
      grade: item.itemAttempt.rawScore !== null && item.itemAttempt.rawMaxScore !== null ? {
        rawScore: item.itemAttempt.rawScore,
        rawMaxScore: item.itemAttempt.rawMaxScore,
        normalizedScore: item.itemAttempt.normalizedScore ?? undefined,
        normalizedMaxScore: item.itemAttempt.normalizedMaxScore ?? undefined
      } : null,
      availability: { attemptsRemaining: 0, canStart: false, reason: null }
    })
  }), [item.itemAttempt]);

  return (
    <McqActivityView
      activity={{ ...item.activity, assignment: { metadata: { assessmentMode: "summative" } } }}
      canManage={false}
      onSave={async () => item.activity}
      submissionClient={submissionClient}
      deferSubmission
      showCorrectAnswers
      showAnswerKey
      studentViewMode="previous"
    />
  );
}

const testGradebookReviewRenderers: Record<string, ComponentType<{ item: TestReviewItem }>> = {
  mcq: McqTestGradebookReview,
  "parsons-problem": ParsonsTestGradebookReview,
  "coding-exercise": CodingExerciseTestGradebookReview,
  "web-design-coding-exercise": WebDesignCodingExerciseTestGradebookReview
};

function CodingExerciseTestGradebookReview({ item }: { item: TestReviewItem }) {
  const sourceCode = typeof item.itemAttempt.state.sourceCode === "string" ? item.itemAttempt.state.sourceCode : "";
  const language = typeof item.activity.config?.language === "string" ? item.activity.config.language : "text";
  return sourceCode ? <CodeRenderer code={sourceCode} language={language} showLineNumbers /> : <p className="muted">No code was saved.</p>;
}

function WebDesignCodingExerciseTestGradebookReview({ item }: { item: TestReviewItem }) {
  return <WebDesignFilesReview files={item.itemAttempt.state.files} />;
}

function ParsonsTestGradebookReview({ item }: { item: TestReviewItem }) {
  const parsed = parsonsAttemptStateSchema.safeParse(item.itemAttempt.state);
  const config = parseParsonsConfig(item.activity.config);
  if (!parsed.success) return <p className="muted">No Parsons answer was saved.</p>;
  return (
    <div className="parsons-board">
      {parsed.data.blocks.map((block, index) => (
        <article className="parsons-block parsons-block-row" key={block.id}>
          <div className="parsons-code-line parsons-code-line-compact">
            <CodeRenderer
              className="parsons-inline-code"
              code={block.displayText}
              contentOffset={block.currentIndent * 18}
              language={config.language}
              showLineNumbers
              startingLineNumber={index + 1}
            />
          </div>
        </article>
      ))}
    </div>
  );
}

function McqTestReviewAll({ item, responses, t }: TestReviewAllItemContext) {
  const source = typeof item.activity.config?.source === "string" ? item.activity.config.source : "";
  const defaultCodeLanguage = typeof item.activity.config?.defaultCodeLanguage === "string" ? item.activity.config.defaultCodeLanguage : "none";
  const parsed = parseMcqSource(source, defaultCodeLanguage);
  const scoreSummary = summarizeNumbers(responses.flatMap((response) => {
    const percentage = itemScorePercentage(response.item);
    return percentage === null ? [] : [percentage];
  }));
  const questionReports = parsed.questions.map((question) => ({
    question,
    summary: summarizeMcqQuestionResponses(
      responses,
      question.id,
      question.choices.filter((choice) => choice.isCorrect).map((choice) => choice.id)
    )
  }));
  const totalQuestionResponses = responses.length * parsed.questions.length;
  const correctQuestionResponses = questionReports.reduce((total, report) => total + report.summary.correctCount, 0);
  const questionAccuracy = totalQuestionResponses ? (correctQuestionResponses / totalQuestionResponses) * 100 : null;

  return (
    <div className="stack">
      <section className="test-plugin-report stack stack-tight">
        <div>
          <p className="eyebrow">{t("courseDetail.reportActivityAnalysis")}</p>
          <h3>{t("courseDetail.reportMcqResults")}</h3>
        </div>
        <div className="test-report-metrics test-report-plugin-metrics">
          <PluginReportMetric label={t("courseDetail.reportResponses")} value={String(responses.length)} />
          <PluginReportMetric label={t("courseDetail.reportQuestions")} value={String(parsed.questions.length)} />
          <PluginReportMetric label={t("courseDetail.reportAverageScore")} value={formatReportPercentage(scoreSummary.mean)} />
          <PluginReportMetric label={t("courseDetail.reportMedianScore")} value={formatReportPercentage(scoreSummary.median)} />
          <PluginReportMetric label={t("courseDetail.reportQuestionAccuracy")} value={formatReportPercentage(questionAccuracy)} />
          <PluginReportMetric
            label={t("courseDetail.reportScoreSpread")}
            value={scoreSummary.standardDeviation === null ? "—" : formatReportDecimal(scoreSummary.standardDeviation)}
            note={t("courseDetail.reportPercentagePoints")}
          />
        </div>
      </section>
      {parsed.introBlocks.length ? <MarkdownBlocksView blocks={parsed.introBlocks} /> : null}
      {questionReports.map(({ question, summary }, questionIndex) => (
        <article className="stack test-report-question" key={question.id}>
          <div className="section-heading test-report-question-heading">
            <div className="stack stack-tight">
              <p className="eyebrow">{t("courseDetail.reportQuestion", { number: questionIndex + 1 })}</p>
              <h3>{question.title}</h3>
              <MarkdownBlocksView blocks={question.promptBlocks} />
            </div>
            <div className="row wrap test-report-question-stats">
              <span className="participant-status is-graded">
                {t("courseDetail.reportQuestionCorrect", {
                  count: summary.correctCount,
                  total: summary.responseCount,
                  rate: formatReportPercentage(summary.correctRate)
                })}
              </span>
              {summary.unansweredCount ? (
                <span className="participant-status is-missing">
                  {t("courseDetail.reportQuestionUnanswered", { count: summary.unansweredCount })}
                </span>
              ) : null}
            </div>
          </div>
          <div className="stack stack-tight">
            {question.choices.map((choice) => {
              const students = respondentsForMcqChoice(responses, question.id, choice.id);
              const studentNames = students.map((student) => `${student.participantName} (${student.groupTitle})`);
              return (
                <div
                  className={`test-report-choice${choice.isCorrect ? " is-correct" : ""}`}
                  key={choice.id}
                >
                  <span
                    aria-label={t(choice.isCorrect ? "courseDetail.correctAnswer" : "courseDetail.incorrectAnswer")}
                    style={{ color: choice.isCorrect ? "#15803d" : "#64748b", flex: "0 0 auto", fontWeight: 900 }}
                  >
                    {choice.isCorrect ? "✓" : "○"}
                  </span>
                  <span style={{ flex: 1, minWidth: 0 }}><MarkdownBlocksView blocks={choice.blocks} compact /></span>
                  {students.length ? (
                    <TestReviewChoiceBadge
                      incorrect={!choice.isCorrect}
                      students={students}
                      studentNames={studentNames}
                      ariaLabel={t("courseDetail.choiceSelectedBy", { count: students.length, names: studentNames.join(", ") })}
                    />
                  ) : null}
                </div>
              );
            })}
          </div>
        </article>
      ))}
    </div>
  );
}

function PluginReportMetric({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <article className="test-report-metric">
      <span>{label}</span>
      <strong>{value}</strong>
      {note ? <small>{note}</small> : null}
    </article>
  );
}

function formatReportPercentage(value: number | null) {
  return value === null ? "—" : `${formatReportDecimal(value)}%`;
}

function formatReportDecimal(value: number) {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

function TestReviewChoiceBadge({
  incorrect,
  students,
  studentNames,
  ariaLabel
}: {
  incorrect: boolean;
  students: TestReviewAllItemContext["responses"];
  studentNames: string[];
  ariaLabel: string;
}) {
  const anchorRef = useRef<HTMLSpanElement>(null);
  const tooltipRef = useRef<HTMLSpanElement>(null);
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState({ left: 16, top: 16, width: 190 });

  useLayoutEffect(() => {
    if (!open) return;
    function placeTooltip() {
      const anchor = anchorRef.current;
      const tooltip = tooltipRef.current;
      if (!anchor || !tooltip) return;
      const margin = 16;
      const gap = 8;
      const anchorRect = anchor.getBoundingClientRect();
      const width = Math.min(320, Math.max(160, window.innerWidth - margin * 2));
      const tooltipHeight = tooltip.getBoundingClientRect().height;
      const left = Math.min(
        Math.max(margin, anchorRect.right - width),
        Math.max(margin, window.innerWidth - width - margin)
      );
      const above = anchorRect.top - tooltipHeight - gap;
      const below = anchorRect.bottom + gap;
      const top = above >= margin
        ? above
        : Math.min(below, Math.max(margin, window.innerHeight - tooltipHeight - margin));
      setPosition({ left, top, width });
    }
    placeTooltip();
    window.addEventListener("resize", placeTooltip);
    window.addEventListener("scroll", placeTooltip, true);
    return () => {
      window.removeEventListener("resize", placeTooltip);
      window.removeEventListener("scroll", placeTooltip, true);
    };
  }, [open, studentNames.length]);

  return (
    <>
      <span
        aria-label={ariaLabel}
        className={`test-review-choice-count${incorrect ? " is-incorrect" : ""}`}
        ref={anchorRef}
        tabIndex={0}
        onBlur={() => setOpen(false)}
        onFocus={() => setOpen(true)}
        onMouseEnter={() => setOpen(true)}
        onMouseLeave={() => setOpen(false)}
      >
        {students.length}
      </span>
      {open && typeof document !== "undefined" ? createPortal(
        <span
          className="test-review-choice-students"
          ref={tooltipRef}
          role="tooltip"
          style={{ left: position.left, top: position.top, width: position.width }}
        >
          {studentNames.map((name, index) => <span key={students[index].participantId}>{name}</span>)}
        </span>,
        document.body
      ) : null}
    </>
  );
}

const testReviewAllRenderers: Record<string, ComponentType<TestReviewAllItemContext>> = {
  mcq: McqTestReviewAll,
  "parsons-problem": ParsonsTestReviewAll,
  "coding-exercise": CodingExerciseTestReviewAll,
  "web-design-coding-exercise": WebDesignCodingExerciseTestReviewAll
};

function CodingExerciseTestReviewAll({ item, responses }: TestReviewAllItemContext) {
  const language = typeof item.activity.config?.language === "string" ? item.activity.config.language : "text";
  return (
    <div className="stack">
      {responses.map((response) => {
        const sourceCode = typeof response.item.itemAttempt.state.sourceCode === "string" ? response.item.itemAttempt.state.sourceCode : "";
        return (
          <article className="card card-compact stack" key={response.participantId}>
            <div className="section-heading"><div><strong>{response.participantName}</strong><p className="muted">{response.groupTitle}</p></div></div>
            {sourceCode ? <CodeRenderer code={sourceCode} language={language} showLineNumbers /> : <p className="muted">No code was saved.</p>}
          </article>
        );
      })}
    </div>
  );
}

function WebDesignCodingExerciseTestReviewAll({ responses }: TestReviewAllItemContext) {
  return (
    <div className="stack">
      {responses.map((response) => (
        <article className="card card-compact stack" key={response.participantId}>
          <div className="section-heading"><div><strong>{response.participantName}</strong><p className="muted">{response.groupTitle}</p></div></div>
          <WebDesignFilesReview files={response.item.itemAttempt.state.files} />
        </article>
      ))}
    </div>
  );
}

function WebDesignFilesReview({ files }: { files: unknown }) {
  const normalized = Array.isArray(files)
    ? files.flatMap((file, index) => file && typeof file === "object" && !Array.isArray(file) && typeof (file as Record<string, unknown>).starterCode === "string"
      ? [{
          id: typeof (file as Record<string, unknown>).id === "string" ? (file as Record<string, unknown>).id as string : `file-${index}`,
          path: typeof (file as Record<string, unknown>).path === "string" ? (file as Record<string, unknown>).path as string : "file",
          language: typeof (file as Record<string, unknown>).language === "string" ? (file as Record<string, unknown>).language as string : "text",
          code: (file as Record<string, unknown>).starterCode as string
        }]
      : [])
    : [];
  return normalized.length ? (
    <div className="stack">
      {normalized.map((file) => <section className="stack stack-tight" key={`${file.id}:${file.path}`}><strong>{file.path}</strong><CodeRenderer code={file.code} language={file.language} showLineNumbers /></section>)}
    </div>
  ) : <p className="muted">No files were saved.</p>;
}

function ParsonsTestReviewAll({ item, responses, t }: TestReviewAllItemContext) {
  const config = parseParsonsConfig(item.activity.config);
  const parsedResponses = responses.flatMap((response) => {
    const parsed = parsonsAttemptStateSchema.safeParse(response.item.itemAttempt.state);
    return parsed.success ? [{ ...response, state: parsed.data }] : [];
  });
  const correctCount = parsedResponses.filter((response) => response.state.lastEvaluation?.isCorrect).length;
  return (
    <div className="stack">
      <div className="row wrap">
        <span className="participant-status is-graded">{t("courseDetail.correctResponses", { count: correctCount })}</span>
        <span className="participant-status">{t("courseDetail.incorrectResponses", { count: parsedResponses.length - correctCount })}</span>
      </div>
      {parsedResponses.map((response) => (
        <article className="card card-compact stack" key={response.participantId}>
          <div className="section-heading">
            <div><strong>{response.participantName}</strong><p className="muted">{response.groupTitle}</p></div>
            <strong>{response.state.lastEvaluation?.isCorrect ? t("courseDetail.correctAnswer") : t("courseDetail.incorrectAnswer")}</strong>
          </div>
          <pre className="code-block">{response.state.blocks.map((block) => `${"  ".repeat(block.currentIndent)}${block.displayText}`).join("\n")}</pre>
          <span className="muted">{config.language}</span>
        </article>
      ))}
    </div>
  );
}

export function renderTestReviewAllItem(context: TestReviewAllItemContext) {
  const Renderer = testReviewAllRenderers[context.item.activityTypeKey];
  return Renderer ? <Renderer {...context} /> : null;
}

function TestActivityRenderer(props: ActivityRendererProps<typeof TestActivityView>) {
  const t = typeof props.t === "function" ? props.t as (key: string, params?: Record<string, string | number>) => string : (key: string) => key;
  return (
    <TestActivityView
      {...props}
      isItemAnswered={isTestItemAnswered}
      renderStudentItem={(context) => {
        const Renderer = testItemRenderers[context.item.activity.activityType.key];
        return Renderer ? (
          <Renderer
            {...context}
            courseId={props.activityRouteCourseId ?? props.course?.id ?? ""}
            locale={props.locale}
            t={t}
          />
        ) : null;
      }}
    />
  );
}

function asStudentAnswers(value: unknown): Record<string, string[]> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(
    Object.entries(value).flatMap(([questionId, choiceIds]) =>
      Array.isArray(choiceIds) && choiceIds.every((choiceId) => typeof choiceId === "string")
        ? [[questionId, choiceIds as string[]]]
        : []
    )
  );
}

function ParsonsBankActivityRenderer(context: BankActivityRendererContext) {
  const authoringPreviewPortalTarget = useActivityEditorPreviewPortalTarget();
  const parsonsClient = createParsonsClient(apiRequest);
  return (
    <ParsonsActivityView
      authoringPreviewPortalTarget={authoringPreviewPortalTarget}
      activity={context.activity}
      canManage
      course={{ id: context.activityBankId, title: context.bankTitle }}
      onSave={context.onSave}
      attemptsClient={undefined}
      t={context.t}
      locale={context.locale}
      aiGenerationClient={
        context.hasQuestionAuthoringAgent
          ? {
              generate: (input) => parsonsClient.generateBank(context.activityBankId, context.bankActivityId, input)
            }
          : undefined
      }
    />
  );
}

function CodingExerciseBankActivityRenderer(context: BankActivityRendererContext) {
  const authoringGradingPortalTarget = useActivityEditorGradingPortalTarget();
  const authoringSolutionPortalTarget = useActivityEditorSolutionPortalTarget();
  return (
    <CodingExerciseActivityView
      activity={context.activity}
      canManage
      course={{ id: context.activityBankId, title: context.bankTitle }}
      onSave={context.onSave}
      locale={context.locale}
      authoringGradingPortalTarget={authoringGradingPortalTarget}
      authoringSolutionPortalTarget={authoringSolutionPortalTarget}
      codingClient={{
        listProgrammingLanguages: () => api.programmingLanguages(),
        listHiddenTests: async (_courseId, activityId) => api.bankCodingExerciseHiddenTests(context.activityBankId, activityId),
        saveHiddenTests: async (_courseId, activityId, input) => api.saveBankCodingExerciseHiddenTests(context.activityBankId, activityId, input),
        runCode: async () => {
          throw new Error(context.t("bankActivityPage.runUnavailable"));
        },
        listRuns: async () => ({ executions: [] }),
        submitCode: async () => {
          throw new Error(context.t("bankActivityPage.submitUnavailable"));
        },
        listSubmissions: async () => ({ executions: [] })
      }}
      aiGenerationClient={
        context.hasQuestionAuthoringAgent
          ? {
              generatePrompt: (input) => api.generateBankCodingExercisePrompt(context.activityBankId, context.bankActivityId, input),
              generateSolution: (input) => api.generateBankCodingExerciseSolution(context.activityBankId, context.bankActivityId, input),
              generateRubric: (input, signal) => api.generateBankCodingExerciseRubric(context.activityBankId, context.bankActivityId, input, signal),
              saveRubricGuidance: (guidance) => api.saveBankCodingExerciseRubricGuidance(context.activityBankId, context.bankActivityId, guidance),
              generateTests: (input) => api.generateBankCodingExerciseTests(context.activityBankId, context.bankActivityId, input)
            }
          : undefined
      }
    />
  );
}

function CodingHomeworkGraderBankActivityRenderer(context: BankActivityRendererContext) {
  const authoringGradingPortalTarget = useActivityEditorGradingPortalTarget();
  const codingHomeworkClient = useMemo(() => createCodingHomeworkGraderClient(apiRequest), []);
  const authoringClient = useMemo(
    () => ({
      get: (activityId: string) => codingHomeworkClient.getBankAuthoring(context.activityBankId, activityId),
      importRequirements: (activityId: string, input: Parameters<typeof codingHomeworkClient.importBankRequirements>[2]) =>
        codingHomeworkClient.importBankRequirements(context.activityBankId, activityId, input),
      save: (activityId: string, input: Parameters<typeof codingHomeworkClient.saveBankAuthoring>[2]) =>
        codingHomeworkClient.saveBankAuthoring(context.activityBankId, activityId, input),
      deleteProvidedFile: (activityId: string, attachmentId: string) =>
        codingHomeworkClient.deleteBankProvidedFile(context.activityBankId, activityId, attachmentId),
      uploadProvidedFile: (activityId: string, input: Parameters<typeof codingHomeworkClient.uploadBankProvidedFile>[2]) =>
        codingHomeworkClient.uploadBankProvidedFile(context.activityBankId, activityId, input),
      uploadAssignmentPdf: (activityId: string, input: Parameters<typeof codingHomeworkClient.uploadBankAssignmentPdf>[2]) =>
        codingHomeworkClient.uploadBankAssignmentPdf(context.activityBankId, activityId, input)
    }),
    [codingHomeworkClient, context.activityBankId]
  );
  const solutionRequest = useMemo(() => <T,>(route: string, init?: RequestInit, onProgress?: (progress: HomeworkTestGenerationProgress) => void) => apiRequest<T, HomeworkTestGenerationProgress>(`/activity-banks/${context.activityBankId}/activities/${context.activity.id}/coding-homework-grader/${route}`, init, onProgress), [context.activityBankId, context.activity.id]);
  return (
    <CodingHomeworkGraderActivityView
      authoringGradingPortalTarget={authoringGradingPortalTarget}
      providedFilesUrl={apiAbsoluteUrl(`/activity-banks/${context.activityBankId}/activities/${context.activity.id}/coding-homework-grader/provided-files-download`)}
      solutionRequest={solutionRequest}
      activity={context.activity}
      activityFileUrl={(attachmentId) =>
        apiAbsoluteUrl(
          `/activity-banks/${context.activityBankId}/activities/${context.activity.id}/coding-homework-grader/activity-file?attachmentId=${encodeURIComponent(attachmentId)}`
        )
      }
      canManage
      locale={context.locale}
      onSave={context.onSave}
      authoringClient={authoringClient}
    />
  );
}

function McqBankActivityRenderer(context: BankActivityRendererContext) {
  const mcqClient = createMcqClient(apiRequest);
  return (
    <McqActivityView
      activity={context.activity}
      canManage
      aiGenerationClient={
        context.hasQuestionAuthoringAgent
          ? {
              generate: (input) => mcqClient.generateBank(context.activityBankId, context.bankActivityId, input)
            }
          : undefined
      }
      onSave={context.onSave}
      locale={context.locale}
    />
  );
}

function WebDesignCodingExerciseBankActivityRenderer(context: BankActivityRendererContext) {
  return (
    <WebDesignCodingExerciseActivityView
      activity={context.activity}
      canManage
      course={{ id: context.activityBankId }}
      onSave={context.onSave}
      locale={context.locale}
      webDesignClient={{
        listTests: async (_courseId, activityId) => api.bankWebDesignExerciseTests(context.activityBankId, activityId),
        saveTests: async (_courseId, activityId, input) => api.saveBankWebDesignExerciseTests(context.activityBankId, activityId, input),
        getExpectedResult: async (_courseId, activityId) => api.bankWebDesignExerciseExpectedResult(context.activityBankId, activityId),
        runCode: async () => {
          throw new Error(context.t("bankActivityPage.runUnavailable"));
        },
        listRuns: async () => ({ submissions: [] }),
        submitCode: async () => {
          throw new Error(context.t("bankActivityPage.submitUnavailable"));
        },
        listSubmissions: async () => ({ submissions: [] })
      }}
    />
  );
}

export const activityRenderers = {
  test: TestActivityRenderer,
  "coding-exercise": CodingExerciseActivityRenderer,
  "coding-homework-grader": CodingHomeworkGraderActivityRenderer,
  "parsons-problem": ParsonsActivityRenderer,
  mcq: McqActivityRenderer,
  "web-design-coding-exercise": WebDesignCodingExerciseActivityRenderer
} as const;

// These renderers implement a separate read-only `studentViewMode="previous"`.
// Do not open an ordinary editor through the history tab for other activity types.
export const studentSubmissionHistoryTypes: ReadonlySet<string> = new Set(["test", "coding-exercise", "mcq", "parsons-problem"]);

/**
 * Explicit fail-closed registry for the Student view route. Never fall back to
 * activityRenderers here: every entry must deliberately adapt writes to the
 * browser-scoped state host or the stateless preview API.
 */
export const studentPreviewRenderers = {
  test: TestActivityRenderer,
  "coding-exercise": CodingExerciseActivityRenderer,
  "parsons-problem": ParsonsActivityRenderer,
  mcq: McqActivityRenderer,
  "web-design-coding-exercise": WebDesignCodingExerciseActivityRenderer
} as const;

validateStudentViewClientContracts({
  definitions: listActivityDefinitions(),
  interactiveActivityTypeKeys: Object.keys(studentPreviewRenderers),
  testItemActivityTypeKeys: Object.keys(testItemRenderers)
});

export const bankActivityRenderers: Record<string, (context: BankActivityRendererContext) => ReactNode> = {
  "coding-exercise": CodingExerciseBankActivityRenderer,
  "coding-homework-grader": CodingHomeworkGraderBankActivityRenderer,
  "parsons-problem": ParsonsBankActivityRenderer,
  mcq: McqBankActivityRenderer,
  "web-design-coding-exercise": WebDesignCodingExerciseBankActivityRenderer
};

export const manualGradingRenderers: Record<string, (context: ManualGradingRendererContext) => ReactNode> = {
  "coding-exercise-manual-grading": (context) => (
    <CodingExerciseManualGradingPanel
      {...context}
      attempts={context.attempts as CodingExerciseReviewAttempt[]}
      selectedAttempt={context.selectedAttempt as CodingExerciseReviewAttempt | null}
    />
  ),
  "test-manual-grading": (context) => (
    <TestManualGradingPanel
      key={`${context.row.participantId}:${context.selectedAttempt?.id ?? "loading"}`}
      {...context}
      attempts={context.attempts as CourseTestAttemptReview[]}
      selectedAttempt={context.selectedAttempt as CourseTestAttemptReview | null}
      readOnly={Boolean(context.readOnly)}
      onReviewed={context.onTestReviewSaved ?? (async () => undefined)}
      feedbackRendererFor={getAiFeedbackReviewRenderer}
      calculateGradePercent={getAiFeedbackReviewCalculatedGradePercent}
      renderItemReview={(item) => {
        const Renderer = testGradebookReviewRenderers[item.activityTypeKey];
        return Renderer ? <Renderer item={item} /> : null;
      }}
    />
  ),
  "parsons-manual-grading": (context) => (
    <ParsonsManualGradingPanel
      {...context}
      attempts={context.attempts as ParsonsGradebookAttemptRecord[]}
      selectedAttempt={context.selectedAttempt as ParsonsGradebookAttemptRecord | null}
    />
  ),
  "mcq-manual-grading": (context) => (
    <McqManualGradingPanel {...context} attempts={context.attempts as McqSubmission[]} selectedAttempt={context.selectedAttempt as McqSubmission | null} />
  ),
  "coding-homework-grader-manual-grading": (context) => <CodingHomeworkReviewRenderer {...context} />
};

function CodingHomeworkReviewRenderer(context: ManualGradingRendererContext) {
  const client = useMemo(() => createCodingHomeworkGraderClient(apiRequest), []);
  const attemptId = context.selectedAttempt?.id;
  const { courseId, row } = context;
  const readFile = useCallback((path: string, signal: AbortSignal) => {
    if (!attemptId) return Promise.reject(new Error("No submission selected."));
    return client.groupGradebookFile(courseId, row.groupId, row.activityId, { participantId: row.participantId, attemptId, path }, signal);
  }, [client, courseId, row.groupId, row.activityId, row.participantId, attemptId]);
  return <CodingHomeworkManualGradingPanel {...context} readFile={readFile}
    attempts={context.attempts as CodingHomeworkGradebookAttemptRecord[]}
    selectedAttempt={context.selectedAttempt as CodingHomeworkGradebookAttemptRecord | null} />;
}

export function getManualGradingRenderer(activityTypeKey: string) {
  const rendererKey = getActivityDefinition(activityTypeKey)?.manualGrading?.rendererKey;
  return rendererKey ? manualGradingRenderers[rendererKey] ?? null : null;
}

export const aiFeedbackReviewRenderers: Record<string, (context: AiFeedbackReviewRendererContext) => ReactNode> = {
  "homework-rubric-review": context => <HomeworkRubricReviewRenderer {...context} />,
  "coding-exercise-ai-feedback-review": context => <CodingFeedbackReviewRenderer {...context} />,
  "mcq-ai-feedback-review": (context) => <McqAiFeedbackReview {...context} />
};

function CodingFeedbackReviewRenderer(context: AiFeedbackReviewRendererContext) {
  const { locale } = useI18n();
  return <CodingExerciseAiFeedbackReview {...context} locale={locale} />;
}

function HomeworkRubricReviewRenderer(context: AiFeedbackReviewRendererContext) {
  const { locale } = useI18n();
  const client = useMemo(() => createCodingHomeworkGraderClient(apiRequest), []);
  const { courseId, groupId, activityId, participantId, submissionId, canRunTests, coreAttemptId } = context.submission;
  const readFile = useCallback((path: string, signal: AbortSignal) => client.groupGradebookFile(String(courseId), String(groupId), String(activityId), {
    participantId: String(participantId), attemptId: String(submissionId), path
  }, signal), [client, courseId, groupId, activityId, participantId, submissionId]);
  return <HomeworkRubricReview key={String(submissionId)} {...context} locale={locale} readFile={readFile}
    runTests={canRunTests === true ? context.onRunTests : undefined}
    saveTestOutcomes={canRunTests === true && typeof coreAttemptId === "string" && context.onTestOutcomesSaved ? async decision => {
      await client.saveTestOutcomes(String(courseId), String(groupId), String(activityId), { attemptId: coreAttemptId, ...decision });
      const { review } = await api.activityAttemptAiFeedbackReview(String(courseId), coreAttemptId);
      await context.onTestOutcomesSaved?.(review);
    } : undefined}
    saveTestContext={canRunTests === true && typeof coreAttemptId === "string" ? value =>
      client.saveTestContext(String(courseId), String(groupId), String(activityId), { attemptId: coreAttemptId, ...value }) : undefined} />;
}

export function getAiFeedbackReviewRenderer(activityTypeKey: string) {
  const rendererKey = getActivityDefinition(activityTypeKey)?.aiFeedback?.rendererKey;
  return rendererKey ? aiFeedbackReviewRenderers[rendererKey] ?? null : null;
}

export function getAiFeedbackReviewCalculatedGradePercent(activityTypeKey: string, feedback: Record<string, unknown>) {
  if (activityTypeKey === "coding-homework-grader" && isHomeworkFeedback(feedback)) return calculateHomeworkFeedback(feedback).combinedScore;
  const rendererKey = getActivityDefinition(activityTypeKey)?.aiFeedback?.rendererKey;
  if (rendererKey !== "coding-exercise-ai-feedback-review") return null;
  return getCodingExerciseGradingBreakdown(feedback)?.totalGrade ?? null;
}
