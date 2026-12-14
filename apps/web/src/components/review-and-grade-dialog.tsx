"use client";

import type { ReportTestRun } from "@cognelo/activity-ui";
import { FinalOverrideButton } from "./final-override-dialog";
import { GradingReviewNotice } from "./grading-review-notice";

import { DialogCloseButton, DialogHeader } from "@cognelo/activity-ui";

import { ActivityChatDialog } from "@/components/activity-chat";
import { StaffActivityChat } from "@/components/activity-broadcast-dialog";
import { AppIcon } from "@/components/app-icon";
import { getActivityDefinition } from "@cognelo/activity-sdk";
import { GradingReportDownloadButton } from "@/components/grading-report-download";
import { ReviewGradeField } from "@/components/review-grade-field";
import { regradeReviewAttempt } from "@/lib/gradebook-review-run";

import { useEffect, useMemo, useRef, useState } from "react";
import { ProgressDialog, useBodyScrollLock, useDialogs, useNotifications } from "@cognelo/activity-ui";
import type { TestRegradeProgress } from "@cognelo/contracts";
import { createCodingHomeworkGraderClient, type CodingHomeworkGradebookAttemptRecord } from "@cognelo/plugin-coding-homework-grader";
import { createMcqClient, type McqSubmission } from "@cognelo/plugin-mcq";
import { createParsonsClient, type ParsonsGradebookAttemptRecord } from "@cognelo/plugin-parsons";
import {
  api,
  apiRequest,
  type CourseGradebookRow,
  type CodingExerciseReviewAttempt,
  type CourseTestAttemptReview,
  type TeacherAiFeedbackReview
} from "@/lib/api";
import {
  getAiFeedbackReviewCalculatedGradePercent,
  getAiFeedbackReviewRenderer,
  getManualGradingRenderer
} from "@/lib/activity-renderers";
import { useI18n } from "@/lib/i18n";

type ReviewAttempt = ParsonsGradebookAttemptRecord | McqSubmission | CodingHomeworkGradebookAttemptRecord | CourseTestAttemptReview | CodingExerciseReviewAttempt;

type ReviewAttemptReference = {
  coreAttemptId: string;
  pluginAttemptRef: string | null;
};

type ManualReviewState = {
  activityConfig?: Record<string, unknown>;
  includeAttempts: boolean;
  attempts: ReviewAttempt[];
  attemptReferences: ReviewAttemptReference[];
  attemptCount: number;
  selectedIndex: number;
  loading: boolean;
  error: string;
};

type FeedbackReviewState = {
  attemptReferences: ReviewAttemptReference[];
  selectedAttemptIndex: number;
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

export function ReviewAndGradeDialog({ courseId, row, onClose, onSaved, classRows, onSelectRow }: {
  courseId: string;
  row: CourseGradebookRow;
  onClose: () => void;
  onSaved?: () => Promise<void> | void;
  classRows?: CourseGradebookRow[];
  onSelectRow?: (row: CourseGradebookRow) => void;
}) {
  const { locale, t } = useI18n();
  const dialogs = useDialogs();
  const notifications = useNotifications();
  useBodyScrollLock(true);
  const codingHomeworkClient = useMemo(() => createCodingHomeworkGraderClient(apiRequest), []);
  const mcqClient = useMemo(() => createMcqClient(apiRequest), []);
  const parsonsClient = useMemo(() => createParsonsClient(apiRequest), []);
  const feedbackRenderer = getAiFeedbackReviewRenderer(row.activityTypeKey);
  const [manualFeedbackFallback, setManualFeedbackFallback] = useState(false);
  const manualRenderer = getManualGradingRenderer(row.activityTypeKey);
  const useFeedbackReview = Boolean(feedbackRenderer && row.assessmentMode !== "formative" && !manualFeedbackFallback);
  const [manualReview, setManualReview] = useState<ManualReviewState | null>(null);
  const [feedbackReview, setFeedbackReview] = useState<FeedbackReviewState | null>(null);
  const [savingAction, setSavingAction] = useState<"delete" | "override" | "regrade" | null>(null);
  const [showMessages, setShowMessages] = useState(false);
  const [manualDirty, setManualDirty] = useState(false);
  const [manualSaving, setManualSaving] = useState(false);
  const [regradeProgress, setRegradeProgress] = useState<TestRegradeProgress | null>(null);
  const loadReviewRef = useRef<() => void>(() => undefined);
  const loadedReviewIdentityRef = useRef<string | null>(null);
  loadReviewRef.current = () => {
    if (useFeedbackReview) {
      void loadFeedbackReview();
    } else if (manualRenderer) {
      void loadManualReview(false);
    }
  };

  useEffect(() => {
    const identity = `${courseId}:${row.gradebookItemId}:${row.participantId}`;
    if (loadedReviewIdentityRef.current === identity) return;
    loadedReviewIdentityRef.current = identity;
    setManualDirty(false);
    loadReviewRef.current();
  }, [courseId, row.gradebookItemId, row.participantId]);

  async function loadFeedbackReview() {
    return loadFeedbackReviewAttempt(0);
  }

  async function loadFeedbackReviewAttempt(selectedAttemptIndex: number) {
    const attemptReferences = reviewAttemptReferences(row);
    const attempt = attemptReferences[selectedAttemptIndex];
    const preserveTeacherGrade = row.gradeSource === "manual" || row.gradeSource === "override";
    const gradeFollowsCalculated = !preserveTeacherGrade && !row.latePenaltyApplied;
    if (!attempt) {
      notifications.error(t("courseDetail.feedbackReviewUnavailable"));
      return;
    }
    setFeedbackReview({
      attemptReferences,
      selectedAttemptIndex,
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
      const result = await api.activityAttemptAiFeedbackReview(courseId, attempt.coreAttemptId);
      if (result.review.feedback.reviewEnabled === false) {
        setManualFeedbackFallback(true);
        setFeedbackReview(null);
        await loadManualReview(false);
        return;
      }
      const calculatedGrade = gradeFollowsCalculated
        ? result.review.gradingReviews?.length ? null : calculatedNormalizedGrade(row, result.review.activityTypeKey, result.review.feedback)
        : null;
      setFeedbackReview({
        attemptReferences,
        selectedAttemptIndex,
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
      setFeedbackReview((current) => current ? { ...current, loading: false, error: message } : current);
      notifications.error(message);
    }
  }

  async function selectFeedbackAttemptIndex(selectedAttemptIndex: number) {
    if (!feedbackReview || selectedAttemptIndex < 0 || selectedAttemptIndex >= feedbackReview.attemptReferences.length) return;
    if (hasUnsavedFeedbackReview(feedbackReview) && !await dialogs.confirm({
      message: t("courseDetail.feedbackReviewDiscardConfirm"),
      confirmVariant: "danger"
    })) return;
    await loadFeedbackReviewAttempt(selectedAttemptIndex);
  }

  async function loadManualReview(includeAttempts: boolean) {
    setManualReview((current) => ({
      activityConfig: current?.activityConfig,
      includeAttempts,
      attempts: [],
      attemptReferences: reviewAttemptReferences(row),
      attemptCount: reviewAttemptReferences(row).length,
      selectedIndex: 0,
      loading: true,
      error: ""
    }));
    try {
      const attemptReferences = reviewAttemptReferences(row);
      const activityPromise = row.activityTypeKey === "test"
        ? Promise.resolve(undefined)
        : api.groupActivity(courseId, row.groupId, row.activityId);
      const attemptsPromise = includeAttempts && row.activityTypeKey !== "test"
        ? loadPluginReviewAttempts()
        : attemptReferences[0]
          ? loadReferencedReviewAttempt(attemptReferences[0])
          : Promise.resolve([] as ReviewAttempt[]);
      const [attempts, activityResult] = await Promise.all([attemptsPromise, activityPromise]);
      const sortedAttempts = sortAttemptsByDisplayedTimestamp(attempts);
      setManualReview({
        activityConfig: activityResult?.activity.config ?? {},
        includeAttempts,
        attempts: sortedAttempts,
        attemptReferences,
        attemptCount: includeAttempts ? sortedAttempts.length : attemptReferences.length,
        selectedIndex: 0,
        loading: false,
        error: ""
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : t("courseDetail.answerLoadError");
      setManualReview((current) => current ? { ...current, loading: false, error: message } : current);
      notifications.error(message);
    }
  }

  async function loadPluginReviewAttempts(attemptId?: string) {
    if (row.activityTypeKey === "coding-exercise") {
      const result = await api.codingExerciseReviewAll(courseId, row.activityId, {
        participantId: row.participantId,
        attemptId
      });
      return (result.submissions[0]?.attempts ?? []) as ReviewAttempt[];
    }
    if (row.activityTypeKey === "mcq") {
      const result = await mcqClient.groupGradebookAttempts(courseId, row.groupId, row.activityId, {
        participantId: row.participantId,
        attemptId
      });
      return result.attempts as ReviewAttempt[];
    }
    if (row.activityTypeKey === "coding-homework-grader") {
      const result = await codingHomeworkClient.groupGradebookAttempts(courseId, row.groupId, row.activityId, {
        participantId: row.participantId,
        attemptId,
        includeAttempts: manualReview?.includeAttempts ?? false
      });
      return result.attempts as ReviewAttempt[];
    }
    const result = await parsonsClient.groupGradebookAttempts(courseId, row.groupId, row.activityId, {
      participantId: row.participantId,
      attemptId,
      includeAttempts: manualReview?.includeAttempts ?? false
    });
    return result.attempts as ReviewAttempt[];
  }

  async function loadReferencedReviewAttempt(reference: ReviewAttemptReference) {
    if (row.activityTypeKey === "test") {
      return [(await api.testAttemptReview(courseId, reference.coreAttemptId)).review] as ReviewAttempt[];
    }
    return reference.pluginAttemptRef ? loadPluginReviewAttempts(reference.pluginAttemptRef) : [];
  }

  async function selectManualAttemptIndex(selectedIndex: number) {
    if (manualDirty && !await dialogs.confirm({ message: t("courseDetail.feedbackReviewDiscardConfirm"), confirmVariant: "danger" })) return;
    setManualDirty(false);
    const current = manualReview;
    if (!current || selectedIndex < 0 || selectedIndex >= current.attemptCount) return;
    if (selectedIndex < current.attempts.length) {
      setManualReview({ ...current, selectedIndex });
      return;
    }
    const reference = current.attemptReferences[selectedIndex];
    if (!reference) return;
    setManualReview({ ...current, loading: true, error: "" });
    try {
      const attempts = await loadReferencedReviewAttempt(reference);
      const attempt = attempts[0];
      if (!attempt) throw new Error(t("courseDetail.answerLoadError"));
      setManualReview((latest) => latest ? {
        ...latest,
        attempts: [...latest.attempts, attempt],
        selectedIndex,
        loading: false,
        error: ""
      } : latest);
    } catch (err) {
      const message = err instanceof Error ? err.message : t("courseDetail.answerLoadError");
      setManualReview((latest) => latest ? { ...latest, loading: false, error: message } : latest);
      notifications.error(message);
    }
  }

  async function saveFeedbackReview() {
    if (!feedbackReview?.review || !feedbackReview.draft) return;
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
      const shouldPreserveTeacherGrade = !calculatedOnly && feedbackReview.preserveTeacherGrade && Boolean(feedbackResult?.grade);
      const overrideResult = (gradeChanged || shouldPreserveTeacherGrade) && parsedGrade !== null
        ? await api.overrideGradebookGrade(courseId, row.gradebookItemId, row.participantId, {
            score: parsedGrade,
            maxScore: row.maxScore,
            reason: t("courseDetail.reviewAndGradeReason"),
            expectedGradeUpdatedAt: feedbackResult?.grade?.updatedAt ?? feedbackResult?.gradeUpdatedAt ?? row.gradeUpdatedAt,
            expectedGradingReviewRevision: feedbackReview.review.gradingReviewRevision
          })
        : null;
      const finalGrade = overrideResult?.grade.normalizedScore ?? feedbackResult?.grade?.normalizedScore ?? feedbackReview.initialGrade;
      const savedFeedback = feedbackResult?.feedback ?? feedbackReview.draft;
      setFeedbackReview((current) => current ? {
        ...current,
        saving: false,
        review: current.review ? { ...current.review, feedback: savedFeedback,
          ...(feedbackResult ? { gradingReviews: feedbackResult.gradingReviews, gradebookGradingReviews: feedbackResult.gradebookGradingReviews, gradingReviewRevision: feedbackResult.gradingReviewRevision } : {}),
          ...(overrideResult ? { gradingReviews: [], gradebookGradingReviews: [], gradingReviewRevision: null } : {}) } : current.review,
        draft: savedFeedback,
        gradeDraft: finalGrade === null ? "" : formatGradeNumber(finalGrade),
        gradeTouched: false,
        gradeFollowsCalculated: overrideResult ? false : feedbackResult?.grade ? true : current.gradeFollowsCalculated,
        preserveTeacherGrade: overrideResult ? true : feedbackResult?.grade ? false : current.preserveTeacherGrade,
        initialGrade: finalGrade
      } : current);
      await onSaved?.();
      notifications.success(t("courseDetail.reviewAndGradeSaved"));
    } catch (err) {
      const message = err instanceof Error ? err.message : t("courseDetail.feedbackReviewSaveError");
      setFeedbackReview((current) => current ? { ...current, saving: false, error: message } : current);
      notifications.error(message);
    }
  }

  async function overrideGrade(input: { score: number; maxScore: number; reason: string | null; feedbackText?: string | null }) {
    setSavingAction("override");
    try {
      await api.overrideGradebookGrade(courseId, row.gradebookItemId, row.participantId, {
        score: input.score,
        maxScore: input.maxScore,
        reason: input.reason,
        feedbackText: input.feedbackText ?? input.reason,
        expectedGradeUpdatedAt: row.gradeUpdatedAt,
        expectedGradingReviewRevision: row.gradingReviewRevision
      });
      await onSaved?.();
    } catch (err) {
      notifications.error(err instanceof Error ? err.message : t("courseDetail.overrideGradeError"));
    } finally {
      setSavingAction(null);
    }
  }

  async function regradeAttempt() {
    const reference = feedbackReview
      ? feedbackReview.attemptReferences[feedbackReview.selectedAttemptIndex]
      : manualReview?.attemptReferences[manualReview.selectedIndex];
    if (!reference) {
      notifications.error(t("courseDetail.regradeUnavailable"));
      return;
    }
    if (!await dialogs.confirm({ message: t("courseDetail.regradeConfirm", { name: row.participantName }) })) return;
    setSavingAction("regrade");
    setRegradeProgress(null);
    try {
      const result = await api.regradeActivityAttempt(courseId, reference.coreAttemptId, { reason: t("courseDetail.regradeReason") }, setRegradeProgress);
      if (row.activityTypeKey === "test") await refreshTestReview();
      else await onSaved?.();
      if (!result.result && result.items) notifications.warning(t("courseDetail.testRegradeIncomplete", {
        activities: result.items.filter((item) => item.status !== "graded").map((item) => `${item.title}: ${item.message ?? ""}`).join("; ")
      }));
      else if (!result.result) notifications.success(t("courseDetail.regradeAwaitingRubric"));
    } catch (err) {
      notifications.error(err instanceof Error ? err.message : t("courseDetail.regradeError"));
    } finally {
      setSavingAction(null);
      setRegradeProgress(null);
    }
  }

  async function runReviewTests(signal: AbortSignal, report: ReportTestRun) {
    if (!feedbackReview?.review || feedbackReview.saving || feedbackReview.selectedAttemptIndex !== 0) return;
    if (hasUnsavedFeedbackReview(feedbackReview) && !await dialogs.confirm({
      message: t("courseDetail.feedbackReviewDiscardConfirm"), confirmVariant: "danger"
    })) return;
    signal.throwIfAborted();
    const attemptId = feedbackReview.review.attemptId;
    setFeedbackReview(current => current ? { ...current, saving: true, error: "" } : current);
    try {
      const { review, notice } = await regradeReviewAttempt(courseId, row.activityId, attemptId, signal, report);
      await refreshHomeworkTestReview(review);
      if (notice) notifications.warning(notice);
      else notifications.success(t("testGrading.saved"));
    } finally {
      setFeedbackReview(current => current?.review?.attemptId === attemptId ? { ...current, saving: false } : current);
    }
  }

  async function refreshHomeworkTestReview(review: TeacherAiFeedbackReview) {
    const score = review.gradeScore;
    setFeedbackReview(current => current?.review?.attemptId === review.attemptId ? {
      ...current, review, draft: review.feedback, gradeTouched: false,
      initialGrade: score ?? current.initialGrade,
      gradeDraft: score == null ? current.gradeDraft : formatGradeNumber(score)
    } : current);
    await onSaved?.();
  }

  async function deleteSelectedSubmission(selectedAttempt: ReviewAttempt | null) {
    if (!selectedAttempt) {
      notifications.error(t("courseDetail.deleteSubmissionUnavailable"));
      return;
    }
    const coreAttempt = row.attempts.find((attempt) => attempt.pluginAttemptRef === selectedAttempt.id);
    if (!coreAttempt) {
      notifications.error(t("courseDetail.deleteSubmissionUnavailable"));
      return;
    }
    const reason = await dialogs.prompt({
      title: t("courseDetail.deleteSubmission"),
      inputLabel: t("courseDetail.deleteSubmissionPrompt"),
      required: true,
      maxLength: 1000
    });
    if (reason === null) return;
    const normalizedReason = reason.trim();
    if (!normalizedReason) return;
    if (!await dialogs.confirm({
      title: t("courseDetail.deleteSubmission"),
      message: t("courseDetail.deleteSubmissionConfirm", { name: row.participantName, number: coreAttempt.attemptNumber }),
      confirmLabel: t("courseDetail.deleteSubmission"),
      confirmVariant: "danger"
    })) return;
    setSavingAction("delete");
    try {
      await api.deleteActivitySubmission(courseId, coreAttempt.id, { reason: normalizedReason });
      setManualReview((current) => current ? {
        ...current,
        attempts: current.attempts.filter((attempt) => attempt.id !== selectedAttempt.id),
        attemptReferences: current.attemptReferences.filter((reference) => reference.coreAttemptId !== coreAttempt.id),
        attemptCount: Math.max(0, current.attemptCount - 1),
        selectedIndex: Math.max(0, current.selectedIndex - 1)
      } : current);
      await onSaved?.();
    } catch (err) {
      notifications.error(err instanceof Error ? err.message : t("courseDetail.deleteSubmissionError"));
    } finally {
      setSavingAction(null);
    }
  }

  async function refreshTestReview() {
    const current = manualReview?.attempts[manualReview.selectedIndex];
    if (current) {
      const { review } = await api.testAttemptReview(courseId, current.id);
      setManualReview(state => state ? { ...state, attempts: state.attempts.map(attempt => attempt.id === review.id ? review : attempt) } : state);
    }
    await onSaved?.();
  }

  const selectedAttempt = manualReview?.attempts[manualReview.selectedIndex] ?? null;
  const messageAttemptId = useFeedbackReview
    ? feedbackReview?.attemptReferences[feedbackReview.selectedAttemptIndex]?.coreAttemptId
    : row.attempts.find((attempt) => attempt.id === selectedAttempt?.id || attempt.pluginAttemptRef === selectedAttempt?.id)?.id;
  const reportAttemptId = !useFeedbackReview && selectedAttempt && "coreAttemptId" in selectedAttempt
    ? selectedAttempt.coreAttemptId ?? undefined : messageAttemptId;
  const close = async () => {
    if (manualSaving || savingAction || feedbackReview?.saving) return;
    if (!(manualDirty || (feedbackReview && hasUnsavedFeedbackReview(feedbackReview))) || await dialogs.confirm({
      message: t("courseDetail.feedbackReviewDiscardConfirm"),
      confirmVariant: "danger"
    })) onClose();
  };
  const classIndex = classRows?.findIndex(candidate => candidate.gradebookItemId === row.gradebookItemId && candidate.participantId === row.participantId) ?? -1;
  async function selectClassRow(index: number) {
    if (manualSaving || savingAction || feedbackReview?.saving) return;
    const next = classRows?.[index];
    if (!next || !onSelectRow) return;
    if ((manualDirty || (feedbackReview && hasUnsavedFeedbackReview(feedbackReview))) && !await dialogs.confirm({
      message: t("courseDetail.feedbackReviewDiscardConfirm"), confirmVariant: "danger"
    })) return;
    setManualDirty(false); onSelectRow(next);
  }

  return (
    <div className="dialog-backdrop" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget) void close();
    }}>
      <ProgressDialog open={savingAction === "regrade"} title={t("courseDetail.regradeRunning")}
        message={regradeProgress ? regradeProgress.activityTitle ?? t("courseDetail.regradeCalculatingTotal") : row.participantName}
        progress={regradeProgress ? regradeProgress.completed / regradeProgress.total * 100 : null}
        progressLabel={t("common.operationProgress")}
        progressSummary={regradeProgress ? t("courseDetail.batchActionProgress", {
          completed: regradeProgress.completed, total: regradeProgress.total
        }) : undefined} />
      <div className="review-chat-workspace" role="dialog" aria-modal="true" aria-label={t("courseDetail.reviewAndGrade")}>
        <div className="review-chat-toolbar">
          {classRows && classIndex >= 0 && onSelectRow ? <nav className="review-student-navigation" aria-label={t("courseDetail.testReviewStudents")}>
            <button className="button secondary" type="button" aria-label={t("courseDetail.feedbackReviewPrevious")} title={t("courseDetail.feedbackReviewPrevious")} disabled={manualSaving || Boolean(savingAction) || Boolean(feedbackReview?.saving) || classIndex === 0} onClick={() => { void selectClassRow(classIndex - 1); }}><AppIcon name="back" /><span className="review-toolbar-label">{t("courseDetail.feedbackReviewPrevious")}</span></button>
            <span>{classIndex + 1} / {classRows.length}</span>
            <button className="button secondary" type="button" aria-label={t("courseDetail.feedbackReviewNext")} title={t("courseDetail.feedbackReviewNext")} disabled={manualSaving || Boolean(savingAction) || Boolean(feedbackReview?.saving) || classIndex === classRows.length - 1} onClick={() => { void selectClassRow(classIndex + 1); }}><AppIcon name="next" /><span className="review-toolbar-label">{t("courseDetail.feedbackReviewNext")}</span></button>
          </nav> : null}
          {getActivityDefinition(row.activityTypeKey)?.grading?.supportsGradingReport && <GradingReportDownloadButton compact
            courseId={courseId} activityId={row.activityId} groupId={row.groupId} participantId={row.participantId}
            attemptId={reportAttemptId}
            submissionId={!useFeedbackReview && !reportAttemptId ? selectedAttempt?.id : undefined} />}
          <button type="button" className="secondary" aria-label={t("activityMessenger.title")} title={t("activityMessenger.title")} onClick={() => setShowMessages(true)}><AppIcon name="messages" /><span className="review-toolbar-label">{t("activityMessenger.title")}</span></button>
          <DialogCloseButton label={t("common.close")} onClose={close} disabled={manualSaving || Boolean(savingAction) || Boolean(feedbackReview?.saving)} />
        </div>
      {!useFeedbackReview && row.activityTypeKey !== "test" ? <GradingReviewNotice reviews={row.gradingReviews} t={t} /> : null}
      {useFeedbackReview ? feedbackReview ? (
          <AiFeedbackReviewPanel
          finalOverrideAction={feedbackReview.selectedAttemptIndex === 0 && row.canEditFinalOverride && feedbackReview.review?.hasFinalOverride
            ? <FinalOverrideButton courseId={courseId} row={row} disabled={feedbackReview.saving || hasUnsavedFeedbackReview(feedbackReview)}
                onSaved={async () => { onClose(); await onSaved?.(); }} /> : undefined}
          row={row}
          state={feedbackReview}
          onFeedbackChange={(draft) => setFeedbackReview((current) => {
            if (!current) return current;
            const calculatedGrade = current.review && current.gradeFollowsCalculated && !current.gradeTouched
              ? calculatedNormalizedGrade(row, current.review.activityTypeKey, draft)
              : null;
            return { ...current, draft, ...(calculatedGrade === null ? {} : { gradeDraft: formatGradeNumber(calculatedGrade) }) };
          })}
          onGradeChange={(gradeDraft) => setFeedbackReview((current) => current ? {
            ...current,
            gradeDraft,
            gradeTouched: true,
            gradeFollowsCalculated: false,
            preserveTeacherGrade: true
          } : current)}
          onSelectAttemptIndex={(selectedAttemptIndex) => void selectFeedbackAttemptIndex(selectedAttemptIndex)}
          onSave={saveFeedbackReview}
          onRunTests={runReviewTests}
          onTestOutcomesSaved={refreshHomeworkTestReview}
          onTestDraftDirtyChange={dirty => setFeedbackReview(current => current?.review?.attemptId === feedbackReview.review?.attemptId && current
            ? { ...current, testDraftDirty: dirty } : current)}
          t={t}
        />
        ) : <LoadingReviewDialog t={t} />
      : manualRenderer ? manualReview ? manualRenderer({
        embedded: true,
        courseId,
        row,
        activityConfig: manualReview.activityConfig,
        locale,
        attempts: manualReview.attempts,
        attemptCount: manualReview.attemptCount,
        selectedAttempt,
        selectedIndex: manualReview.selectedIndex,
        includeAttempts: manualReview.includeAttempts,
        loading: manualReview.loading,
        error: manualReview.error,
        readOnly: row.assessmentMode === "formative" || manualReview.selectedIndex > 0,
        isSavingOverride: savingAction === "override",
        isSavingRegrade: savingAction === "regrade",
        isSavingDelete: savingAction === "delete",
        onClose: () => { void close(); },
        onIncludeAttemptsChange: loadManualReview,
        onSelectAttemptIndex: (selectedIndex) => void selectManualAttemptIndex(selectedIndex),
        onOverrideGrade: overrideGrade,
        onRegradeAttempt: regradeAttempt,
        onDeleteSubmission: () => deleteSelectedSubmission(selectedAttempt),
        onTestReviewSaved: refreshTestReview,
        onDirtyChange: setManualDirty,
        onSavingChange: setManualSaving,
        t
      }) : <LoadingReviewDialog t={t} />
      : (
        <section className="dialog-panel answer-overlay stack">
          <DialogHeader className="section-heading" closeLabel={t("common.close")}>
            <h2>{t("courseDetail.reviewAndGrade")}</h2>
          </DialogHeader>
          <p className="error-text">{t("courseDetail.feedbackReviewUnavailable")}</p>
        </section>
      )}
      </div>
      {showMessages ? <ActivityChatDialog onClose={() => setShowMessages(false)}>
        <div className="activity-chat-panel"><StaffActivityChat key={messageAttemptId ?? row.participantId} courseId={courseId} activityId={row.activityId} participantId={row.participantId} attemptId={messageAttemptId} readOnly /></div>
      </ActivityChatDialog> : null}
    </div>
  );
}

function LoadingReviewDialog({ t }: {
  t: (key: string, params?: Record<string, string | number>) => string;
}) {
  return (
    <section className="dialog-panel answer-overlay stack">
      <DialogHeader className="section-heading" closeLabel={t("common.close")}>
        <h2>{t("courseDetail.reviewAndGrade")}</h2>
      </DialogHeader>
      <p className="muted">{t("courseDetail.loadingStudentAnswers")}</p>
    </section>
  );
}

function AiFeedbackReviewPanel({ row, state, onFeedbackChange, onGradeChange, onSelectAttemptIndex, onSave, onRunTests, onTestDraftDirtyChange, onTestOutcomesSaved, finalOverrideAction, t }: {
  finalOverrideAction?: React.ReactNode;
  row: CourseGradebookRow;
  state: FeedbackReviewState;
  onFeedbackChange: (feedback: Record<string, unknown>) => void;
  onGradeChange: (grade: string) => void;
  onSelectAttemptIndex: (index: number) => void;
  onSave: () => Promise<void>;
  onRunTests: (signal: AbortSignal, report: ReportTestRun) => Promise<void>;
  onTestDraftDirtyChange: (dirty: boolean) => void;
  onTestOutcomesSaved: (review: TeacherAiFeedbackReview) => Promise<void>;
  t: (key: string, params?: Record<string, string | number>) => string;
}) {
  const renderer = state.review ? getAiFeedbackReviewRenderer(state.review.activityTypeKey) : null;
  const calculatedOnly = state.review && getActivityDefinition(state.review.activityTypeKey)?.aiFeedback?.calculatedGradeOnly;
  const teacherRevision = state.review && typeof state.review.feedback.teacherRevision === "number" ? state.review.feedback.teacherRevision : 0;
  const readOnly = row.assessmentMode === "formative" || state.selectedAttemptIndex > 0;
  return (
    <section className="dialog-panel answer-overlay test-review-overlay stack">
      <DialogHeader className="section-heading" closeLabel={t("common.close")}>
        <div>
          <p className="eyebrow">{row.groupTitle}</p>
          <h2>{t("courseDetail.reviewAndGrade")}</h2>
          <p className="muted">{row.participantName}</p>
        </div>
      </DialogHeader>
      {state.attemptReferences.length > 1 ? (
        <div className="row">
          <button
            className="button secondary"
            disabled={state.loading || state.selectedAttemptIndex === 0}
            type="button"
            onClick={() => onSelectAttemptIndex(state.selectedAttemptIndex - 1)}
          >
            <AppIcon name="back" />
            {t("courseDetail.previousSubmission")}
          </button>
          <span className="muted">{t("courseDetail.submissionPosition", {
            current: state.selectedAttemptIndex + 1,
            total: state.attemptReferences.length
          })}</span>
          <button
            className="button secondary"
            disabled={state.loading || state.selectedAttemptIndex >= state.attemptReferences.length - 1}
            type="button"
            onClick={() => onSelectAttemptIndex(state.selectedAttemptIndex + 1)}
          >
            <AppIcon name="next" />
            {t("courseDetail.nextSubmission")}
          </button>
        </div>
      ) : null}
      <GradingReviewNotice reviews={state.review?.gradebookGradingReviews ?? state.review?.gradingReviews} t={t} />
      {state.loading ? <p className="muted">{t("courseDetail.loadingStudentAnswers")}</p> : null}
      {state.error ? <p className="error-text">{state.error}</p> : null}
      {state.review?.gradesReleased ? <p className="inline-panel muted">{t("courseDetail.feedbackReviewReleasedNote")}</p> : null}
      {teacherRevision > 0 ? <p className="muted">{t("courseDetail.feedbackReviewRevision", { number: teacherRevision })}</p> : null}
      {!state.loading && state.review && state.draft && renderer
        ? renderer({ feedback: state.draft, submission: state.review.submission, onFeedbackChange, onRunTests, onTestDraftDirtyChange, onTestOutcomesSaved,
          testOutcomeSaveBlocked: state.saving || state.gradeTouched || JSON.stringify(state.review.feedback) !== JSON.stringify(state.draft), readOnly, maxScore: row.maxScore,
          recordedGrade: state.selectedAttemptIndex === 0 ? state.initialGrade : undefined, finalOverrideAction, t })
        : null}
      {!state.loading && state.review && !renderer ? <p className="error-text">{t("courseDetail.feedbackReviewUnavailable")}</p> : null}
      {!state.loading && state.review && state.draft && renderer && !readOnly ? (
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
      {!state.loading && state.review && readOnly ? <p className="inline-panel muted">{t("courseDetail.attemptReviewReadOnly")}</p> : null}
    </section>
  );
}

function hasUnsavedFeedbackReview(state: FeedbackReviewState) {
  return Boolean(
    state.review &&
    state.draft &&
    (JSON.stringify(state.review.feedback) !== JSON.stringify(state.draft) || state.gradeTouched || state.testDraftDirty)
  );
}

function reviewAttemptReferences(row: CourseGradebookRow): ReviewAttemptReference[] {
  return row.attempts
    .filter((attempt) => (
      attempt.assessmentMode === row.assessmentMode
      && (attempt.lifecycle === "submitted" || attempt.lifecycle === "graded")
      && (row.activityTypeKey === "test" || Boolean(attempt.pluginAttemptRef))
    ))
    .sort((left, right) => right.attemptNumber - left.attemptNumber)
    .map((attempt) => ({ coreAttemptId: attempt.id, pluginAttemptRef: attempt.pluginAttemptRef }));
}

function calculatedNormalizedGrade(row: CourseGradebookRow, activityTypeKey: string, feedback: Record<string, unknown>) {
  const percent = getAiFeedbackReviewCalculatedGradePercent(activityTypeKey, feedback);
  return percent === null ? null : percent * row.maxScore / 100;
}

function formatGradeNumber(value: number) {
  return Number.isInteger(value) ? String(value) : value.toFixed(2);
}

function sortAttemptsByDisplayedTimestamp<T extends ReviewAttempt>(attempts: T[]) {
  return [...attempts].sort((left, right) => attemptDisplayTime(right) - attemptDisplayTime(left));
}

function attemptDisplayTime(attempt: ReviewAttempt) {
  const value = "completedAt" in attempt
    ? attempt.completedAt ?? attempt.lastInteractionAt
    : "submittedAt" in attempt
      ? attempt.submittedAt ?? attempt.gradedAt
      : attempt.createdAt;
  return value ? new Date(value).getTime() : 0;
}
