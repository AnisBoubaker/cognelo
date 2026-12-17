"use client";
import type { ReportTestRun } from "@cognelo/activity-ui";
import { HelpLabel, HelpTooltip } from "@cognelo/activity-ui";

import { ActionsMenu, type MenuAction } from "@/components/actions-menu";
import { EvaluationFlags } from "@/components/evaluation-flags";
import { EvaluationFlagReviewDialog } from "@/components/evaluation-flag-review-dialog";
import { evaluationFlagCopy } from "@/lib/evaluation-flag-copy";
import { useActivityStudentActions } from "@/lib/use-activity-student-actions";
import { useActivityBatchActions } from "@/lib/use-activity-batch-actions";
import { WorkInspectionDialog } from "@/components/work-inspection-dialog";
import { getActivityDefinition } from "@cognelo/activity-sdk";
import { ActivityLogs } from "@/components/activity-logs";
import type { ActivityClassAssessmentOverview, ActivityStudentAction, AutomaticGradingOption, GradingTeamScope } from "@cognelo/contracts";
import { useGradebookPluginActions } from "@/lib/use-gradebook-plugin-actions";
import { useGradingReportDownload } from "@/components/grading-report-download";
import { canManageSebPasswords, SebPasswordDialog, useSebPasswordDownload } from "@/components/seb-passwords";
import type { GradebookPluginAction } from "@/lib/api";
import { useAiGradingRun } from "@/lib/use-ai-grading-run";
import { AiGradingRunDialog } from "@/components/ai-grading-run-dialog";
import { DialogHeader } from "@cognelo/activity-ui";

import Link from "next/link";
import { useParams, usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ContextMenu, ProgressDialog, useBodyScrollLock, useDialogs, useNotifications } from "@cognelo/activity-ui";
import { createMcqClient } from "@cognelo/plugin-mcq";
import { createParsonsClient } from "@cognelo/plugin-parsons";
import { useAuth } from "@/components/auth-provider";
import { TeacherMessageAlertContext, useTeacherMessageAlerts } from "@/components/teacher-message-alerts";
import { AppShell } from "@/components/app-shell";
import { ActivityProgressBadge } from "@/components/activity-progress-badge";
import type { ActivityStudentProgress } from "@cognelo/contracts";
import { ActivityChatDialog } from "@/components/activity-chat";
import { ActivityBroadcastDialog, StaffActivityChat } from "@/components/activity-broadcast-dialog";
import { activityEditorHref } from "@/lib/activity-editor-navigation";
import { ActivitySettingsModal } from "@/components/activity-settings-dialog";
import { AppIcon } from "@/components/app-icon";
import { TestReviewAllPanel } from "@/components/test-review-all-panel";
import { ClassAssessmentOverview, ClassGradeOverview } from "@/components/class-overview-statistics";
import { ActivityReviewAllPanel, toActivityReviewResponse, type ActivityReviewResponse } from "@/components/activity-review-all-panel";
import { codingRubricResultsFromFeedback, type CodingRubricCriterion } from "@/lib/activity-review-all";
import { FinalOverrideButton, FinalOverrideDialog } from "@/components/final-override-dialog";
import { ReviewGradeField } from "@/components/review-grade-field";
import { ReviewAndGradeDialog } from "@/components/review-and-grade-dialog";
import { AnswerExportDialog } from "@/components/answer-export-dialog";
import { GradebookExportDialog } from "@/components/gradebook-export-dialog";
import { DeleteSubmissionDialog } from "@/components/delete-submission-dialog";
import {
  api,
  apiRequest,
  Course,
  CourseActivityInProgressAttempt,
  CourseGradebook,
  CourseGradebookRow,
  GradebookMutationAttempt,
  GradebookMutationGrade,
  TeacherAiFeedbackReview,
  type ActivityMessagingStatus
} from "@/lib/api";
import {
  getAiFeedbackReviewCalculatedGradePercent,
  getAiFeedbackReviewRenderer,
  getManualGradingRenderer,
  renderTestReviewAllItem
} from "@/lib/activity-renderers";
import { canExportActivityAnswers, getGradebookActivityActions } from "@/lib/gradebook-actions";
import { regradeReviewAttempt } from "@/lib/gradebook-review-run";
import { deletableSubmissions } from "@/lib/submission-deletion";
import { excludeAiGradingTemplateTargets } from "@/lib/ai-grading-batch";
import { type Locale, useI18n } from "@/lib/i18n";
import { latestCompletedTestAttempt, type TestReviewAllSubmission } from "@/lib/test-review-all";

type ReportTeam = { scope: GradingTeamScope; label: string };
type BatchPlan = { attemptIds: string[]; componentIds?: string[]; team?: ReportTeam; testRun?: "single" | "batch"; sharedSubmission?: boolean };

export default function GradebookActivityResultsPage() {
  const params = useParams<{ courseId: string; activityId: string }>();
  const searchParams = useSearchParams();
  const { courseId, activityId } = params;
  const router = useRouter();
  const pathname = usePathname();
  const groupId = searchParams.get("groupId") || undefined;
  const scopeKey = JSON.stringify([courseId, activityId, groupId]);
  const scopeRef = useRef(scopeKey);
  scopeRef.current = scopeKey;
  const origin = searchParams.get("origin") === "content" ? "content" : "gradebook";
  const requestedReportTab = searchParams.get("report") === "logs" ? "logs" : searchParams.get("report") === "overview" ? "overview" : searchParams.get("report") === "students" ? "students" : null;
  const { locale, t } = useI18n();
  const { user } = useAuth();
  const dialogs = useDialogs();
  const notifications = useNotifications();
  const mcqClient = useMemo(() => createMcqClient(apiRequest), []);
  const parsonsClient = useMemo(() => createParsonsClient(apiRequest), []);
  const [course, setCourse] = useState<Course | null>(null);
  const [gradebookSnapshot, setGradebook] = useState<CourseGradebook | null>(null);
  const [reportLoadError, setReportLoadError] = useState<string | null>(null);
  const activityGradebook = gradebookSnapshot?.filters.activityId === activityId ? gradebookSnapshot : null;
  const gradebook = activityGradebook?.filters.groupId === (groupId ?? null) ? activityGradebook : null;
  const [inProgressAttempts, setInProgressAttempts] = useState<CourseActivityInProgressAttempt[]>([]);
  const [studentProgress, setStudentProgress] = useState<ActivityStudentProgress[]>([]);
  const [studentProgressError, setStudentProgressError] = useState<string | null>(null);
  const progressErrorRef = useRef<string | null>(null);
  const ipFlagsRevisionRef = useRef<string | null | undefined>(undefined);
  const studentProgressRef = useRef(studentProgress);
  studentProgressRef.current = studentProgress;
  const inProgressAttemptsRef = useRef(inProgressAttempts);
  inProgressAttemptsRef.current = inProgressAttempts;
  const [savingGradeKey, setSavingGradeKey] = useState<string | null>(null);
  const [gradingChoice, setGradingChoice] = useState<{ scope: string; row?: CourseGradebookRow; team?: ReportTeam;
    options: AutomaticGradingOption[]; selected: string[] } | null>(null);
  const gradingChoiceOpen = gradingChoice?.scope === scopeKey;
  const gradingChoiceCancel = useRef<HTMLButtonElement>(null);
  useBodyScrollLock(gradingChoiceOpen);
  useEffect(() => { if (gradingChoiceOpen) gradingChoiceCancel.current?.focus(); }, [gradingChoiceOpen]);
  const [progressOperation, setProgressOperation] = useState<{
    title: string;
    message?: string;
    completed?: number;
    total?: number;
    progress?: number;
    cancel?: () => void;
  } | null>(null);
  const batchRequest = useRef<AbortController | null>(null);
  useEffect(() => () => batchRequest.current?.abort(), [scopeKey]);
  const [aiGradingBatchDialog, setAiGradingBatchDialog] = useState<{
    loading: boolean;
    ready: boolean;
    submitting: boolean;
    instructions: string | null;
    updateInstructions: boolean;
    templates: Array<{ attemptId: string; participantName: string; attemptNumber: number; questionCount?: number }>;
    selectedTemplateAttemptIds: string[];
    plan: BatchPlan;
    error: string;
  } | null>(null);
  const guidanceRequest = useRef<AbortController | null>(null);
  useEffect(() => () => guidanceRequest.current?.abort(), [scopeKey]);
  const [overrideRow, setOverrideRow] = useState<CourseGradebookRow | null>(null);
  const [reviewAndGradeRow, setReviewAndGradeRow] = useState<CourseGradebookRow | null>(null);
  const [reviewTeam, setReviewTeam] = useState<{ team: ReportTeam; participants: string[] } | null>(null);
  const [inspectionRow, setInspectionRow] = useState<CourseGradebookRow | null>(null);
  const [evaluationFlagRow, setEvaluationFlagRow] = useState<CourseGradebookRow | null>(null);
  const [submissionDeletionRow, setSubmissionDeletionRow] = useState<CourseGradebookRow | null>(null);
  const [answerExportTarget, setAnswerExportTarget] = useState<{ participantId?: string; team?: ReportTeam } | null>(null);
  const [showGradeExport, setShowGradeExport] = useState(false);
  const [showActivitySettings, setShowActivitySettings] = useState(searchParams.get("settings") === "1");
  const [showActivityMessenger, setShowActivityMessenger] = useState(false);
  const [messagingStatus, setMessagingStatus] = useState<ActivityMessagingStatus | null>(null);
  const [messagingParticipantId, setMessagingParticipantId] = useState<string | null>(null);
  const [messagingVersion, setMessagingVersion] = useState("");
  const [messagingEnabled, setMessagingEnabled] = useState(false);
  const [reportTab, setReportTab] = useState<"overview" | "students" | "logs">(
    requestedReportTab ?? (origin === "content" ? "overview" : "students")
  );
  const [reviewAll, setReviewAll] = useState<{
    loading: boolean;
    error: string;
    submissions: TestReviewAllSubmission[];
    activityTypeKey?: string;
    config?: Record<string, unknown>;
    responses?: ActivityReviewResponse[];
    solution?: unknown;
    tests?: Array<{ id: string; name: string }>;
    rubricCriteria?: CodingRubricCriterion[];
    assessment?: ActivityClassAssessmentOverview | null;
    mcqContext?: Parameters<typeof renderTestReviewAllItem>[0];
  } | null>(null);
  const reviewAllRequest = useRef(0);
  const openReviewAllRef = useRef<() => void>(() => undefined);
  const [feedbackReview, setFeedbackReview] = useState<{
    rows: CourseGradebookRow[];
    selectedIndex: number;
    review: TeacherAiFeedbackReview | null;
    draft: Record<string, unknown> | null;
    gradeDraft: string;
    gradeTouched: boolean;
    testDraftDirty?: boolean;
    gradeFollowsCalculated: boolean;
    preserveTeacherGrade: boolean;
    initialGrade: number | null;
    loading: boolean;
    saving: boolean;
    error: string;
  } | null>(null);

  const requestStudentProgress = useCallback(async () => {
    try {
      const result = await api.courseActivityProgress(courseId, activityId, groupId);
      if (scopeRef.current !== scopeKey) return null;
      progressErrorRef.current = null; setStudentProgressError(null);
      return result;
    } catch (error) {
      if (scopeRef.current !== scopeKey) return null;
      const message = error instanceof Error ? error.message : t("courseDetail.progressLoadError");
      if (progressErrorRef.current !== message) notifications.error(message);
      progressErrorRef.current = message; setStudentProgressError(message);
      return null;
    }
  }, [activityId, courseId, groupId, notifications, scopeKey, t]);

  const refresh = useCallback(async () => {
    const [courseResult, gradebookResult, inProgressResult] = await Promise.all([
      api.course(courseId),
      api.courseGradebook(courseId, { activityId, groupId }),
      requestStudentProgress()
    ]);
    if (scopeRef.current !== scopeKey) return;
    setCourse(courseResult.course);
    setGradebook(gradebookResult.gradebook);
    reviewAllRequest.current++;
    setReviewAll(null);
    if (inProgressResult) { setInProgressAttempts(inProgressResult.attempts); setStudentProgress(inProgressResult.progress ?? []); }
  }, [activityId, courseId, groupId, requestStudentProgress, scopeKey]);

  const aiGrading = useAiGradingRun(courseId, activityId, refresh, groupId);
  useEffect(() => {
    setAiGradingBatchDialog(null);
    setReviewTeam(null);
    setReviewAndGradeRow(null);
    setOverrideRow(null);
    setAnswerExportTarget(null);
  }, [scopeKey]);
  const refreshAiActions = aiGrading.refreshActions;
  useEffect(() => { if (gradebook) void refreshAiActions().catch(() => {}); }, [gradebook, refreshAiActions]);

  const loadReport = useCallback(() => {
    setReportLoadError(null);
    refresh().catch((err) => {
      if (scopeRef.current === scopeKey) setReportLoadError(err instanceof Error ? err.message : t("courseDetail.loadError"));
    });
  }, [refresh, scopeKey, t]);

  useEffect(() => {
    setInProgressAttempts([]);
    setStudentProgress([]);
    setReviewAll(null);
    loadReport();
  }, [loadReport]);

  useEffect(() => {
    setReportTab(requestedReportTab ?? (origin === "content" ? "overview" : "students"));
  }, [origin, requestedReportTab]);

  function selectSection(value: string) {
    const search = new URLSearchParams(searchParams.toString());
    if (value) search.set("groupId", value);
    else search.delete("groupId");
    search.set("report", reportTab);
    router.replace(`${pathname}?${search}`, { scroll: false });
  }

  useEffect(() => {
    if (reportTab !== "students") return;
    let cancelled = false;
    let refreshing = false;
    const refreshInProgressAttempts = async () => {
      if (document.visibilityState !== "visible" || refreshing) return;
      refreshing = true;
      try {
        const result = await requestStudentProgress();
        if (cancelled || !result) return;
        const completed = inProgressAttemptsRef.current.some((previous) => !result.attempts.some((next) =>
          next.participantId === previous.participantId && next.groupId === previous.groupId && next.attemptNumber === previous.attemptNumber
        ));
        const finished = (result.progress ?? []).some(next => next.state === "done" && studentProgressRef.current.some(previous =>
          previous.participantId === next.participantId && previous.groupId === next.groupId && (previous.state !== "done" || previous.submittedAt !== next.submittedAt)));
        const ipRevision = result.ipFlagsRevision ?? null;
        const ipChanged = ipRevision !== ipFlagsRevisionRef.current && (ipFlagsRevisionRef.current !== undefined || ipRevision !== null);
        ipFlagsRevisionRef.current = ipRevision;
        setInProgressAttempts(result.attempts);
        setStudentProgress(result.progress ?? []);
        if (completed || finished || ipChanged) {
          const updated = await api.courseGradebook(courseId, { activityId, groupId });
          if (!cancelled && scopeRef.current === scopeKey) setGradebook(updated.gradebook);
        }
      } catch {
        // Keep the last successful live status; the full page load owns visible error reporting.
      } finally { refreshing = false; }
    };
    void refreshInProgressAttempts();
    const intervalId = window.setInterval(() => void refreshInProgressAttempts(), 10_000);
    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
    };
  }, [activityId, courseId, groupId, reportTab, requestStudentProgress, scopeKey]);

  const rows = useMemo(() => gradebook?.rows ?? [], [gradebook]);
  const inProgressAttemptByParticipant = useMemo(() => new Map(
    inProgressAttempts.map((attempt) => [`${attempt.groupId}:${attempt.participantId}`, attempt])
  ), [inProgressAttempts]);
  const studentProgressByParticipant = useMemo(() => new Map(studentProgress.map(progress => [`${progress.groupId}:${progress.participantId}`, progress])), [studentProgress]);
  const reportActivity = course?.activities?.find((activity) => activity.id === activityId);
  const activityTitle = rows[0]?.activityTitle ?? gradebook?.items[0]?.activityTitle ?? reportActivity?.title ?? t("common.loading");
  const activityTypeKey = rows[0]?.activityTypeKey ?? gradebook?.items[0]?.activityTypeKey ?? reportActivity?.activityType.key ?? "";
  const activityActions = getGradebookActivityActions(activityTypeKey);
  const pluginActions = useGradebookPluginActions(courseId, activityId, activityTypeKey, groupId, gradebook);
  const gradingReport = useGradingReportDownload();
  const sebPasswords = useSebPasswordDownload(courseId);
  const [sebStudent, setSebStudent] = useState<CourseGradebookRow | null>(null);
  const studentActions = useActivityStudentActions(courseId, activityId, groupId, refresh);
  const batchActions = useActivityBatchActions(courseId, activityId, groupId, refresh);
  const isSummativeActivity = (rows[0]?.assessmentMode ?? gradebook?.items[0]?.assessmentMode) === "summative";
  const canManageCourse = Boolean(course?.permissions?.canManageCourse);
  const hasMessagingPermission = Boolean(
    course?.permissions?.canReleaseGrades ||
    course?.permissions?.sectionRoles.some((assignment) => (
      assignment.role === "teacher" && (!groupId || assignment.groupId === groupId)
    ))
  );
  const canMessageStudents = hasMessagingPermission && messagingEnabled;
  const alerts = useTeacherMessageAlerts(user?.id, `${courseId}:${activityId}:${groupId ?? "all"}`, hasMessagingPermission);
  const acceptMessagingStatus = alerts.acceptStatus;
  const unreadMessageCount = canMessageStudents ? messagingStatus?.unreadCount ?? 0 : 0;
  function openActivityMessenger() {
    setMessagingParticipantId(messagingStatus?.unreadParticipantId ?? null);
    setShowActivityMessenger(true);
  }

  useEffect(() => {
    let cancelled = false;
    setMessagingEnabled(false);
    setMessagingStatus(null);
    setShowActivityMessenger(false);
    if (!hasMessagingPermission || !user?.id) return;
    let pending = false;
    const refresh = async () => {
      if (document.visibilityState !== "visible" || pending) return;
      pending = true;
      try {
        const { messaging } = await api.activityMessagingStatus(courseId, activityId, groupId);
        if (cancelled) return;
        setMessagingEnabled(messaging.enabled);
        setMessagingVersion(messaging.version);
        setMessagingStatus(messaging);
        acceptMessagingStatus(messaging);
        if (!messaging.enabled) setShowActivityMessenger(false);
      } catch {
        // Keep the last known setting during a temporary network failure.
      } finally { pending = false; }
    };
    void refresh();
    const interval = window.setInterval(() => void refresh(), 10_000);
    window.addEventListener("focus", refresh);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
      window.removeEventListener("focus", refresh);
    };
  }, [activityId, courseId, groupId, hasMessagingPermission, acceptMessagingStatus, user?.id]);
  const groupTitle = groupId ? gradebook?.items.find((item) => item.groupId === groupId)?.groupTitle
    ?? course?.groups?.find((group) => group.id === groupId)?.title : null;
  const backHref = origin === "content"
    ? `/courses/${courseId}?tab=content${groupId ? `&view=group&groupId=${encodeURIComponent(groupId)}` : ""}`
    : groupId ? `/courses/${courseId}?tab=gradebook&groupId=${encodeURIComponent(groupId)}` : `/courses/${courseId}?tab=gradebook`;
  const backLabel = origin === "content" ? t("courseDetail.backToCourseContent") : t("courseDetail.backToCourseGradebook");
  const hasRowsWithSubmittedAttempts = rows.some((row) => hasSubmittedAttempt(row));
  const isTest = activityTypeKey === "test";

  async function refreshAfterSettings() {
    await refresh();
    setReviewAll(null);
    if (hasMessagingPermission) {
      await api.activityMessagingStatus(courseId, activityId, groupId)
        .then(({ messaging }) => setMessagingEnabled(messaging.enabled))
        .catch(() => { /* The regular messaging poll retries temporary failures. */ });
    }
  }

  async function openReviewAll() {
    const request = ++reviewAllRequest.current;
    const saveReview = (review: typeof reviewAll) => {
      if (scopeRef.current === scopeKey && reviewAllRequest.current === request) setReviewAll(review);
    };
    saveReview({ loading: true, error: "", submissions: [] });
    try {
      if (activityTypeKey === "coding-homework-grader") {
        const { assessment } = await api.activityClassAssessmentOverview(courseId, activityId, groupId);
        saveReview({ loading: false, error: "", submissions: [], assessment });
        return;
      }
      if (activityTypeKey !== "test") {
        const activityResult = await api.activity(courseId, activityId);
        let solution: unknown = null;
        let tests: Array<{ id: string; name: string }> = [];
        let rubricCriteria: CodingRubricCriterion[] = [];
        let aggregateResults = new Map<string, Array<{ testId: string; name: string; passed: boolean }>>();
        let aggregateRubricResults = new Map<string, Array<{ criterionId: string; scorePercent: number }>>();
        if (activityTypeKey === "coding-exercise") {
          const [definition, review] = await Promise.all([api.codingExerciseHiddenTests(courseId, activityId), api.codingExerciseReviewAll(courseId, activityId)]);
          solution = definition.referenceSolution?.sourceCode ?? null;
          tests = definition.tests.filter((test) => test.isEnabled).map((test) => ({ id: test.id, name: test.name }));
          rubricCriteria = definition.referenceSolution?.privateConfig.aiFeedback.criteria ?? [];
          aggregateResults = new Map(review.submissions.flatMap(({ participantId, attempts }) => {
            const row = rows.find((candidate) => candidate.participantId === participantId);
            const execution = row ? matchingPluginAttempt(row, attempts) : null;
            return execution ? [[participantId, normalizeCodingTestResults(execution.resultSummary.tests)] as const] : [];
          }));
          aggregateRubricResults = new Map(review.submissions.flatMap(({ participantId, attempts, rubricEvaluations }) => {
            const row = rows.find((candidate) => candidate.participantId === participantId);
            const execution = row ? matchingPluginAttempt(row, attempts) : null;
            const evaluation = execution ? rubricEvaluations.find((candidate) => candidate.executionId === execution.id) : null;
            return evaluation ? [[participantId, evaluation.criteria] as const] : [];
          }));
        }
        if (activityTypeKey === "web-design-coding-exercise") {
          const [definition, review] = await Promise.all([api.webDesignExerciseTests(courseId, activityId), api.webDesignExerciseReviewAll(courseId, activityId)]);
          solution = definition.referenceBundle?.files ?? null;
          tests = definition.tests.filter((test) => test.isEnabled && test.kind === "hidden").map((test) => ({ id: test.id, name: test.name }));
          aggregateResults = new Map(review.submissions.flatMap(({ participantId, attempts }) => {
            const row = rows.find((candidate) => candidate.participantId === participantId);
            const submission = row ? matchingPluginAttempt(row, attempts) : null;
            return submission ? [[participantId, submission.testResults.flatMap((result) => result.testId ? [{ testId: result.testId, name: result.name, passed: result.status === "completed" && (result.score ?? 0) >= result.weight }] : [])] as const] : [];
          }));
        }
        const loaded = await Promise.all(rows.map(async (row) => {
          if (activityTypeKey === "mcq") {
            const result = await mcqClient.groupGradebookAttempts(courseId, row.groupId, row.activityId, { participantId: row.participantId });
            const attempt = matchingPluginAttempt(row, result.attempts);
            return { row, state: attempt ? { answers: attempt.answers } : null };
          }
          if (activityTypeKey === "parsons-problem") {
            const result = await parsonsClient.groupGradebookAttempts(courseId, row.groupId, row.activityId, { participantId: row.participantId });
            return { row, state: matchingPluginAttempt(row, result.attempts)?.latestState ?? null };
          }
          return { row, state: null };
        }));
        const responses = loaded.map(({ row, state }) => {
          const currentRubricResults = codingRubricResultsFromFeedback(row.feedback);
          return {
            ...toActivityReviewResponse(row, state),
            testResults: aggregateResults.get(row.participantId),
            ...(activityTypeKey === "coding-exercise" ? {
              rubricResults: currentRubricResults.length
                ? currentRubricResults
                : aggregateRubricResults.get(row.participantId) ?? []
            } : {})
          };
        });
        let mcqContext: Parameters<typeof renderTestReviewAllItem>[0] | undefined;
        if (activityTypeKey === "mcq") {
          const makeItem = (response?: ActivityReviewResponse) => ({
            testItemId: activityId,
            title: activityTitle,
            activityTypeKey,
            activity: activityResult.activity,
            itemAttempt: {
              state: response?.state ?? {},
              normalizedScore: response?.score ?? null,
              normalizedMaxScore: response?.maxScore ?? null
            }
          });
          mcqContext = {
            item: makeItem(responses[0]),
            responses: responses.map((response) => ({ participantId: response.participantId, participantName: response.participantName, groupTitle: response.groupTitle, item: makeItem(response) })),
            t
          } as Parameters<typeof renderTestReviewAllItem>[0];
        }
        saveReview({ loading: false, error: "", submissions: [], activityTypeKey, config: activityResult.activity.config ?? {}, responses, solution, tests, rubricCriteria, mcqContext });
        return;
      }
      const reviewTargets = rows.flatMap((row) => {
        const attempt = latestCompletedTestAttempt(row);
        return attempt ? [{ row, attempt }] : [];
      });
      const submissions = await Promise.all(reviewTargets.map(async ({ row, attempt }) => ({
        participantId: row.participantId,
        participantName: row.participantName,
        groupTitle: row.groupTitle,
        durationSeconds: attempt.durationSeconds,
        isLate: attempt.isLate,
        review: (await api.testAttemptReview(courseId, attempt.id)).review
      })));
      saveReview({ loading: false, error: "", submissions });
    } catch (err) {
      if (scopeRef.current !== scopeKey || reviewAllRequest.current !== request) return;
      const message = err instanceof Error ? err.message : t("courseDetail.answerLoadError");
      notifications.error(message);
      saveReview({ loading: false, error: message, submissions: [] });
    }
  }

  openReviewAllRef.current = () => {
    void openReviewAll();
  };

  useEffect(() => {
    if (reportTab === "overview" && gradebook && reviewAll === null) {
      openReviewAllRef.current();
    }
  }, [gradebook, reportTab, reviewAll]);

  function applyUpdatedGrade(row: CourseGradebookRow, grade: GradebookMutationGrade, attempt?: GradebookMutationAttempt) {
    setGradebook((current) => {
      if (!current) {
        return current;
      }

      return {
        ...current,
        rows: current.rows.map((candidate) => {
          if (candidate.gradebookItemId !== row.gradebookItemId || candidate.participantId !== row.participantId) {
            return candidate;
          }

          const attempts = attempt
            ? candidate.attempts.map((candidateAttempt) =>
                candidateAttempt.id === attempt.id
                  ? {
                      ...candidateAttempt,
                      lifecycle: attempt.lifecycle,
                      submittedAt: attempt.submittedAt,
                      gradedAt: attempt.gradedAt,
                      isLate: attempt.isLate,
                      lateBySeconds: attempt.lateBySeconds,
                      durationSeconds: attempt.durationSeconds
                    }
                  : candidateAttempt
              )
            : candidate.attempts;
          const selectedAttempt = grade.selectedAttemptId
            ? attempts.find((candidateAttempt) => candidateAttempt.id === grade.selectedAttemptId)
            : null;

          return {
            ...candidate,
            score: grade.normalizedScore,
            maxScore: grade.normalizedMaxScore,
            isPass: grade.isPass,
            latePenaltyApplied: grade.latePenaltyApplied,
            latePenaltyPercent: grade.latePenaltyPercent,
            selectedAttemptNumber: selectedAttempt?.attemptNumber ?? null,
            status: grade.latePenaltyApplied || selectedAttempt?.isLate ? "late" : "graded",
            needsGradingCount: attempt?.lifecycle === "graded" ? Math.max(0, candidate.needsGradingCount - 1) : candidate.needsGradingCount,
            attempts
          };
        })
      };
    });
  }

  async function reopenSubmission(row: CourseGradebookRow) {
    const attempt = latestReopenableAttempt(row);
    if (!attempt || !await dialogs.confirm({
      title: t("courseDetail.reopenSubmission"),
      message: t("courseDetail.reopenSubmissionConfirm", { name: row.participantName, number: attempt.attemptNumber }),
      confirmLabel: t("courseDetail.reopenSubmission")
    })) return;
    setSavingGradeKey(`${row.gradebookItemId}:${row.participantId}:reopen`);
    try {
      await api.reopenActivitySubmission(courseId, attempt.id);
      await refresh();
      notifications.success(t("courseDetail.submissionReopened"));
    } catch (error) {
      notifications.error(error instanceof Error ? error.message : t("courseDetail.loadError"));
    } finally { setSavingGradeKey(null); }
  }

  async function regradeRow(row: CourseGradebookRow, confirmed = false) {
    const attempt = selectedSubmittedAttempt(row);
    if (!attempt) {
      notifications.error(t("courseDetail.regradeUnavailable"));
      return;
    }
    if (!confirmed && !await dialogs.confirm({ message: t("courseDetail.regradeConfirm", { name: row.participantName }) })) {
      return;
    }

    setSavingGradeKey(`${row.gradebookItemId}:${row.participantId}:regrade`);
    setProgressOperation({
      title: t("courseDetail.regradeRunning"),
      message: row.participantName
    });
    try {
      const result = await api.regradeActivityAttempt(courseId, attempt.id, { reason: t("courseDetail.regradeReason") }, (progress) => {
        setProgressOperation((current) => current ? { ...current, ...progress,
          message: `${row.participantName} · ${progress.activityTitle ?? t("courseDetail.regradeCalculatingTotal")}` } : current);
      });
      await refresh();
      if (result.result) applyUpdatedGrade(row, result.result.grade, result.result.attempt);
      else if (result.items) notifications.warning(t("courseDetail.testRegradeIncomplete", {
        activities: result.items.filter((item) => item.status !== "graded").map((item) => `${item.title}: ${item.message ?? ""}`).join("; ")
      }));
      else if (result.componentSaved) notifications.success(t("courseDetail.testComponentSaved"));
      else notifications.success(t("courseDetail.regradeAwaitingRubric"));
    } catch (err) {
      notifications.error(err instanceof Error ? err.message : t("courseDetail.regradeError"));
    } finally {
      setSavingGradeKey(null);
      setProgressOperation(null);
    }
  }

  async function generateAiFeedbackForRow(row: CourseGradebookRow, confirmed = false) {
    const attempt = selectedSubmittedAttempt(row);
    if (!attempt) {
      notifications.error(t("courseDetail.aiFeedbackUnavailable"));
      return;
    }
    const confirmKey = getGradebookActivityActions(row.activityTypeKey).aiAssessmentChangesGrade
      ? "courseDetail.aiAssessmentGradingConfirm"
      : "courseDetail.aiAssessmentFeedbackConfirm";
    if (!confirmed && !await dialogs.confirm({ message: t(confirmKey, { name: row.participantName }) })) return;
    setSavingGradeKey(`${row.gradebookItemId}:${row.participantId}:ai-feedback`);
    try { await aiGrading.start({ attemptIds: [attempt.id] }); }
    finally { setSavingGradeKey(null); }
  }

  function gradingOptionsFor(targetRows: CourseGradebookRow[] = rows) {
    const eligible = new Set(targetRows.filter(item => item.assessmentMode === "summative").map(item => selectedSubmittedAttempt(item)?.id));
    return aiGrading.options.flatMap(option => {
      const attemptIds = option.attemptIds.filter(id => eligible.has(id));
      return attemptIds.length ? [{ ...option, attemptIds }] : [];
    });
  }

  const gradingBusy = Boolean(savingGradeKey || aiGrading.busy || aiGrading.run);

  function openAutomaticGrading(row?: CourseGradebookRow, team?: ReportTeam) {
    const options = gradingOptionsFor(row ? [row] : team ? rowsForTeam(team) : rows);
    if (!options.length || gradingBusy) return;
    if (options.length === 1) void runAutomaticGrading(options, row, false, team);
    else setGradingChoice({ scope: scopeKey, row, team, options, selected: options.map(option => option.id) });
  }

  async function runAutomaticGrading(options: AutomaticGradingOption[], row?: CourseGradebookRow, confirmed = false, team?: ReportTeam) {
    const components = options.filter(option => option.kind === "component");
    if (components.length === 1 && components[0].standaloneRegrade) {
      const attemptIds = components[0].attemptIds;
      const teamLabel = team?.label ?? (row?.team && `${row.team.title} · ${row.groupTitle}`);
      const allowed = new Set(attemptIds);
      const units = new Set(groupedRows.filter(item => allowed.has(selectedSubmittedAttempt(item)?.id ?? "")).map(item => item.team?.id ?? item.participantId));
      const message = teamLabel ? t("testGrading.confirmTeam", { team: teamLabel })
        : row ? t("courseDetail.regradeConfirm", { name: row.participantName }) : t("testGrading.confirmBatch", { count: units.size });
      if (!confirmed && !await dialogs.confirm({ message })) return;
      if (scopeRef.current === scopeKey) await aiGrading.start({ attemptIds, testRun: row ? "single" : "batch", teamScope: team?.scope });
      return;
    }
    if (components.length) {
      const selected = row ? selectedSubmittedAttempt(row) : null;
      const attemptIds = selected ? [selected.id] : [...new Set(components.flatMap(option => option.attemptIds))];
      const componentIds = components.map(option => option.id);
      const testRun = components.some(option => option.standaloneRegrade) ? (row ? "single" : "batch") : undefined;
      if (!row && components.some(option => option.batchGuidance)) {
        await openAiGradingBatchDialog({ attemptIds, componentIds, team, testRun, sharedSubmission: components.some(option => option.sharedSubmission) });
        return;
      }
      if (!confirmed && !await dialogs.confirm({ message: row ? t("courseDetail.regradeConfirm", { name: row.participantName })
        : batchConfirmation(attemptIds.length, team) })) return;
      if (scopeRef.current !== scopeKey) return;
      await aiGrading.start({ attemptIds, componentIds, teamScope: team?.scope, testRun });
      return;
    }
    const deterministic = options.find(option => option.kind === "regrade" || option.standaloneRegrade);
    if (deterministic) {
      if (row) await regradeRow(row, confirmed);
      else if (!await regradeAllRows(confirmed, new Set(deterministic.attemptIds), team)) return;
    }
    const ai = options.find(option => option.kind === "ai");
    if (scopeRef.current !== scopeKey || !ai) return;
    if (row) await generateAiFeedbackForRow(row, confirmed);
    else if (activityActions.aiAssessmentChangesGrade) await openAiGradingBatchDialog({ attemptIds: ai.attemptIds, team });
    else await startAiBatch({ attemptIds: ai.attemptIds, team }, confirmed);
  }

  function aiFeedbackBatchTargets(plan: BatchPlan, excludedAttemptIds: readonly string[] = []) {
    const allowed = new Set(plan.attemptIds);
    const exampleTeams = new Set(plan.testRun || plan.sharedSubmission ? groupedRows.flatMap(row =>
      row.team && row.attempts.some(a => excludedAttemptIds.includes(a.id)) ? [row.team.id] : []) : []);
    const eligible = (plan.team ? rowsForTeam(plan.team) : groupedRows).flatMap((row) => {
      if (row.team && exampleTeams.has(row.team.id)) return [];
      if (!getGradebookActivityActions(row.activityTypeKey).canAssessWithAi) return [];
      const attempt = selectedSubmittedAttempt(row);
      return attempt && allowed.has(attempt.id) ? [{ row, attempt }] : [];
    });
    return excludeAiGradingTemplateTargets(eligible, excludedAttemptIds);
  }

  async function openAiGradingBatchDialog(plan: BatchPlan) {
    const eligible = aiFeedbackBatchTargets(plan);
    if (!eligible.length) {
      notifications.error(t("courseDetail.aiFeedbackUnavailable"));
      return;
    }
    guidanceRequest.current?.abort();
    const controller = new AbortController();
    guidanceRequest.current = controller;
    setAiGradingBatchDialog({
      loading: true,
      ready: false,
      submitting: false,
      instructions: activityTypeKey === "test" ? null : "",
      updateInstructions: !plan.team && activityTypeKey !== "test" && canManageCourse,
      templates: [],
      selectedTemplateAttemptIds: [],
      plan,
      error: ""
    });
    try {
      const preparationAttemptIds = [...new Set([
        ...eligible.map(({ attempt }) => attempt.id),
        ...(plan.team ? rowsForTeam(plan.team) : groupedRows).flatMap((row) => row.attempts.flatMap((attempt) =>
          attempt.assessmentMode === "summative" && (attempt.lifecycle === "submitted" || attempt.lifecycle === "graded") ? [attempt.id] : []
        ))
      ])];
      const setup = await api.prepareActivityAiGradingBatch(courseId, activityId, preparationAttemptIds, controller.signal);
      if (controller.signal.aborted || scopeRef.current !== scopeKey) return;
      if (!setup.available) {
        setAiGradingBatchDialog(null);
        if (activityTypeKey === "test") {
          await startAiBatch(plan, false);
        } else {
          notifications.error(t("courseDetail.aiBatchUnavailable"));
        }
        return;
      }
      setAiGradingBatchDialog(current => current?.plan === plan ? {
        ...current,
        loading: false,
        ready: true,
        submitting: false,
        instructions: setup.instructions,
        updateInstructions: !plan.team && setup.instructions !== null && canManageCourse,
        templates: setup.templates,
        selectedTemplateAttemptIds: [],
        error: ""
      } : current);
    } catch (error) {
      if (controller.signal.aborted) return;
      setAiGradingBatchDialog((current) => current?.plan === plan ? {
        ...current,
        loading: false,
        error: error instanceof Error ? error.message : t("courseDetail.aiFeedbackError")
      } : current);
    }
  }

  function closeGuidance() {
    guidanceRequest.current?.abort();
    setAiGradingBatchDialog(null);
  }

  async function startGuidedAiGradingBatch() {
    if (!aiGradingBatchDialog) return;
    const instructions = aiGradingBatchDialog.instructions?.trim();
    if (aiGradingBatchDialog.instructions !== null && !instructions) {
      setAiGradingBatchDialog({ ...aiGradingBatchDialog, error: t("courseDetail.aiBatchInstructionsRequired") });
      return;
    }
    const plan = aiGradingBatchDialog.plan;
    const eligible = aiFeedbackBatchTargets(plan, aiGradingBatchDialog.selectedTemplateAttemptIds);
    if (!eligible.length) {
      setAiGradingBatchDialog({ ...aiGradingBatchDialog, error: t("courseDetail.aiBatchNoTargets") });
      return;
    }
    setAiGradingBatchDialog({ ...aiGradingBatchDialog, submitting: true, error: "" });
    try {
      if (!plan.team && instructions && aiGradingBatchDialog.updateInstructions) {
        await api.updateActivityAiGradingInstructions(courseId, activityId, eligible[0].attempt.id, instructions);
      }
      const templateAttemptIds = aiGradingBatchDialog.selectedTemplateAttemptIds;
      if (scopeRef.current !== scopeKey) return;
      setAiGradingBatchDialog(null);
      await aiGrading.start({ attemptIds: eligible.map(({ attempt }) => attempt.id), componentIds: plan.componentIds, teamScope: plan.team?.scope, testRun: plan.testRun, instructions, templateAttemptIds });
    } catch (error) {
      setAiGradingBatchDialog((current) => current ? {
        ...current,
        submitting: false,
        error: error instanceof Error ? error.message : t("courseDetail.aiFeedbackError")
      } : current);
    }
  }

  async function startAiBatch(plan: BatchPlan, confirmed: boolean) {
    const eligible = aiFeedbackBatchTargets(plan);
    if (!eligible.length) {
      notifications.error(t("courseDetail.aiFeedbackUnavailable"));
      return;
    }
    const confirmKey = activityActions.aiAssessmentChangesGrade
      ? "courseDetail.aiAssessmentGradingAllConfirm"
      : "courseDetail.aiAssessmentFeedbackAllConfirm";
    if (!confirmed && !await dialogs.confirm({ message: plan.team ? batchConfirmation(eligible.length, plan.team) : t(confirmKey, { count: eligible.length }) })) return;
    if (scopeRef.current !== scopeKey) return;
    setSavingGradeKey("__all:ai-feedback");
    try { await aiGrading.start({ attemptIds: eligible.map(({ attempt }) => attempt.id), componentIds: plan.componentIds, teamScope: plan.team?.scope }); }
    finally { setSavingGradeKey(null); }
  }

  async function openFeedbackReview(targetRows: CourseGradebookRow[], selectedIndex = 0) {
    const eligibleRows = targetRows.filter((row) => selectedFeedbackAttempt(row) && getAiFeedbackReviewRenderer(row.activityTypeKey));
    if (!eligibleRows.length) {
      notifications.error(t("courseDetail.feedbackReviewUnavailable"));
      return;
    }
    await loadFeedbackReview(eligibleRows, Math.min(selectedIndex, eligibleRows.length - 1));
  }

  async function loadFeedbackReview(targetRows: CourseGradebookRow[], selectedIndex: number) {
    const row = targetRows[selectedIndex];
    const attempt = selectedFeedbackAttempt(row);
    const preserveTeacherGrade = row.gradeSource === "manual" || row.gradeSource === "override";
    const gradeFollowsCalculated = !preserveTeacherGrade && !row.latePenaltyApplied;
    if (!attempt) {
      notifications.error(t("courseDetail.feedbackReviewUnavailable"));
      return;
    }
    setFeedbackReview({
      rows: targetRows,
      selectedIndex,
      review: null,
      draft: null,
      gradeDraft: row.score === null ? "" : formatGradeNumber(row.score),
      gradeTouched: false,
      gradeFollowsCalculated,
      preserveTeacherGrade,
      initialGrade: row.score,
      loading: true,
      saving: false,
      error: ""
    });
    try {
      const result = await api.activityAttemptAiFeedbackReview(courseId, attempt.id);
      const calculatedGrade = gradeFollowsCalculated
        ? calculatedNormalizedGrade(row, result.review.activityTypeKey, result.review.feedback)
        : null;
      setFeedbackReview({
        rows: targetRows,
        selectedIndex,
        review: result.review,
        draft: result.review.feedback,
        gradeDraft: row.score === null
          ? calculatedGrade === null ? "" : formatGradeNumber(calculatedGrade)
          : formatGradeNumber(row.score),
        gradeTouched: false,
        gradeFollowsCalculated,
        preserveTeacherGrade,
        initialGrade: row.score,
        loading: false,
        saving: false,
        error: ""
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : t("courseDetail.feedbackReviewLoadError");
      setFeedbackReview({
        rows: targetRows,
        selectedIndex,
        review: null,
        draft: null,
        gradeDraft: row.score === null ? "" : formatGradeNumber(row.score),
        gradeTouched: false,
        gradeFollowsCalculated,
        preserveTeacherGrade,
        initialGrade: row.score,
        loading: false,
        saving: false,
        error: message
      });
      notifications.error(message);
    }
  }

  async function saveFeedbackReview() {
    if (!feedbackReview?.review || !feedbackReview.draft) return;
    const row = feedbackReview.rows[feedbackReview.selectedIndex];
    const normalizedGradeDraft = feedbackReview.gradeDraft.trim();
    const parsedGrade = normalizedGradeDraft ? Number(normalizedGradeDraft) : null;
    if (
      feedbackReview.gradeTouched &&
      (parsedGrade === null || !Number.isFinite(parsedGrade) || parsedGrade < 0 || parsedGrade > row.maxScore)
    ) {
      notifications.error(t("courseDetail.overrideGradeInvalidRange", { max: formatGradeNumber(row.maxScore) }));
      return;
    }
    const feedbackChanged = JSON.stringify(feedbackReview.review.feedback) !== JSON.stringify(feedbackReview.draft);
    const gradeChanged = feedbackReview.gradeTouched && parsedGrade !== null;
    const calculatedOnly = getActivityDefinition(feedbackReview.review.activityTypeKey)?.aiFeedback?.calculatedGradeOnly;
    setFeedbackReview((current) => current ? { ...current, saving: true, error: "" } : current);
    try {
      const feedbackResult = feedbackChanged
        ? await api.reviseActivityAttemptAiFeedback(
            courseId,
            feedbackReview.review.attemptId,
            feedbackReview.draft,
            typeof feedbackReview.review.feedback.feedbackHash === "string"
              ? feedbackReview.review.feedback.feedbackHash
              : null,
            feedbackReview.review.gradingReviewRevision
          )
        : null;
      if (feedbackResult) {
        setFeedbackReview((current) => current ? {
          ...current,
          rows: current.rows.map((candidate, index) =>
            index === current.selectedIndex && feedbackResult.grade
              ? { ...candidate, score: feedbackResult.grade.normalizedScore }
              : candidate
          ),
          review: current.review ? { ...current.review, feedback: feedbackResult.feedback, gradingReviews: feedbackResult.gradingReviews,
            gradebookGradingReviews: feedbackResult.gradebookGradingReviews, gradingReviewRevision: feedbackResult.gradingReviewRevision } : current.review,
          draft: feedbackResult.feedback,
          initialGrade: feedbackResult.grade?.normalizedScore ?? current.initialGrade
        } : current);
      }
      const shouldPreserveTeacherGrade = !calculatedOnly && feedbackReview.preserveTeacherGrade && Boolean(feedbackResult?.grade);
      const overrideResult = (gradeChanged || shouldPreserveTeacherGrade) && parsedGrade !== null
        ? await api.overrideGradebookGrade(courseId, row.gradebookItemId, row.participantId, {
            score: parsedGrade,
            maxScore: row.maxScore,
            reason: t("courseDetail.reviewAndGradeReason"),
            expectedGradeUpdatedAt: feedbackResult?.grade?.updatedAt ?? feedbackResult?.gradeUpdatedAt ?? row.gradeUpdatedAt,
            expectedGradingReviewRevision: row.gradingReviewRevision
          })
        : null;
      const finalGrade = overrideResult?.grade.normalizedScore ?? feedbackResult?.grade?.normalizedScore ?? feedbackReview.initialGrade;
      const savedFeedback = feedbackResult?.feedback ?? feedbackReview.draft;
      setFeedbackReview((current) => current ? {
        ...current,
        saving: false,
        rows: current.rows.map((candidate, index) => index === current.selectedIndex && finalGrade !== null ? { ...candidate, score: finalGrade } : candidate),
        review: current.review ? { ...current.review, feedback: savedFeedback } : current.review,
        draft: savedFeedback,
        gradeDraft: finalGrade === null ? "" : formatGradeNumber(finalGrade),
        gradeTouched: false,
        gradeFollowsCalculated: overrideResult ? false : feedbackResult?.grade ? true : current.gradeFollowsCalculated,
        preserveTeacherGrade: overrideResult ? true : feedbackResult?.grade ? false : current.preserveTeacherGrade,
        initialGrade: finalGrade
      } : current);
      await refresh();
      notifications.success(t("courseDetail.reviewAndGradeSaved"));
    } catch (err) {
      const message = err instanceof Error ? err.message : t("courseDetail.feedbackReviewSaveError");
      setFeedbackReview((current) => current ? { ...current, saving: false, error: message } : current);
      notifications.error(message);
    }
  }

  async function runFeedbackReviewTests(signal: AbortSignal, report: ReportTestRun) {
    if (!feedbackReview?.review || feedbackReview.saving || !await confirmLeaveFeedbackReview(feedbackReview)) return;
    signal.throwIfAborted();
    const attemptId = feedbackReview.review.attemptId;
    setFeedbackReview(current => current ? { ...current, saving: true, error: "" } : current);
    try {
      const { review, notice } = await regradeReviewAttempt(courseId, activityId, attemptId, signal, report);
      await refreshTestReview(review);
      if (notice) notifications.warning(notice);
      else notifications.success(t("testGrading.saved"));
    } finally {
      setFeedbackReview(current => current?.review?.attemptId === attemptId ? { ...current, saving: false } : current);
    }
  }

  async function refreshTestReview(review: TeacherAiFeedbackReview) {
    const score = review.gradeScore;
    setFeedbackReview(current => current?.review?.attemptId === review.attemptId ? {
      ...current, review, draft: review.feedback, gradeTouched: false, initialGrade: score ?? current.initialGrade,
      gradeDraft: score == null ? current.gradeDraft : formatGradeNumber(score),
      rows: current.rows.map((row, index) => score != null && index === current.selectedIndex ? { ...row, score } : row)
    } : current);
    await refresh();
  }

  function batchConfirmation(count: number, team?: ReportTeam) {
    return team ? t("courseDetail.teamGradingConfirm", { team: team.label, count }) : t("courseDetail.regradeAllConfirm", { count });
  }

  async function regradeAllRows(confirmed: boolean, attemptIds: ReadonlySet<string>, team?: ReportTeam) {
    const rowsWithAttempts = groupedRows.filter(
      (row) =>
        getGradebookActivityActions(row.activityTypeKey).canRerunAutomaticGrading &&
        attemptIds.has(selectedSubmittedAttempt(row)?.id ?? "")
    );
    if (!rowsWithAttempts.length) {
      notifications.error(t("courseDetail.regradeUnavailable"));
      return;
    }
    if (!confirmed && !await dialogs.confirm({ message: batchConfirmation(rowsWithAttempts.length, team) })) {
      return;
    }
    if (scopeRef.current !== scopeKey || batchRequest.current) return;
    const controller = new AbortController();
    batchRequest.current = controller;
    setSavingGradeKey("__all:regrade");
    setProgressOperation({
      title: t("courseDetail.regradeRunning"),
      completed: 0,
      total: rowsWithAttempts.length, message: team?.label, cancel: () => controller.abort()
    });
    try {
      let graded = 0;
      let pending = 0;
      let failed = 0;
      const issues: string[] = [];
      for (const [index, row] of rowsWithAttempts.entries()) {
        if (controller.signal.aborted) break;
        const attempt = selectedSubmittedAttempt(row);
        if (attempt) {
          setProgressOperation(current => current ? { ...current, message: row.participantName } : current);
          try {
            const response = await api.regradeActivityAttempt(courseId, attempt.id, { reason: t("courseDetail.regradeReason"), teamScope: team?.scope }, (progress) => {
              setProgressOperation((current) => current ? { ...current,
                progress: ((index + progress.completed / progress.total) / rowsWithAttempts.length) * 100,
                message: `${row.participantName} · ${progress.activityTitle ?? t("courseDetail.regradeCalculatingTotal")}`
              } : current);
            }, controller.signal);
            if (response.result) graded += 1;
            else {
              if (response.items?.some((item) => item.status === "failed")) failed += 1;
              else pending += 1;
              if (response.deferred) issues.push(`${row.participantName}: ${response.deferred}`);
              for (const item of response.items ?? []) {
                if (item.status !== "graded") issues.push(`${row.participantName}: ${item.title}`);
              }
            }
          } catch {
            if (controller.signal.aborted) break;
            failed += 1;
          }
        }
        setProgressOperation((current) => current ? { ...current, completed: index + 1,
          progress: (index + 1) / rowsWithAttempts.length * 100 } : current);
      }
      if (scopeRef.current !== scopeKey) return;
      await refresh();
      const summary = t(controller.signal.aborted ? "courseDetail.regradeBatchCancelled" : "courseDetail.regradeBatchSummary", { graded, pending, failed });
      if (pending || failed || controller.signal.aborted) notifications.warning(`${summary}${issues.length ? ` ${issues.join("; ")}` : ""}`);
      else notifications.success(summary);
      return !controller.signal.aborted;
    } catch (err) {
      notifications.error(err instanceof Error ? err.message : t("courseDetail.regradeError"));
    } finally {
      batchRequest.current = null;
      setSavingGradeKey(null);
      setProgressOperation(null);
    }
  }

  const groupedRows = useMemo(() => {
    const order = new Intl.Collator(locale, { numeric: true });
    return [...rows].sort((left, right) => {
      return order.compare(left.groupTitle, right.groupTitle)
        || left.groupId.localeCompare(right.groupId)
        || Number(!left.team) - Number(!right.team)
        || order.compare(left.team?.title ?? "", right.team?.title ?? "")
        || (left.team?.id ?? "").localeCompare(right.team?.id ?? "")
        || order.compare(left.participantName, right.participantName);
    });
  }, [rows, locale]);
  const teamSections = useMemo(() => {
    if (!groupedRows.some(row => row.team !== undefined)) return [];
    const sections = new Map<string, CourseGradebookRow[]>();
    for (const row of groupedRows) {
      const key = `${row.groupId}:${row.team?.id ?? "unassigned"}`;
      const section = sections.get(key);
      if (section) section.push(row);
      else sections.set(key, [row]);
    }
    return [...sections];
  }, [groupedRows]);
  function rowsForTeam(team: ReportTeam) {
    return groupedRows.filter(row => row.groupId === team.scope.groupId && row.team?.id === team.scope.teamId);
  }
  const teamReviewRows = reviewTeam ? rowsForTeam(reviewTeam.team).filter(row =>
    reviewTeam.participants.includes(row.participantId) && hasSubmittedAttempt(row)) : undefined;
  const activeReviewRow = reviewAndGradeRow && (teamReviewRows
    ? teamReviewRows.find(row => row.participantId === reviewAndGradeRow.participantId)
    : groupedRows.find(row => row.gradebookItemId === reviewAndGradeRow.gradebookItemId && row.participantId === reviewAndGradeRow.participantId) ?? reviewAndGradeRow);

  function teamMenu(team: ReportTeam, teamRows: CourseGradebookRow[]): MenuAction[] {
    const actions: MenuAction[] = [];
    const submitted = teamRows.filter(hasSubmittedAttempt);
    const pending = submitted.filter(row => row.gradingReviews?.length);
    function review(selected: CourseGradebookRow[]) {
      if (!selected.length) return;
      setReviewTeam({ team, participants: selected.map(row => row.participantId) });
      setReviewAndGradeRow(selected[0]);
    }
    if (teamRows.some(row => row.assessmentMode === "summative") && (activityActions.canRerunAutomaticGrading || activityActions.canAssessWithAi)) actions.push({
      id: "team-grade", label: t("courseDetail.teamAutomaticGrading"), icon: "refresh",
      disabled: gradingBusy || !gradingOptionsFor(teamRows).length, onSelect: () => openAutomaticGrading(undefined, team)
    });
    if (activityActions.canReviewAndGrade && (supportsAiFeedbackReview(activityTypeKey) || getManualGradingRenderer(activityTypeKey))) {
      actions.push({ id: "team-review", label: t("courseDetail.teamReview"), icon: "review", disabled: !submitted.length, onSelect: () => review(submitted) });
      if (pending.length) actions.push({ id: "team-required-reviews", label: t("courseDetail.teamRequiredReviews", { count: pending.length }),
        icon: "review", onSelect: () => review(pending) });
    }
    if (canExportActivityAnswers(activityTypeKey)) actions.push({ id: "team-export", label: t("courseDetail.teamExport"), icon: "download",
      disabled: !teamRows.some(row => row.attempts.some(attempt => ["submitted", "graded"].includes(attempt.lifecycle))),
      onSelect: () => setAnswerExportTarget({ team }) });
    return actions;
  }
  const sectionOptions = useMemo(() => [...(activityGradebook?.activityGroups ?? [])].sort((a, b) =>
    a.title.localeCompare(b.title, locale, { numeric: true })
  ), [activityGradebook, locale]);

  async function openReviewAndGrade(row: CourseGradebookRow) {
    setReviewTeam(null);
    if (supportsAiFeedbackReview(row.activityTypeKey) || getManualGradingRenderer(row.activityTypeKey)) {
      setReviewAndGradeRow(row);
      return;
    }
    router.push(manualGradingHref(courseId, activityId, groupId, row.participantId));
  }

  async function confirmLeaveFeedbackReview(state: AiFeedbackReviewState) {
    return !hasUnsavedFeedbackReview(state) || dialogs.confirm({
      message: t("courseDetail.feedbackReviewDiscardConfirm"),
      confirmVariant: "danger"
    });
  }

  function renderStudentRow(row: CourseGradebookRow) {
    return (
      <GradebookStudentRow
        key={`${row.gradebookItemId}-${row.participantId}`}
        row={row}
        inProgressAttempt={inProgressAttemptByParticipant.get(`${row.groupId}:${row.participantId}`) ?? null}
        progress={studentProgressByParticipant.get(`${row.groupId}:${row.participantId}`) ?? null}
        progressUnavailable={studentProgressError !== null}
        locale={locale}
        savingGradeKey={savingGradeKey}
        onInspectWork={setInspectionRow}
        onReviewAndGrade={openReviewAndGrade}
        onEditFinalOverride={setOverrideRow}
        onDeleteSubmission={setSubmissionDeletionRow}
        onExportAnswers={(row) => setAnswerExportTarget({ participantId: row.participantId })}
        pluginActions={pluginActions.actions.filter(action => action.scope === "participant" && action.participantIds.includes(row.participantId))}
        pluginActionBusy={pluginActions.busy}
        onPluginAction={(action) => void pluginActions.download(action, row.participantId)}
        onChangeSebPassword={canManageSebPasswords(course, activityId, row.groupId) ? () => setSebStudent(row) : undefined}
        onDownloadGradingReport={getActivityDefinition(row.activityTypeKey)?.grading?.supportsGradingReport ? () => void gradingReport.download({
          courseId, activityId, groupId: row.groupId, participantId: row.participantId
        }) : undefined}
        studentActions={studentActions.actions.filter(action => action.participantId === row.participantId && action.groupId === row.groupId)}
        studentActionBusy={studentActions.busy}
        onStudentAction={action => void studentActions.execute(action)}
        onReopenSubmission={reopenSubmission}
        onAutomaticGrading={gradingOptionsFor([row]).length ? () => openAutomaticGrading(row) : undefined}
        automaticGradingBusy={gradingBusy}
        onReviewEvaluationFlag={setEvaluationFlagRow}
        t={t}
      />
    );
  }

  const reportMenuActions: MenuAction[] = [];
  if (canManageCourse) reportMenuActions.push(
    { id: "edit", icon: "edit", label: t("courseDetail.editActivityTitle"), href: activityEditorHref(courseId, activityId, { origin, report: reportTab, groupId }) },
    { id: "settings", icon: "settings", label: t("courseDetail.contentSettingsAction"), disabled: !reportActivity, onSelect: () => setShowActivitySettings(true) }
  );
  reportMenuActions.push({ id: "export-grades", icon: "download", label: t("courseDetail.exportGrades"), disabled: !course || !gradebook, onSelect: () => setShowGradeExport(true) });
  if (canManageSebPasswords(course, activityId, groupId)) {
    reportMenuActions.push({
      id: "seb-passwords", icon: "download", label: t("sebExit.download"),
      onSelect: () => void sebPasswords.download(activityId, groupId)
    });
  }
  if (canExportActivityAnswers(activityTypeKey)) reportMenuActions.push({ id: "export-answers", icon: "download", label: t("answerExport.title"), disabled: !rows.some(row => row.attempts.some(attempt => attempt.lifecycle === "submitted" || attempt.lifecycle === "graded")), onSelect: () => setAnswerExportTarget({}) });
  for (const action of pluginActions.actions.filter(action => action.scope === "activity")) reportMenuActions.push({ id: `download:${action.id}`, icon: "download", label: action.labels[locale] ?? action.labels.en, disabled: pluginActions.busy || !action.participantIds.length, onSelect: () => { void pluginActions.download(action); } });
  if (gradingOptionsFor().length) reportMenuActions.push({ id: "regrade", icon: "refresh", label: t("courseDetail.regrade"),
    disabled: gradingBusy, onSelect: () => openAutomaticGrading() });
  if (activityActions.canReviewAndGrade) {
    if (isSummativeActivity && (supportsAiFeedbackReview(activityTypeKey) || activityTypeKey === "test")) reportMenuActions.push({ id: "review", icon: "review", label: t("courseDetail.gradeAllManually"), disabled: !hasRowsWithSubmittedAttempts, onSelect: () => {
      setReviewTeam(null);
      if (activityTypeKey === "test") setReviewAndGradeRow(groupedRows.find(row => selectedSubmittedAttempt(row)) ?? null);
      else void openFeedbackReview(groupedRows);
    } });
    else reportMenuActions.push({ id: "review", icon: "review", label: t("courseDetail.gradeAllManually"), disabled: !hasRowsWithSubmittedAttempts, href: manualGradingHref(courseId, activityId, groupId) });
  }
  for (const action of batchActions.actions) reportMenuActions.push({ id: `batch:${action.id}`, icon: action.icon === "cancel" ? "close" : "refresh", label: action.labels[locale] ?? action.labels.en, danger: true, disabled: batchActions.busy || !action.participantIds.length, onSelect: () => { void batchActions.execute(action); } });

  return (
    <TeacherMessageAlertContext.Provider value={hasMessagingPermission ? { ...alerts.sound, unreadCount: unreadMessageCount } : null}>
    <AppShell>
      <main className="page stack">
        <section className="section stack">
          <div className="section-heading content-context activity-report-heading">
            <div className="workspace-context">
              <h1>{activityTitle}</h1>
              <p className="muted">
                {course?.title ?? t("common.loading")}
                {groupTitle ? ` · ${groupTitle}` : ""}
              </p>
            </div>
            <div className="section-actions activity-report-actions">
              {canMessageStudents && <button className={`button secondary activity-report-message-trigger${unreadMessageCount ? " has-unread" : ""}`}
                type="button" aria-label={t("activityMessenger.messageStudents")}
                aria-describedby={unreadMessageCount ? "activity-message-alert-summary" : undefined} onClick={openActivityMessenger}>
                <AppIcon name="messages" />
                {t("activityMessenger.messageStudents")}
                {unreadMessageCount > 0 && <span className="activity-message-count" aria-hidden="true">{unreadMessageCount > 99 ? "99+" : unreadMessageCount}</span>}
              </button>}
              <ActionsMenu label={t("courseDetail.activityReportActions")} actions={reportMenuActions} />
              <Link className="button secondary activity-report-back" href={backHref}>
                <AppIcon name="back" />
                {backLabel}
              </Link>
            </div>
          </div>
          {unreadMessageCount > 0 ? <aside className="activity-message-alert" role="status" aria-live="polite">
            <AppIcon name="messages" size={24} />
            <div><HelpLabel help={alerts.needsInteraction ? <>{t("activityMessenger.soundActivationHelp")}</> : null}><strong id="activity-message-alert-summary">{t("activityMessenger.unreadStudentMessages", { count: unreadMessageCount })}</strong></HelpLabel>

            </div>
            <button className="secondary" type="button" onClick={openActivityMessenger}><AppIcon name="messages" />{t("activityMessenger.openUnreadMessages")}</button>
          </aside> : null}
          <div className="tab-strip activity-report-toolbar">
            <div className="activity-report-tablist" role="tablist" aria-label={t("courseDetail.activityReportsTabsLabel")}>
              <button
                aria-selected={reportTab === "overview"}
                className={`tab-button ${reportTab === "overview" ? "is-active" : ""}`}
                role="tab"
                type="button"
                onClick={() => setReportTab("overview")}
              >
                {t("courseDetail.reviewAll")}
              </button>
              <button
                aria-selected={reportTab === "students"}
                className={`tab-button ${reportTab === "students" ? "is-active" : ""}`}
                role="tab"
                type="button"
                onClick={() => setReportTab("students")}
              >
                {t("courseDetail.studentResultsTitle")}
              </button>
              <button aria-selected={reportTab === "logs"} className={`tab-button ${reportTab === "logs" ? "is-active" : ""}`} role="tab" type="button" onClick={() => setReportTab("logs")}>{t("activityLogs.title")}</button>
            </div>
            {sectionOptions.length > 0 && <label className="activity-report-section-filter">
              <span>{t("studentGroupings.section")}</span>
              <select value={groupId ?? ""} onChange={event => selectSection(event.target.value)}>
                <option value="">{t("courseDetail.reportAllSections")}</option>
                {groupId && !sectionOptions.some(section => section.id === groupId) && <option value={groupId}>{groupTitle ?? groupId}</option>}
                {sectionOptions.map(section => <option key={section.id} value={section.id}>{section.title}</option>)}
              </select>
            </label>}
          </div>
          {reportLoadError && <div className="inline-panel stack" role="alert">
            <p>{reportLoadError}</p>
            <button type="button" className="secondary" onClick={loadReport}><AppIcon name="refresh" />{t("workInspection.retry")}</button>
          </div>}

          {reportTab === "overview" ? (
            <div className="stack" role="tabpanel">
              {gradebook && <ClassGradeOverview rows={rows} />}
              {!reviewAll || (activityTypeKey === "coding-homework-grader" && reviewAll.loading)
                ? !reportLoadError && <p className="muted">{t("courseDetail.loadingStudentAnswers")}</p>
                : activityTypeKey === "coding-homework-grader" ? (
                  reviewAll.error ? <div className="inline-panel stack" role="alert">
                    <p>{reviewAll.error}</p>
                    <button type="button" className="secondary" onClick={() => void openReviewAll()}>{t("workInspection.retry")}</button>
                  </div> : reviewAll.assessment && <ClassAssessmentOverview assessment={reviewAll.assessment} />
                ) : isTest ? (
                <TestReviewAllPanel
                  activityTitle={activityTitle}
                  participantCount={rows.length}
                  submissions={reviewAll.submissions}
                  loading={reviewAll.loading}
                  error={reviewAll.error}
                  embedded
                  renderItem={renderTestReviewAllItem}
                  t={t}
                />
              ) : (
                <ActivityReviewAllPanel
                  activityTypeKey={reviewAll.activityTypeKey ?? rows[0]?.activityTypeKey ?? ""}
                  activityTitle={activityTitle}
                  config={reviewAll.config ?? {}}
                  responses={reviewAll.responses ?? []}
                  solution={reviewAll.solution}
                  tests={reviewAll.tests}
                  rubricCriteria={reviewAll.rubricCriteria}
                  mcqReport={reviewAll.mcqContext ? renderTestReviewAllItem(reviewAll.mcqContext) : null}
                  loading={reviewAll.loading}
                  error={reviewAll.error}
                  embedded
                  t={t}
                />
              )}
            </div>
          ) : reportTab === "logs" ? (
            <div role="tabpanel"><ActivityLogs courseId={courseId} activityId={activityId} groupId={groupId} /></div>
          ) : (
          <div className="stack" role="tabpanel">
          <div className="section-heading">
            <div>
              <p className="eyebrow">{t("courseDetail.detailedResults")}</p>
              <h2>{t("courseDetail.studentResultsTitle")}</h2>
            </div>
          </div>

          {studentProgressError ? <div className="inline-panel stack" role="alert"><strong>{t("courseDetail.progressLoadError")}</strong><p>{studentProgressError}</p><button className="secondary" type="button" onClick={() => void refresh().catch(error => notifications.error(error instanceof Error ? error.message : t("courseDetail.loadError")))}><AppIcon name="refresh" />{t("workInspection.retry")}</button></div> : null}
          {!gradebook ? !reportLoadError && <p className="muted" role="status">{t("common.loading")}</p> : groupedRows.length ? (
            <div className="table-list table-list-gradebook-detail">
              <div className="table-row table-row-gradebook-detail table-head" aria-hidden="true">
                <span>{t("courseDetail.studentHeader")}</span>
                <span>{t("courseDetail.groupHeader")}</span>
                <span>{t("courseDetail.progressHeader")}</span>
                <span>{t("courseDetail.gradeHeader")}</span>
                <span>{t("courseDetail.submissionsHeader")}</span>
                <span>{t("courseDetail.actionsHeader")}</span>
              </div>
              {teamSections.length ? teamSections.map(([key, teamRows]) => {
                const first = teamRows[0], headingId = `gradebook-team-${key}`;
                const team = first.team && { scope: { groupId: first.groupId, teamId: first.team.id }, label: `${first.team.title} · ${first.groupTitle}` };
                const actions = team ? teamMenu(team, teamRows) : [];
                return <div key={key} className="gradebook-team-section" role="group" aria-labelledby={headingId}>
                  <header className={team ? "gradebook-team-header is-team" : "gradebook-team-header"}>
                    <div className="gradebook-team-identity">
                      <h3 id={headingId}>{team && <AppIcon name="participants" size={20} />}<span>{first.team?.title ?? t("courseDetail.reportNoTeam")}</span></h3>
                      <span className="gradebook-team-section-name">{first.groupTitle}</span>
                    </div>
                    {team && actions.length > 0 && <ActionsMenu label={t("courseDetail.teamActions", { team: team.label })} actions={actions} />}
                  </header>
                  {teamRows.map(renderStudentRow)}
                </div>;
              }) : groupedRows.map(renderStudentRow)}
            </div>
          ) : (
            <p className="muted">{t("courseDetail.noGradebookRows")}</p>
          )}
          </div>
          )}
        </section>

        {gradingChoice?.scope === scopeKey && <div className="dialog-backdrop" role="presentation">
          <section className="dialog-panel stack" role="dialog" aria-modal="true" aria-labelledby="automatic-grading-choice-title"
            onKeyDown={event => { if (event.key === "Escape") setGradingChoice(null); }}>
            <DialogHeader closeLabel={t("common.close")} onClose={() => setGradingChoice(null)}>
              <div><h2 id="automatic-grading-choice-title">{t("courseDetail.regrade")}</h2>
                <p className="muted">{gradingChoice.team ? t("courseDetail.teamGradingSelection", { team: gradingChoice.team.label,
                  count: new Set(gradingChoice.options.filter(option => gradingChoice.selected.includes(option.id)).flatMap(option => option.attemptIds)).size })
                  : gradingChoice.row?.participantName ?? groupTitle ?? t("courseDetail.allGroups")}</p></div>
            </DialogHeader>
            <fieldset className="field">
              <legend>{t("courseDetail.regradeChoices")}</legend>
              {gradingChoice.options.map(option => <label key={option.id} className="checkbox-row">
                <input type="checkbox" checked={gradingChoice.selected.includes(option.id)} onChange={event => {
                  const checked = event.currentTarget.checked;
                  setGradingChoice(current => current && { ...current, selected: checked ? [...current.selected, option.id] : current.selected.filter(id => id !== option.id) });
                }} />
                {option.labels?.[locale] ?? option.labels?.en ?? t(option.kind === "ai" ? "courseDetail.regradeAi" : "courseDetail.regradeDeterministic")}
              </label>)}
            </fieldset>
            <div className="row wrap">
              <button ref={gradingChoiceCancel} type="button" className="secondary" onClick={() => setGradingChoice(null)}>{t("common.cancel")}</button>
              <button type="button" disabled={!gradingChoice.selected.length || gradingBusy} onClick={() => {
                const { options, selected, row, team } = gradingChoice;
                setGradingChoice(null);
                void runAutomaticGrading(options.filter(option => selected.includes(option.id)), row, true, team);
              }}><AppIcon name="refresh" />{t("courseDetail.regrade")}</button>
            </div>
          </section>
        </div>}
        <AiGradingRunDialog grading={aiGrading} />
        <ProgressDialog
          open={Boolean(progressOperation)}
          eyebrow={t("courseDetail.gradebookEyebrow")}
          title={progressOperation?.title ?? t("common.loading")}
          message={progressOperation?.message}
          progress={progressOperation?.progress ?? (progressOperation?.total
            ? ((progressOperation.completed ?? 0) / progressOperation.total) * 100
            : null)}
          progressLabel={t("common.operationProgress")}
          onCancel={progressOperation?.cancel} cancelLabel={t("common.cancel")}
          progressSummary={progressOperation?.total
            ? t("courseDetail.batchActionProgress", {
                completed: progressOperation.completed ?? 0,
                total: progressOperation.total
              })
            : undefined}
        />

        {showActivitySettings && canManageCourse && reportActivity ? (
          <ActivitySettingsModal
            initialGroupId={groupId}
            activity={reportActivity}
            courseId={courseId}
            onClose={() => setShowActivitySettings(false)}
            onSaved={refreshAfterSettings}
          />
        ) : null}

        {showGradeExport && course && gradebook ? (
          <GradebookExportDialog
            target={{
              courseId,
              courseTitle: course.title,
              activityId,
              activityTitle,
              groupId,
              groupName: groupTitle ?? t("courseDetail.allGroups")
            }}
            onClose={() => setShowGradeExport(false)}
          />
        ) : null}

        {aiGradingBatchDialog ? (
          <div className="dialog-backdrop" role="presentation">
            <section aria-labelledby="ai-grading-batch-title" aria-modal="true" className="dialog-panel stack" role="dialog">
              <DialogHeader className="section-heading" closeLabel={t("common.close")} onClose={closeGuidance} closeDisabled={aiGradingBatchDialog.submitting}>
                <div>
                  <p className="eyebrow">{t("courseDetail.gradebookEyebrow")}</p>
                  <HelpLabel help={aiGradingBatchDialog.instructions === null ? <>{t("courseDetail.aiBatchTestInstructionsHelp")}</> : null}><h2 id="ai-grading-batch-title">{t("courseDetail.aiBatchTitle")}</h2></HelpLabel>
                  <p className="muted">{t(aiGradingBatchDialog.plan.componentIds ? "courseDetail.componentBatchImpact" : "courseDetail.aiBatchImpact")}</p>
                  {aiGradingBatchDialog.plan.team && <p>{t("courseDetail.teamGradingSelection", { team: aiGradingBatchDialog.plan.team.label,
                    count: aiFeedbackBatchTargets(aiGradingBatchDialog.plan, aiGradingBatchDialog.selectedTemplateAttemptIds).length })}</p>}
                </div>
              </DialogHeader>
              {aiGradingBatchDialog.loading ? <p className="muted">{t("common.loading")}</p> : !aiGradingBatchDialog.ready ? (
                <p className="error-text" role="alert">{aiGradingBatchDialog.error}</p>
              ) : (
                <form className="form" onSubmit={(event) => {
                  event.preventDefault();
                  void startGuidedAiGradingBatch();
                }}>

                  {aiGradingBatchDialog.templates.length ? (
                    <fieldset className="field" aria-label={t("courseDetail.aiBatchTemplatesLabel")}>
                      <legend>{t("courseDetail.aiBatchTemplatesLabel")}<HelpTooltip content={<>{t(aiGradingBatchDialog.instructions === null ? "courseDetail.aiBatchTestTemplatesHelp" : "courseDetail.aiBatchTemplatesHelp")}</>} label={t("courseDetail.aiBatchTemplatesLabel")} /></legend>

                      {aiGradingBatchDialog.templates.map((template) => {
                        const selected = aiGradingBatchDialog.selectedTemplateAttemptIds.includes(template.attemptId);
                        const selectionFull = aiGradingBatchDialog.selectedTemplateAttemptIds.length >= 3;
                        return (
                          <label className="checkbox-row" key={template.attemptId}>
                            <input
                              checked={selected}
                              disabled={aiGradingBatchDialog.submitting || (!selected && selectionFull)}
                              type="checkbox"
                              onChange={(event) => setAiGradingBatchDialog((current) => current ? {
                                ...current,
                                selectedTemplateAttemptIds: event.target.checked
                                  ? [...current.selectedTemplateAttemptIds, template.attemptId]
                                  : current.selectedTemplateAttemptIds.filter((id) => id !== template.attemptId)
                              } : current)}
                            />
                            <span>{t("courseDetail.aiBatchTemplateAttempt", { name: template.participantName, number: template.attemptNumber })}
                              {template.questionCount !== undefined ? <small className="muted" style={{ display: "block" }}>{t("courseDetail.aiBatchTestTemplateQuestions", { count: template.questionCount })}</small> : null}
                            </span>
                          </label>
                        );
                      })}
                      <span className="muted">{t("courseDetail.aiBatchTemplatesSelected", { count: aiGradingBatchDialog.selectedTemplateAttemptIds.length })}</span>
                    </fieldset>
                  ) : <p className="muted">{t("courseDetail.aiBatchNoTemplates")}</p>}
                  {aiGradingBatchDialog.instructions !== null ? <><div className="field">
                    <label htmlFor="ai-grading-batch-instructions">{t("courseDetail.aiBatchInstructionsLabel")}</label>
                    <textarea
                      id="ai-grading-batch-instructions"
                      maxLength={8000}
                      required
                      rows={7}
                      value={aiGradingBatchDialog.instructions}
                      disabled={aiGradingBatchDialog.submitting}
                      onChange={(event) => setAiGradingBatchDialog((current) => current ? { ...current, instructions: event.target.value, error: "" } : current)}
                    />
                  </div>
                  {canManageCourse && !aiGradingBatchDialog.plan.team ? <label className="checkbox-row">
                    <input
                      checked={aiGradingBatchDialog.updateInstructions}
                      disabled={aiGradingBatchDialog.submitting}
                      type="checkbox"
                      onChange={(event) => setAiGradingBatchDialog((current) => current ? { ...current, updateInstructions: event.target.checked } : current)}
                    />
                    <span>{t("courseDetail.aiBatchUpdateInstructions")}</span>
                  </label> : null}</> : null}
                  {aiGradingBatchDialog.error ? <p className="error-text" role="alert">{aiGradingBatchDialog.error}</p> : null}
                  <div className="dialog-actions">
                    <button className="button secondary" disabled={aiGradingBatchDialog.submitting} type="button" onClick={closeGuidance}>
                      <AppIcon name="close" />
                      {t("common.cancel")}
                    </button>
                    <button className="button primary" disabled={aiGradingBatchDialog.submitting} type="submit">
                      <AppIcon name="generate" />
                      {aiGradingBatchDialog.submitting ? t("common.saving") : t("courseDetail.aiBatchStart")}
                    </button>
                  </div>
                </form>
              )}
            </section>
          </div>
        ) : null}

        {pluginActions.progress}
        {gradingReport.progress}
        {sebPasswords.progress}
        {sebStudent && sebStudent.activityId === activityId && canManageSebPasswords(course, activityId, sebStudent.groupId) ? (
          <SebPasswordDialog courseId={courseId} activityId={activityId} student={sebStudent} onClose={() => setSebStudent(null)} />
        ) : null}
        {studentActions.progress}
        {batchActions.progress}
        {answerExportTarget ? <AnswerExportDialog courseId={courseId} activityId={activityId}
          activityTitle={answerExportTarget.team ? `${activityTitle} · ${answerExportTarget.team.label}` : activityTitle}
          groupId={answerExportTarget.team?.scope.groupId ?? groupId} teamId={answerExportTarget.team?.scope.teamId}
          participantId={answerExportTarget.participantId} onClose={() => setAnswerExportTarget(null)} /> : null}
        {submissionDeletionRow ? (
          <DeleteSubmissionDialog
            courseId={courseId}
            row={submissionDeletionRow}
            onClose={() => setSubmissionDeletionRow(null)}
            onDeleted={refresh}
          />
        ) : null}
        {overrideRow && <FinalOverrideDialog courseId={courseId} row={overrideRow} onClose={() => setOverrideRow(null)} onSaved={refresh} />}
        {evaluationFlagRow ? <EvaluationFlagReviewDialog key={evaluationFlagRow.evaluationFlagReview?.attemptId} courseId={courseId} row={evaluationFlagRow} onClose={() => setEvaluationFlagRow(null)} onSaved={refresh} /> : null}
        {inspectionRow ? <WorkInspectionDialog key={`${inspectionRow.activityId}:${inspectionRow.participantId}`} courseId={courseId} row={inspectionRow} onClose={() => setInspectionRow(null)} /> : null}
        {activeReviewRow ? (
          <ReviewAndGradeDialog
            key={`${activeReviewRow.gradebookItemId}:${activeReviewRow.participantId}`}
            courseId={courseId}
            row={activeReviewRow}
            classRows={teamReviewRows ?? (activityTypeKey === "test" ? groupedRows.filter(row => selectedSubmittedAttempt(row)) : undefined)}
            onSelectRow={setReviewAndGradeRow}
            onClose={() => { setReviewAndGradeRow(null); setReviewTeam(null); }}
            onSaved={refresh}
          />
        ) : null}
        {feedbackReview ? (
          <div
            className="dialog-backdrop"
            role="presentation"
            onMouseDown={(event) => {
              if (!feedbackReview.saving && event.target === event.currentTarget) void confirmLeaveFeedbackReview(feedbackReview).then((confirmed) => {
                if (confirmed) setFeedbackReview(null);
              });
            }}
          >
            <AiFeedbackReviewPanel
              courseId={courseId}
              state={feedbackReview}
              onClose={() => {
                if (feedbackReview.saving) return;
                void confirmLeaveFeedbackReview(feedbackReview).then((confirmed) => {
                  if (confirmed) setFeedbackReview(null);
                });
              }}
              onFeedbackChange={(draft) => setFeedbackReview((current) => {
                if (!current) return current;
                const row = current.rows[current.selectedIndex];
                const calculatedGrade = current.review && current.gradeFollowsCalculated && !current.gradeTouched
                  ? calculatedNormalizedGrade(row, current.review.activityTypeKey, draft)
                  : null;
                return {
                  ...current,
                  draft,
                  ...(calculatedGrade === null ? {} : { gradeDraft: formatGradeNumber(calculatedGrade) })
                };
              })}
              onGradeChange={(gradeDraft) => setFeedbackReview((current) => current ? {
                ...current,
                gradeDraft,
                gradeTouched: true,
                gradeFollowsCalculated: false,
                preserveTeacherGrade: true
              } : current)}
              onSelectIndex={(selectedIndex) => {
                void confirmLeaveFeedbackReview(feedbackReview).then((confirmed) => {
                  if (confirmed) void loadFeedbackReview(feedbackReview.rows, selectedIndex);
                });
              }}
              onSave={saveFeedbackReview}
              onRunTests={runFeedbackReviewTests}
              onTestOutcomesSaved={refreshTestReview}
              onTestDraftDirtyChange={dirty => setFeedbackReview(current => current?.review?.attemptId === feedbackReview.review?.attemptId && current
                ? { ...current, testDraftDirty: dirty } : current)}
              onOverrideSaved={async () => { setFeedbackReview(null); await refresh(); }}
              t={t}
            />
          </div>
        ) : null}
        {showActivityMessenger ? (
          <ActivityBroadcastDialog
            updateKey={messagingVersion}
            initialParticipantId={messagingParticipantId}
            activityId={activityId}
            courseId={courseId}
            groupId={groupId}
            onClose={() => setShowActivityMessenger(false)}
          />
        ) : null}
      </main>
    </AppShell>
    </TeacherMessageAlertContext.Provider>
  );
}

type AiFeedbackReviewState = {
  rows: CourseGradebookRow[];
  selectedIndex: number;
  review: TeacherAiFeedbackReview | null;
  draft: Record<string, unknown> | null;
  gradeDraft: string;
  gradeTouched: boolean;
  testDraftDirty?: boolean;
  gradeFollowsCalculated: boolean;
  preserveTeacherGrade: boolean;
  initialGrade: number | null;
  loading: boolean;
  saving: boolean;
  error: string;
};

function AiFeedbackReviewPanel({ courseId, state, onClose, onFeedbackChange, onGradeChange, onSelectIndex, onSave, onRunTests, onTestDraftDirtyChange, onTestOutcomesSaved, onOverrideSaved, t }: {
  onOverrideSaved: () => Promise<void>;
  courseId: string;
  state: AiFeedbackReviewState;
  onClose: () => void;
  onFeedbackChange: (feedback: Record<string, unknown>) => void;
  onGradeChange: (grade: string) => void;
  onSelectIndex: (index: number) => void;
  onSave: () => Promise<void>;
  onRunTests: (signal: AbortSignal, report: ReportTestRun) => Promise<void>;
  onTestDraftDirtyChange: (dirty: boolean) => void;
  onTestOutcomesSaved: (review: TeacherAiFeedbackReview) => Promise<void>;
  t: (key: string, params?: Record<string, string | number>) => string;
}) {
  const [showMessages, setShowMessages] = useState(false);
  useBodyScrollLock(true);
  const row = state.rows[state.selectedIndex];
  const renderer = state.review ? getAiFeedbackReviewRenderer(state.review.activityTypeKey) : null;
  const calculatedOnly = state.review && getActivityDefinition(state.review.activityTypeKey)?.aiFeedback?.calculatedGradeOnly;
  const teacherRevision = state.review && typeof state.review.feedback.teacherRevision === "number" ? state.review.feedback.teacherRevision : 0;
  return (
    <>
    <section className="dialog-panel answer-overlay test-review-overlay stack" role="dialog" aria-modal="true">
      <DialogHeader closeLabel={t("common.close")} onClose={onClose}
        actions={<button className="secondary" type="button" onClick={() => setShowMessages(true)}><AppIcon name="messages" />{t("activityMessenger.title")}</button>}>
        <div>
          <p className="eyebrow">{row?.groupTitle}</p>
          <h2>{t("courseDetail.reviewAndGrade")}</h2>
          <p className="muted">
            {row?.participantName} · {state.selectedIndex + 1} / {state.rows.length}
          </p>
        </div>
      </DialogHeader>
      {state.rows.length > 1 ? (
        <div className="row wrap">
          <button className="button secondary" disabled={state.loading || state.saving || state.selectedIndex === 0} type="button" onClick={() => onSelectIndex(state.selectedIndex - 1)}>
            <AppIcon name="back" />
            {t("courseDetail.feedbackReviewPrevious")}
          </button>
          <button className="button secondary" disabled={state.loading || state.saving || state.selectedIndex >= state.rows.length - 1} type="button" onClick={() => onSelectIndex(state.selectedIndex + 1)}>
            <AppIcon name="next" />
            {t("courseDetail.feedbackReviewNext")}
          </button>
        </div>
      ) : null}
      {state.loading ? <p className="muted">{t("courseDetail.loadingStudentAnswers")}</p> : null}
      {state.error ? <p className="error-text">{state.error}</p> : null}
      {state.review?.gradesReleased ? <p className="inline-panel muted">{t("courseDetail.feedbackReviewReleasedNote")}</p> : null}
      {teacherRevision > 0 ? <p className="muted">{t("courseDetail.feedbackReviewRevision", { number: teacherRevision })}</p> : null}
      {!state.loading && state.review && state.draft && renderer
        ? renderer({ feedback: state.draft, submission: state.review.submission, onFeedbackChange, onRunTests, onTestDraftDirtyChange, onTestOutcomesSaved,
          testOutcomeSaveBlocked: state.saving || state.gradeTouched || JSON.stringify(state.review.feedback) !== JSON.stringify(state.draft), maxScore: row?.maxScore,
          recordedGrade: state.initialGrade, finalOverrideAction: row?.canEditFinalOverride && state.review.hasFinalOverride
            ? <FinalOverrideButton courseId={courseId} row={row} disabled={state.saving || hasUnsavedFeedbackReview(state)} onSaved={onOverrideSaved} /> : undefined, t })
        : null}
      {!state.loading && state.review && !renderer ? <p className="error-text">{t("courseDetail.feedbackReviewUnavailable")}</p> : null}
      {!state.loading && state.review && state.draft && renderer ? (
        <div className="stack">
          {!calculatedOnly && <ReviewGradeField id={`review-grade-${row.gradebookItemId}-${row.participantId}`} maxScore={row.maxScore}
            value={state.gradeDraft} disabled={state.saving} onChange={onGradeChange} t={t} />}
          <div className="row wrap dialog-actions review-grade-actions">
            <button className="button primary" disabled={state.saving} type="button" onClick={() => void onSave()}>
              <AppIcon name="save" />
              {state.saving ? t("common.saving") : t("courseDetail.saveReview")}
            </button>
          </div>
        </div>
      ) : null}
    </section>
    {showMessages && row ? <ActivityChatDialog onClose={() => setShowMessages(false)}>
      <div className="activity-chat-panel"><StaffActivityChat key={`${row.participantId}:${state.review?.attemptId}`} courseId={courseId} activityId={row.activityId} participantId={row.participantId} attemptId={state.review?.attemptId} readOnly /></div>
    </ActivityChatDialog> : null}
    </>
  );
}

function hasUnsavedFeedbackReview(state: AiFeedbackReviewState) {
  return Boolean(
    state.review &&
    state.draft &&
    (JSON.stringify(state.review.feedback) !== JSON.stringify(state.draft) || state.gradeTouched || state.testDraftDirty)
  );
}

function GradebookStudentRow({
  row,
  inProgressAttempt,
  progress,
  progressUnavailable,
  locale,
  savingGradeKey,
  onInspectWork,
  onReviewAndGrade,
  onEditFinalOverride,
  onDeleteSubmission,
  onExportAnswers,
  pluginActions,
  pluginActionBusy,
  onPluginAction,
  onDownloadGradingReport,
  onChangeSebPassword,
  studentActions,
  studentActionBusy,
  onStudentAction,
  onReopenSubmission,
  onAutomaticGrading,
  automaticGradingBusy,
  onReviewEvaluationFlag,
  t
}: {
  row: CourseGradebookRow;
  inProgressAttempt: CourseActivityInProgressAttempt | null;
  progress: ActivityStudentProgress | null;
  progressUnavailable: boolean;
  locale: Locale;
  savingGradeKey: string | null;
  onInspectWork: (row: CourseGradebookRow) => void;
  onReviewAndGrade: (row: CourseGradebookRow) => Promise<void>;
  onEditFinalOverride: (row: CourseGradebookRow) => void;
  onDeleteSubmission: (row: CourseGradebookRow) => void;
  onExportAnswers: (row: CourseGradebookRow) => void;
  pluginActions: GradebookPluginAction[];
  pluginActionBusy: boolean;
  onPluginAction: (action: GradebookPluginAction) => void;
  onDownloadGradingReport?: () => void;
  onChangeSebPassword?: () => void;
  studentActions: ActivityStudentAction[];
  studentActionBusy: boolean;
  onStudentAction: (action: ActivityStudentAction) => void;
  onReopenSubmission: (row: CourseGradebookRow) => Promise<void>;
  onAutomaticGrading?: () => void;
  automaticGradingBusy: boolean;
  onReviewEvaluationFlag: (row: CourseGradebookRow) => void;
  t: (key: string, params?: Record<string, string | number>) => string;
}) {
  const rowHasSubmittedAttempt = hasSubmittedAttempt(row);
  const activityActions = getGradebookActivityActions(row.activityTypeKey);
  const [actionMenuAnchor, setActionMenuAnchor] = useState<HTMLButtonElement | null>(null);
  const actionMenuOpen = actionMenuAnchor !== null;
  const canReopen = row.supportsSubmissionContinuation === true && Boolean(latestReopenableAttempt(row)) && !inProgressAttempt && progress?.state !== "in_progress" && progress?.state !== "stage_submitted";
  const canInspectWork = Boolean(getActivityDefinition(row.activityTypeKey)?.supportsWorkInspection) && (progress?.state === "in_progress" || progress?.state === "stage_submitted");
  const canDeleteSubmission = deletableSubmissions(row).length > 0;
  const canExport = canExportActivityAnswers(row.activityTypeKey) && row.attempts.some((attempt) => attempt.lifecycle === "submitted" || attempt.lifecycle === "graded");
  const hasActions = Boolean(row.canEditFinalOverride || row.evaluationFlagReview || onDownloadGradingReport || onAutomaticGrading || onChangeSebPassword) || canInspectWork || studentActions.length > 0 || pluginActions.length > 0 || canExport || canDeleteSubmission || canReopen || activityActions.canReviewAndGrade;

  function closeActionMenu() {
    setActionMenuAnchor(null);
  }

  return (
    <div className="table-row table-row-gradebook-detail">
      <div className="table-main table-main-stack">
        <strong>{row.participantName}</strong>
        <span className="table-meta-note muted">{row.participantEmail}</span>
      </div>
      <span className="table-meta muted">{row.groupTitle}</span>
      <div className="gradebook-progress-column" data-label={t("courseDetail.progressHeader")}>{!progress && progressUnavailable ? <span className="muted">{t("courseDetail.progressUnavailable")}</span> : <ActivityProgressBadge progress={progress} locale={locale} t={t} />}</div>
      <div className="gradebook-grade-cell">
        <span className="gradebook-score-with-flags"><strong>{rowHasSubmittedAttempt || row.score !== null ? formatGradebookScore(row.score, row.maxScore) : t("courseDetail.didNotSubmit")}</strong><EvaluationFlags flags={row.evaluationFlags} review={row.evaluationFlagReview} locale={locale} /></span>
        {row.gradingReviews?.length ? <span className="grade-completion-badge grade-completion-badge-partial">{t("courseDetail.gradingReviewRequired")}</span> : row.gradeCompletion?.status === "partial" ? (
          <span
            className="grade-completion-badge grade-completion-badge-partial"
            title={t("courseDetail.partialGradeDescription", {
              completed: row.gradeCompletion.completedComponentCount,
              required: row.gradeCompletion.requiredComponentCount
            })}
          >
            <span aria-hidden="true">◐</span>
            {t("courseDetail.partialGrade")}
          </span>
        ) : null}
      </div>
      <span className="table-meta muted">{row.submittedAttemptCount}</span>
      <div className="table-actions">
        {hasActions ? (
          <>
            <button
              aria-expanded={actionMenuOpen}
              aria-haspopup="menu"
              aria-label={t("courseDetail.contentActions", { title: row.participantName })}
              className="button secondary icon-button"
              title={t("courseDetail.contentActionsTitle")}
              type="button"
              onClick={(event) => setActionMenuAnchor(actionMenuOpen ? null : event.currentTarget)}
            >
              <AppIcon name="more" />
            </button>
            <ContextMenu
              anchor={actionMenuAnchor}
              className="content-context-menu"
              open={actionMenuOpen}
              onClose={closeActionMenu}
            >
              {onChangeSebPassword ? (
                <button className="content-context-menu-item" type="button" role="menuitem"
                  onClick={() => { closeActionMenu(); onChangeSebPassword(); }}>
                  <AppIcon name="key" /> <span>{t("sebExit.change")}</span>
                </button>
              ) : null}
              {canReopen ? (
                <button className="content-context-menu-item" role="menuitem" type="button"
                  disabled={savingGradeKey !== null}
                  onClick={() => { closeActionMenu(); void onReopenSubmission(row); }}>
                  <AppIcon name="sync" />
                  <span>{t("courseDetail.reopenSubmission")}</span>
                </button>
              ) : null}
              {row.evaluationFlagReview ? <button className="content-context-menu-item" role="menuitem" type="button" onClick={() => { closeActionMenu(); onReviewEvaluationFlag(row); }}>
                <AppIcon name="review" /><span>{evaluationFlagCopy(locale).title}</span>
              </button> : null}
              {onAutomaticGrading ? (
                <button
                  className="content-context-menu-item"
                  disabled={automaticGradingBusy}
                  role="menuitem"
                  type="button"
                  onClick={() => {
                    closeActionMenu();
                    onAutomaticGrading();
                  }}
                >
                  <AppIcon name="sync" />
                  <span>{t("courseDetail.regrade")}</span>
                </button>
              ) : null}
              {canInspectWork ? <button className="content-context-menu-item" role="menuitem" type="button" onClick={() => { closeActionMenu(); onInspectWork(row); }}><AppIcon name="review" /><span>{t("workInspection.title")}</span></button> : null}
              {activityActions.canReviewAndGrade && (rowHasSubmittedAttempt || !canInspectWork) ? (
                <button
                  className="content-context-menu-item"
                  disabled={(row.assessmentMode === "summative" && !rowHasSubmittedAttempt) || savingGradeKey === `${row.gradebookItemId}:${row.participantId}:override`}
                  role="menuitem"
                  type="button"
                  onClick={() => {
                    closeActionMenu();
                    void onReviewAndGrade(row);
                  }}
                >
                  <AppIcon name="edit" />
                  <span>{t(row.assessmentMode === "formative" ? "courseDetail.inspectAttempts" : "courseDetail.reviewAndGrade")}</span>
                </button>
              ) : null}
              {row.canEditFinalOverride && <button className="content-context-menu-item" type="button" role="menuitem" onClick={() => { closeActionMenu(); onEditFinalOverride(row); }}>
                <AppIcon name="edit" /><span>{t("finalOverride.edit")}</span></button>}
              {studentActions.map(action => <button className="content-context-menu-item" role="menuitem" type="button" key={action.id} disabled={studentActionBusy} onClick={() => { closeActionMenu(); onStudentAction(action); }}><AppIcon name={action.icon === "cancel" ? "close" : "refresh"} /><span>{action.labels[locale] ?? action.labels.en}</span></button>)}
              {pluginActions.map(action => <button className="content-context-menu-item" role="menuitem" type="button" key={action.id} disabled={pluginActionBusy} onClick={() => { closeActionMenu(); onPluginAction(action); }}><AppIcon name="download" /><span>{action.labels[locale] ?? action.labels.en}</span></button>)}
              {onDownloadGradingReport && <button className="content-context-menu-item" role="menuitem" type="button" onClick={() => { closeActionMenu(); onDownloadGradingReport(); }}><AppIcon name="download" /><span>{t("gradingReport.download")}</span></button>}
              {canExport ? <button className="content-context-menu-item" role="menuitem" type="button" onClick={() => { closeActionMenu(); onExportAnswers(row); }}><AppIcon name="download" /><span>{t("answerExport.single")}</span></button> : null}
              {canDeleteSubmission ? (
                <button className="content-context-menu-item is-danger" role="menuitem" type="button"
                  disabled={savingGradeKey !== null}
                  onClick={() => { closeActionMenu(); onDeleteSubmission(row); }}>
                  <AppIcon name="remove" />
                  <span>{t("courseDetail.deleteSubmission")}</span>
                </button>
              ) : null}
            </ContextMenu>
          </>
        ) : null}
      </div>
    </div>
  );
}

function normalizeCodingTestResults(value: unknown): Array<{ testId: string; name: string; passed: boolean }> {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) return [];
    const result = entry as Record<string, unknown>;
    return typeof result.id === "string" && typeof result.name === "string" && typeof result.passed === "boolean"
      ? [{ testId: result.id, name: result.name, passed: result.passed }]
      : [];
  });
}

function hasSubmittedAttempt(row: CourseGradebookRow) {
  return Boolean(selectedSubmittedAttempt(row));
}

function matchingPluginAttempt<T extends { id: string }>(row: CourseGradebookRow, attempts: T[]): T | null {
  const currentModeRefs = new Set(
    row.attempts
      .filter((attempt) => attempt.assessmentMode === row.assessmentMode && attempt.pluginAttemptRef)
      .map((attempt) => attempt.pluginAttemptRef as string)
  );
  const matched = attempts.find((attempt) => currentModeRefs.has(attempt.id));
  if (matched) return matched;
  if (row.assessmentMode === "summative") return null;

  const allCoreRefs = new Set(row.attempts.flatMap((attempt) => attempt.pluginAttemptRef ? [attempt.pluginAttemptRef] : []));
  return attempts.find((attempt) => !allCoreRefs.has(attempt.id)) ?? attempts[0] ?? null;
}

function supportsAiFeedbackReview(activityTypeKey: string) {
  return Boolean(getAiFeedbackReviewRenderer(activityTypeKey));
}

function manualGradingHref(courseId: string, activityId: string, groupId?: string, participantId?: string) {
  const search = new URLSearchParams();
  if (groupId) search.set("groupId", groupId);
  if (participantId) search.set("participantId", participantId);
  const query = search.toString();
  return `/courses/${courseId}/gradebook/activities/${activityId}/manual${query ? `?${query}` : ""}`;
}

function selectedFeedbackAttempt(row: CourseGradebookRow) {
  return selectedSubmittedAttempt(row);
}

function selectedSubmittedAttempt(row: CourseGradebookRow) {
  const currentModeAttempts = row.attempts.filter((candidate) => candidate.assessmentMode === row.assessmentMode &&
    (candidate.lifecycle === "graded" || candidate.lifecycle === "submitted"));
  return currentModeAttempts.find((candidate) => candidate.attemptNumber === row.selectedAttemptNumber)
    ?? currentModeAttempts.at(-1)
    ?? null;
}

function formatGradebookScore(score: number | null, maxScore: number) {
  if (score === null) {
    return "-";
  }
  return `${formatGradeNumber(score)} / ${formatGradeNumber(maxScore)}`;
}

function formatGradeNumber(value: number) {
  return Number.isInteger(value) ? String(value) : value.toFixed(2);
}

function calculatedNormalizedGrade(
  row: CourseGradebookRow,
  activityTypeKey: string,
  feedback: Record<string, unknown>
) {
  const percent = getAiFeedbackReviewCalculatedGradePercent(activityTypeKey, feedback);
  return percent === null ? null : percent * row.maxScore / 100;
}

function latestReopenableAttempt(row: CourseGradebookRow) {
  const latest = row.attempts.filter((attempt) => attempt.lifecycle !== "deleted")
    .sort((a, b) => b.attemptNumber - a.attemptNumber)[0];
  return latest?.submittedAt && latest.assessmentMode === row.assessmentMode &&
    (latest.lifecycle === "submitted" || latest.lifecycle === "graded") ? latest : null;
}
