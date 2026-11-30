"use client";
import { HelpLabel } from "@cognelo/activity-ui";

import { TestAiGradingInstructionsAction } from "./test-ai-grading-instructions";
import { DialogHeader } from "@cognelo/activity-ui";

import { AppIcon } from "@/components/app-icon";

import { isActivityContentClosedError } from "@cognelo/activity-ui";

import { useRouter, useSearchParams } from "next/navigation";
import { type ReactNode, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ConfirmationDialog, EditActionBar, MarkdownRenderer, MonacoModelGroup, MonacoModelScope, ProgressDialog, RichTextEditor, useNotifications, useUnsavedChangesGuard } from "@cognelo/activity-ui";
import type { ActivityExecutionStateHost } from "@cognelo/activity-sdk";
import { TestItemWeight } from "@/components/test-item-weight";
import { TestCompositionEditor } from "@/components/test-composition-editor";
import {
  api,
  ApiError,
  type Activity,
  type ActivityBank,
  type ActivityDefinition,
  type ActivityType,
  type BankActivity,
  type CourseTest,
  type CourseTestItem,
  type CourseTestRuntime,
  type CourseTestRuntimeItem,
  type SubjectProgrammingLanguage
} from "@/lib/api";
import { activityEditorHref, activityReportReturnContext } from "@/lib/activity-editor-navigation";
import { activityCreationConfig } from "@/lib/activity-creation-defaults";
import { type Locale, useI18n } from "@/lib/i18n";
import { createStudentPreviewStateHost } from "@/lib/student-preview-state-host";
import { formatRemainingTime, getTestCountdownTone, shouldAutoSubmitTestAttempt } from "@/lib/test-countdown";
import { useActivityMessagingStatus } from "@/components/activity-content-boundary";
import { ActivityLiveControlPortal } from "@/components/activity-live-controls";
import { testLayoutPages, type TestLayoutContentElement } from "@cognelo/contracts";
import { TestRuntimeMaterial } from "./test-runtime-material";
import { useServerCountdown } from "@/lib/use-server-countdown";

type Props = {
  activity: Activity;
  activityRouteCourseId?: string;
  canManage: boolean;
  course?: {
    id: string;
    title?: string;
    subjectId?: string;
    subject?: { programmingLanguage?: SubjectProgrammingLanguage | null };
  } | null;
  groupId?: string;
  locale: Locale;
  hasQuestionAuthoringAgent?: boolean;
  onSubmitted?: () => void;
  studentViewMode?: "attempt" | "previous";
  onNewAttemptAvailabilityChange?: (canStartNewAttempt: boolean) => void;
  onPreviousSubmissionsAvailabilityChange?: (hasPreviousSubmissions: boolean) => void;
  renderStudentItem?: (context: TestStudentItemRendererContext) => ReactNode;
  isItemAnswered?: (item: CourseTestRuntimeItem, state: Record<string, unknown> | null) => boolean;
  onSave?: unknown;
  t?: (key: string, vars?: Record<string, string | number>) => string;
  studentPreview?: { sessionId: string };
};

export type TestStudentItemRendererContext = {
  runtime: CourseTestRuntime;
  item: CourseTestRuntimeItem;
  disabled: boolean;
  executionHost: ActivityExecutionStateHost<Record<string, unknown>>;
};

export function TestActivityView(props: Props) {
  if (!props.canManage && props.groupId) {
    return <TestStudentRuntime {...props} groupId={props.groupId} />;
  }
  return <TestAuthoringView {...props} />;
}

function TestAuthoringView({ activity, activityRouteCourseId, canManage, course, locale }: Props) {
  const { t } = useI18n();
  const courseId = activityRouteCourseId ?? course?.id ?? "";
  const router = useRouter();
  const searchParams = useSearchParams();
  const returnContext = activityReportReturnContext(searchParams);
  const notifications = useNotifications();
  const [test, setTest] = useState<CourseTest | null>(null);
  const [definitions, setDefinitions] = useState<ActivityDefinition[]>([]);
  const [activityTypes, setActivityTypes] = useState<ActivityType[]>([]);
  const [banks, setBanks] = useState<ActivityBank[]>([]);
  const [title, setTitle] = useState(activity.title);
  const [description, setDescription] = useState(activity.description);
  const [savedSettings, setSavedSettings] = useState("");
  const [busy, setBusy] = useState(false);
  const [longRunningAuthoringTitle, setLongRunningAuthoringTitle] = useState<string | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [itemPendingRemoval, setItemPendingRemoval] = useState<CourseTestItem | null>(null);
  const [showActivityPicker, setShowActivityPicker] = useState(false);
  const [showPublishToBank, setShowPublishToBank] = useState(false);
  const [publishBankId, setPublishBankId] = useState("");
  const hasUnsavedSettings = Boolean(test && (
    title !== test.activity.title || description !== test.activity.description || JSON.stringify(test.settings) !== savedSettings
  ));

  async function refresh() {
    if (!courseId) return;
    const [testResult, typeResult, bankResult] = await Promise.all([
      api.test(courseId, activity.id),
      api.activityTypes(),
      course?.subjectId ? api.activityBanks(course.subjectId) : Promise.resolve({ activityBanks: [] })
    ]);
    setTest(testResult.test);
    setLoadFailed(false);
    setTitle(testResult.test.activity.title);
    setDescription(testResult.test.activity.description);
    setSavedSettings(JSON.stringify(testResult.test.settings));
    setDefinitions(typeResult.registeredDefinitions);
    setActivityTypes(typeResult.activityTypes);
    setBanks(bankResult.activityBanks);
  }

  useEffect(() => {
    refresh().catch((reason) => {
      setLoadFailed(true);
      notifications.error(reason instanceof Error ? reason.message : "Could not load the test.");
    });
  }, [activity.id, courseId]);

  async function perform(action: () => Promise<unknown>, successMessage?: string) {
    setBusy(true);
    try {
      await action();
      await refresh();
      if (successMessage) {
        notifications.success(successMessage);
      }
      return true;
    } catch (reason) {
      if (reason instanceof ApiError && reason.code === "ACTION_CANCELLED") return false;
      notifications.error(reason instanceof Error ? reason.message : "The test could not be updated.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function addItem(input: Record<string, unknown>) {
    setBusy(true);
    try {
      await api.createTestItem(courseId, activity.id, input);
      await refresh();
      notifications.success("Activity added to the Test.");
      return true;
    } catch (reason) {
      notifications.error(reason instanceof Error ? reason.message : "The activity could not be added to this Test.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function createTestActivity(activityType: ActivityType) {
    if (!test) return;
    const definition = definitions.find((candidate) => candidate.key === activityType.key);
    const added = await addItem({
      source: "local",
      activityTypeKey: activityType.key,
      title: definition?.i18n?.[locale]?.defaultTitle ?? definition?.name ?? activityType.name,
      description: "",
      config: activityCreationConfig(activityType.key, definition, course?.subject?.programmingLanguage),
      position: test.items.length
    });
    if (added) setShowActivityPicker(false);
  }

  async function addBankActivityToTest(bankActivity: BankActivity) {
    if (!test) return;
    const added = await addItem({
      source: "bank",
      bankActivityId: bankActivity.id,
      activityVersionId: bankActivity.currentVersionId ?? undefined,
      position: test.items.length
    });
    if (added) setShowActivityPicker(false);
  }

  const saveSettings = useCallback(async () => {
    if (!test) return;
    await perform(
      () => api.updateTest(courseId, activity.id, { title: title.trim(), description, settings: { ...test.settings, layout: undefined } }),
      "Test settings saved."
    );
  }, [activity.id, courseId, description, test, title]);

  async function duplicateCurrentTest() {
    setBusy(true);
    setLongRunningAuthoringTitle("Duplicating Test");
    try {
      const result = await api.duplicateTest(courseId, activity.id);
      notifications.success("Test duplicated. The copy is an editable draft.");
      router.push(`/courses/${courseId}/activities/${result.test.activityId}`);
    } catch (reason) {
      notifications.error(reason instanceof Error ? reason.message : "The Test could not be duplicated.");
    } finally {
      setBusy(false);
      setLongRunningAuthoringTitle(null);
    }
  }

  async function publishCurrentTestToBank() {
    if (!publishBankId) return;
    setBusy(true);
    setLongRunningAuthoringTitle("Publishing Test to activity bank");
    try {
      const result = await api.publishTestToBank(courseId, activity.id, { activityBankId: publishBankId, title: title.trim() });
      notifications.success("Test added to the activity bank as a reusable published Test.");
      router.push(`/activity-banks/${publishBankId}/activities/${result.test.bankActivityId}`);
    } catch (reason) {
      notifications.error(reason instanceof Error ? reason.message : "The Test could not be added to the activity bank.");
    } finally {
      setBusy(false);
      setLongRunningAuthoringTitle(null);
    }
  }

  useUnsavedChangesGuard(
    useMemo(() => ({
      isDirty: hasUnsavedSettings,
      onSave: saveSettings,
      onDiscard: () => {
        if (!test) return;
        setTitle(test.activity.title);
        setDescription(test.activity.description);
        setTest({ ...test, settings: JSON.parse(savedSettings) });
      }
    }), [hasUnsavedSettings, saveSettings, savedSettings, test])
  );

  if (!test) {
    return <section className="section"><p className="muted">{loadFailed ? "Test unavailable." : "Loading test…"}</p></section>;
  }

  const settings = test.settings;
  return (
    <div className="stack">
      <section className="section stack">
        <div>
          <p className="eyebrow">Test settings</p>
          <h2>Assessment details</h2>
        </div>
        <div className="field">
          <label htmlFor="test-title">Title</label>
          <input id="test-title" value={title} disabled={!canManage || busy} onChange={(event) => setTitle(event.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="test-description">Instructions shown to students</label>
          <RichTextEditor id="test-description" value={description} disabled={!canManage || busy} locale={locale} onChange={setDescription} />
        </div>
        <div className="form-grid-two">
          <div className="field">
            <HelpLabel help={<>Used when this Test is duplicated or added from the bank. Change the current course limit in Activity settings.</>}><label htmlFor="test-time-limit">Default course time limit in minutes (optional)</label></HelpLabel>
            <input
              id="test-time-limit"
              min={1}
              type="number"
              value={settings.timeLimitMinutes ?? ""}
              disabled={!canManage || busy}
              onChange={(event) => setTest({ ...test, settings: { ...settings, timeLimitMinutes: event.target.value ? Number(event.target.value) : null } })}
            />

          </div>
          <div className="field">
            <label htmlFor="test-navigation">Navigation</label>
            <select
              id="test-navigation"
              value={settings.navigationMode}
              disabled={!canManage || busy}
              onChange={(event) => setTest({ ...test, settings: { ...settings, navigationMode: event.target.value as "free" | "sequential" } })}
            >
              <option value="free">Students may move freely</option>
              <option value="sequential">Sequential</option>
            </select>
          </div>
        </div>
        <label className="checkbox-row">
          <input type="checkbox" checked={settings.randomizeItems} disabled={!canManage || busy} onChange={(event) => setTest({ ...test, settings: { ...settings, randomizeItems: event.target.checked } })} />
          <span>{t("testComposition.randomize")}</span>
        </label>
        <label className="checkbox-row">
          <input type="checkbox" checked={settings.allowResume} disabled={!canManage || busy} onChange={(event) => setTest({ ...test, settings: { ...settings, allowResume: event.target.checked } })} />
          <span>Allow students to resume an unfinished attempt</span>
        </label>
        {canManage ? (
          <EditActionBar
            isDirty={hasUnsavedSettings}
            isSaving={busy}
            savedLabel="Everything is saved."
            unsavedLabel="You have unsaved changes."
            saveLabel="Save test settings"
            savingLabel="Saving..."
            cancelLabel="Cancel"
            onCancel={() => {
              if (!test) return;
              setTitle(test.activity.title);
              setDescription(test.activity.description);
              setTest({ ...test, settings: JSON.parse(savedSettings) });
            }}
            onSave={saveSettings}
            saveDisabled={!title.trim()}
            secondaryActions={(
              <>
                <button className="button secondary" disabled={busy || hasUnsavedSettings} type="button" onClick={duplicateCurrentTest}>
                  <AppIcon name="duplicate" />
                  Duplicate Test
                </button>
                {!activity.bankActivityId ? (
                  <button className="button secondary" disabled={busy || hasUnsavedSettings || !banks.some((bank) => bank.canManage)} type="button" onClick={() => {
                    setPublishBankId(banks.find((bank) => bank.canManage)?.id ?? "");
                    setShowPublishToBank(true);
                  }}>
                    <AppIcon name="add" />
                    Add to activity bank
                  </button>
                ) : null}
              </>
            )}
          />
        ) : null}
      </section>

      <section className="section stack">
        <div>
          <p className="eyebrow">{t("testComposition.composition")}</p>
          <h2>{t("testComposition.heading")}</h2>
        </div>
        {canManage ? <div className="row wrap"><TestAiGradingInstructionsAction scope="course" ownerId={courseId}
          activityId={activity.id} disabled={busy || hasUnsavedSettings} onApplied={refresh} /></div> : null}
        <TestCompositionEditor scope="course" ownerId={courseId} activityId={activity.id} items={test.items}
          layout={test.settings.layout} canManage={canManage} disabled={busy || hasUnsavedSettings}
          itemHref={item => activityEditorHref(courseId, item.activityId, returnContext, activity.id)} removeItem={setItemPendingRemoval}
          updateItem={(item, patch) => perform(() => api.updateTestItem(courseId, activity.id, item.id, patch))}
          saveLayout={(layout, expectedLayout) => perform(() => api.updateTest(courseId, activity.id, { settings: { layout }, expectedLayout }))}
          pickerOpen={showActivityPicker} openPicker={() => setShowActivityPicker(true)}
          picker={{ activityTypes, activityDefinitions: definitions, activityBanks: banks, disabled: busy,
            eyebrow: t("testComposition.composition"), title: t("testComposition.picker"),
            onClose: () => setShowActivityPicker(false), onSelectActivityType: createTestActivity, onSelectBankActivity: addBankActivityToTest }} />
      </section>
      <ConfirmationDialog
        open={Boolean(itemPendingRemoval)}
        eyebrow="Remove Test activity"
        title="Remove this activity from the Test?"
        message={itemPendingRemoval ? <>
          <strong>{itemPendingRemoval.activity.title}</strong> and its Test-only configuration will be permanently deleted. This cannot be undone.
        </> : null}
        confirmLabel={busy ? "Removing…" : "Remove activity"}
        cancelLabel="Keep activity"
        confirmVariant="danger"
        isConfirming={busy}
        onCancel={() => setItemPendingRemoval(null)}
        onConfirm={async () => {
          if (!itemPendingRemoval) return;
          const removed = await perform(
            () => api.deleteTestItem(courseId, activity.id, itemPendingRemoval.id),
            "Activity removed from the Test."
          );
          if (removed) {
            setItemPendingRemoval(null);
          }
        }}
      />
      {showPublishToBank ? (
        <div className="dialog-backdrop" role="presentation">
          <section aria-modal="true" className="dialog-panel" role="dialog" aria-labelledby="publish-test-to-bank-title">
            <DialogHeader closeLabel={t("common.close")} onClose={() => setShowPublishToBank(false)} closeDisabled={busy}>
              <div><p className="eyebrow">Reusable Test</p><h2 id="publish-test-to-bank-title">Add this Test to an activity bank</h2></div>
            </DialogHeader>
            <p className="muted">The Test and every contained activity will be copied into the bank and published as one reusable version.</p>
            <div className="field">
              <label htmlFor="publish-test-bank">Activity bank</label>
              <select id="publish-test-bank" value={publishBankId} disabled={busy} onChange={(event) => setPublishBankId(event.target.value)}>
                {banks.filter((bank) => bank.canManage).map((bank) => <option key={bank.id} value={bank.id}>{bank.title}</option>)}
              </select>
            </div>
            <div className="dialog-actions">
              <button className="secondary" disabled={busy} type="button" onClick={() => setShowPublishToBank(false)}><AppIcon name="close" /> Cancel</button>
              <button disabled={busy || !publishBankId} type="button" onClick={() => void publishCurrentTestToBank()}><AppIcon name="publish" /> {busy ? "Publishing…" : "Add and publish"}</button>
            </div>
          </section>
        </div>
      ) : null}
      <ProgressDialog
        open={longRunningAuthoringTitle !== null}
        eyebrow={test.activity.title}
        title={longRunningAuthoringTitle ?? "Processing Test"}
        progressLabel={longRunningAuthoringTitle ?? "Test operation progress"}
      />
    </div>
  );
}

function TestStudentRuntime({
  activity,
  activityRouteCourseId,
  groupId,
  locale,
  onSubmitted,
  studentViewMode = "attempt",
  onNewAttemptAvailabilityChange,
  onPreviousSubmissionsAvailabilityChange,
  renderStudentItem,
  isItemAnswered,
  studentPreview,
  t = (key) => key
}: Props & { groupId: string }) {
  const courseId = activityRouteCourseId ?? "";
  const notifications = useNotifications();
  const [runtime, setRuntime] = useState<CourseTestRuntime | null>(null);
  const [selection, setSelection] = useState<{ page: number; element: string | null }>({ page: 0, element: null });
  const [furthestVisitedPage, setFurthestVisitedPage] = useState(0);
  const nextFocus = useRef<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [longRunningStudentAction, setLongRunningStudentAction] = useState<"start" | "submit" | null>(null);
  const [pendingSaveCount, setPendingSaveCount] = useState(0);
  const [showStartConfirmation, setShowStartConfirmation] = useState(false);
  const [showSubmitConfirmation, setShowSubmitConfirmation] = useState(false);
  const [reviewAnswers, setReviewAnswers] = useState<Record<string, boolean> | null>(null);
  const reviewHeadingRef = useRef<HTMLHeadingElement>(null);
  const remainingSeconds = useServerCountdown(runtime?.timing);
  const [autoSubmitRetry, setAutoSubmitRetry] = useState(0);
  const autoSubmitRetryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [sessionId] = useState(() => globalThis.crypto?.randomUUID?.() ?? `test-session-${Date.now()}-${Math.random()}`);
  const autoSubmittedAttemptRef = useRef<string | null>(null);
  const saveQueueRef = useRef<Promise<void>>(Promise.resolve());
  const runtimeRef = useRef(runtime);
  runtimeRef.current = runtime;

  const applyRuntime = useCallback((nextRuntime: CourseTestRuntime) => {
    setRuntime(nextRuntime);
    onNewAttemptAvailabilityChange?.(
      Boolean(nextRuntime.attempt?.lifecycle === "started" && !nextRuntime.resume.blocked) || nextRuntime.availability.canStart
    );
    onPreviousSubmissionsAvailabilityChange?.(nextRuntime.hasPreviousSubmissions);
  }, [onNewAttemptAvailabilityChange, onPreviousSubmissionsAvailabilityChange]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    (studentPreview
      ? api.studentPreviewTestRuntime(courseId, groupId, activity.id)
      : api.testRuntime(courseId, groupId, activity.id, studentViewMode, sessionId))
      .then((result) => {
        if (!cancelled) applyRuntime(result.runtime);
      })
      .catch((reason) => {
        if (!cancelled) notifications.error(reason instanceof Error ? reason.message : t("courseDetail.testLoadError"));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, [activity.id, applyRuntime, courseId, groupId, notifications, sessionId, studentPreview, studentViewMode]);

  useEffect(() => {
    if (studentPreview) return;
    let cancelled = false;
    let refreshing = false;
    async function refreshPolicy() {
      if (refreshing) return;
      refreshing = true;
      try {
        await saveQueueRef.current;
        const { runtime: next } = await api.testRuntime(courseId, groupId, activity.id, studentViewMode, sessionId);
        if (cancelled) return;
        await saveQueueRef.current;
        const previous = runtimeRef.current;
        if (JSON.stringify(previous?.test.settings.layout) !== JSON.stringify(next.test.settings.layout) ||
          JSON.stringify(previous?.test.items.map((item) => [item.id, item.activity.config, item.activity.description])) !==
          JSON.stringify(next.test.items.map((item) => [item.id, item.activity.config, item.activity.description]))) {
          setReviewAnswers(null);
          setShowSubmitConfirmation(false);
        }
        // Keep unchanged children mounted; changed content reloads its persisted response.
        setRuntime((current) => current && current.attempt?.id === next.attempt?.id && current.attempt?.lifecycle === next.attempt?.lifecycle ? {
          ...current, test: { ...next.test, items: next.test.items.map((item) => {
            const previous = current.test.items.find((candidate) => candidate.id === item.id);
            return previous && JSON.stringify(previous.activity) === JSON.stringify(item.activity) && previous.pointsPossible === item.pointsPossible
              ? previous : item;
          }) },
          timing: next.timing, availability: next.availability, resume: next.resume
        } : next);
        onNewAttemptAvailabilityChange?.(next.attempt?.lifecycle === "started" || next.availability.canStart);
        onPreviousSubmissionsAvailabilityChange?.(next.hasPreviousSubmissions);
      } catch { /* Access changes are handled by the assigned activity host. */ }
      finally { refreshing = false; }
    }
    const interval = window.setInterval(() => void refreshPolicy(), 20_000);
    window.addEventListener("focus", refreshPolicy);
    return () => { cancelled = true; window.clearInterval(interval); window.removeEventListener("focus", refreshPolicy); };
  }, [activity.id, courseId, groupId, sessionId, studentPreview, studentViewMode, onNewAttemptAvailabilityChange, onPreviousSubmissionsAvailabilityChange]);

  useEffect(() => () => {
    if (autoSubmitRetryTimer.current) clearTimeout(autoSubmitRetryTimer.current);
  }, []);

  function retryAutomaticSubmission() {
    if (autoSubmitRetryTimer.current) clearTimeout(autoSubmitRetryTimer.current);
    autoSubmitRetryTimer.current = setTimeout(() => {
      autoSubmittedAttemptRef.current = null;
      setAutoSubmitRetry((value) => value + 1);
    }, 20_000);
  }

  useEffect(() => {
    setSelection({ page: 0, element: null });
    setFurthestVisitedPage(0);
    setPendingSaveCount(0);
    setReviewAnswers(null);
    setShowSubmitConfirmation(false);
  }, [runtime?.attempt?.id, studentViewMode]);

  useEffect(() => {
    if (reviewAnswers) {
      reviewHeadingRef.current?.focus();
      reviewHeadingRef.current?.scrollIntoView({ block: "start" });
    }
  }, [reviewAnswers]);

  const runtimeItems = runtime?.test.items;
  const layout = runtime?.test.settings.layout;
  const pages = useMemo(() => layout ? testLayoutPages(layout) :
    (runtimeItems ?? []).map((item) => [{ kind: "question" as const, testItemId: item.id }]), [layout, runtimeItems]);
  const navigationSteps = useMemo(() => {
    const numbers = new Intl.NumberFormat(locale);
    const plurals = new Intl.PluralRules(locale);
    return pages.map((entries, index) => {
      const questionCount = entries.filter(element => element.kind === "question").length;
      const singular = plurals.select(questionCount) === "one";
      const page = numbers.format(index + 1);
      const count = numbers.format(questionCount);
      return {
        key: testElementKey(entries[0]), page,
        summary: t(singular ? "courseDetail.testPageOneQuestionShort" : "courseDetail.testPageQuestionsShort", { count }),
        label: t(singular ? "courseDetail.testPageOneQuestionLabel" : "courseDetail.testPageQuestionsLabel", { page, count })
      };
    });
  }, [locale, pages, t]);
  // Anchor navigation to a stable element so a live layout edit can move the
  // current question to a new page without switching the learner to another one.
  const anchoredPage = pages.findIndex((page) => page.some((element) => testElementKey(element) === selection.element));
  const pageIndex = anchoredPage < 0 ? Math.min(selection.page, Math.max(0, pages.length - 1)) : anchoredPage;
  const page = pages[pageIndex] ?? [];
  const activeElement = page.find((element) => testElementKey(element) === selection.element) ?? page[0];
  const usesPageLabels = pages.some((entries) => entries.length !== 1 || entries[0].kind !== "question");
  const questionById = useMemo(() => new Map(runtimeItems?.map((item, index) => [item.id, {
    item, number: index + 1, contentKey: JSON.stringify([item.activity.config, item.activity.description])
  }])), [runtimeItems]);
  const firstElementKey = activeElement && testElementKey(activeElement);
  useEffect(() => {
    if (runtime?.attempt && firstElementKey && !selection.element) setSelection({ page: pageIndex, element: firstElementKey });
  }, [runtime?.attempt, firstElementKey, selection.element, pageIndex]);

  useLayoutEffect(() => {
    if (!nextFocus.current || reviewAnswers) return;
    const target = document.getElementById(nextFocus.current);
    nextFocus.current = null;
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: "start" });
  }, [pageIndex, reviewAnswers, selection]);

  function goToPage(index: number, element = pages[index]?.[0]) {
    if (!element) return;
    const key = testElementKey(element);
    nextFocus.current = `test-element-${key}`;
    setSelection({ page: index, element: key });
    setFurthestVisitedPage((current) => Math.max(current, index));
    setReviewAnswers(null);
  }

  function selectElement(element: TestLayoutContentElement) {
    const key = testElementKey(element);
    if (selection.element !== key) setSelection({ page: pageIndex, element: key });
  }
  const messageItemRef = useActivityMessagingStatus()?.activeTestItem;
  const messageItemId = !studentPreview && studentViewMode === "attempt" && runtime?.attempt?.lifecycle === "started"
    && !runtime.resume.blocked && reviewAnswers === null && activeElement?.kind === "question" ? activeElement.testItemId : undefined;
  const messageAttemptId = runtime?.attempt?.id;
  useLayoutEffect(() => {
    if (!messageItemRef) return;
    const context = messageItemId && messageAttemptId ? { testActivityId: activity.id, parentAttemptId: messageAttemptId, testItemId: messageItemId } : null;
    messageItemRef.current = context;
    return () => { if (messageItemRef.current === context) messageItemRef.current = null; };
  }, [activity.id, messageAttemptId, messageItemId, messageItemRef]);

  const waitForSaves = useCallback(() => saveQueueRef.current, []);
  const queueSave = useCallback(async (write: () => Promise<unknown>) => {
    setPendingSaveCount((count) => count + 1);
    const operation = saveQueueRef.current.then(write);
    saveQueueRef.current = operation.then(() => undefined, () => undefined);
    try {
      await operation;
    } finally {
      setPendingSaveCount((count) => Math.max(0, count - 1));
    }
  }, []);

  async function startTest() {
    setBusy(true);
    setLongRunningStudentAction("start");
    try {
      if (studentPreview && runtime) {
        const startedAt = new Date().toISOString();
        const expiresAt = runtime.timing.timeLimitMinutes
          ? new Date(Date.now() + runtime.timing.timeLimitMinutes * 60_000).toISOString()
          : null;
        applyRuntime({
          ...runtime,
          attempt: { id: `student-preview-${studentPreview.sessionId}`, attemptNumber: 1, lifecycle: "started", startedAt, submittedAt: null, gradedAt: null },
          timing: { ...runtime.timing, expiresAt, remainingSeconds: runtime.timing.timeLimitMinutes ? runtime.timing.timeLimitMinutes * 60 : null, isExpired: false }
        });
        setShowStartConfirmation(false);
        notifications.success(t("courseDetail.testStarted"));
        return;
      }
      const result = await api.startTestAttempt(courseId, groupId, activity.id, sessionId);
      applyRuntime(result.runtime);
      setShowStartConfirmation(false);
      notifications.success(t("courseDetail.testStarted"));
    } catch (reason) {
      if (!isActivityContentClosedError(reason)) notifications.error(reason instanceof Error ? reason.message : t("courseDetail.testStartError"));
    } finally {
      setBusy(false);
      setLongRunningStudentAction(null);
    }
  }

  async function openSubmissionReview() {
    if (busy || !runtime?.attempt || runtime.attempt.lifecycle !== "started") return;
    setBusy(true);
    try {
      await saveQueueRef.current;
      // Read persisted answers after the save queue drains, without grading or
      // replacing a mounted editor's state during ordinary policy polling.
      const latest = studentPreview ? runtime : (await api.testRuntime(courseId, groupId, activity.id, studentViewMode, sessionId)).runtime;
      const answers = await Promise.all(latest.test.items.map(async (item) => {
        const state = studentPreview ? await createStudentPreviewStateHost<Record<string, unknown>>({
          courseId, groupId, activityId: `${activity.id}:test-item:${item.id}`, sessionId: studentPreview.sessionId
        }).load() : item.itemAttempt?.state ?? null;
        return [item.id, isItemAnswered?.(item, state) ?? false] as const;
      }));
      applyRuntime(latest);
      setReviewAnswers(Object.fromEntries(answers));
    } catch (reason) {
      if (!isActivityContentClosedError(reason)) notifications.error(reason instanceof Error ? reason.message : t("courseDetail.testReviewLoadError"));
    } finally {
      setBusy(false);
    }
  }

  function returnToActivity(testItemId: string) {
    const target = pages.findIndex((entries) => entries.some((element) => element.kind === "question" && element.testItemId === testItemId));
    if (target >= 0) goToPage(target, { kind: "question", testItemId });
  }

  async function finishTest(onlyIfExpired = false) {
    if (busy || !runtime?.attempt || runtime.attempt.lifecycle !== "started") return;
    if (pendingSaveCount > 0) {
      notifications.error(t("courseDetail.testWaitForSave"));
      return;
    }
    setBusy(true);
    setLongRunningStudentAction("submit");
    try {
      if (studentPreview) {
        await Promise.all(runtime.test.items.map(async (item) => {
          const stateHost = createStudentPreviewStateHost<Record<string, unknown>>({
            courseId,
            groupId,
            activityId: `${activity.id}:test-item:${item.id}`,
            sessionId: studentPreview.sessionId
          });
          const state = await stateHost.load();
          if (state) {
            await api.executeStudentPreviewTestItemAction(courseId, groupId, activity.id, item.id, "submit", state);
          }
        }));
        const submittedAt = new Date().toISOString();
        applyRuntime({
          ...runtime,
          attempt: { ...runtime.attempt, lifecycle: "submitted", submittedAt },
          timing: { ...runtime.timing, expiresAt: null, remainingSeconds: null, isExpired: false }
        });
        setShowSubmitConfirmation(false);
        setReviewAnswers(null);
        notifications.success(t("courseDetail.testSubmitted"));
        onSubmitted?.();
        return;
      }
      const result = await api.submitTestAttempt(courseId, groupId, activity.id, runtime.attempt.id, sessionId, onlyIfExpired);
      applyRuntime(result.runtime);
      if (result.runtime.attempt?.lifecycle === "started") {
        // A live extension or another submission can defer this request. Never
        // retry in the render loop, even if the local countdown is still zero.
        retryAutomaticSubmission();
        return;
      }
      setShowSubmitConfirmation(false);
      setReviewAnswers(null);
      notifications.success(t("courseDetail.testSubmitted"));
      onSubmitted?.();
    } catch (reason) {
      if (!isActivityContentClosedError(reason)) notifications.error(reason instanceof Error ? reason.message : t("courseDetail.testSubmitError"));
      if (autoSubmittedAttemptRef.current === runtime.attempt.id) retryAutomaticSubmission();
    } finally {
      setBusy(false);
      setLongRunningStudentAction(null);
    }
  }

  useEffect(() => {
    if (shouldAutoSubmitTestAttempt({
      attemptId: runtime?.attempt?.id,
      lifecycle: runtime?.attempt?.lifecycle,
      remainingSeconds,
      resumeBlocked: runtime?.resume.blocked ?? false,
      pendingSaveCount,
      busy,
      autoSubmittedAttemptId: autoSubmittedAttemptRef.current
    })) {
      if (!runtime?.attempt) return;
      autoSubmittedAttemptRef.current = runtime.attempt.id;
      notifications.info(t(runtime.resume.blocked
        ? "courseDetail.testResumeDisabledSubmitting"
        : "courseDetail.testTimeExpiredSubmitting"));
      void finishTest(!runtime.resume.blocked);
    }
  }, [autoSubmitRetry, busy, pendingSaveCount, remainingSeconds, runtime?.attempt?.id, runtime?.attempt?.lifecycle, runtime?.resume.blocked, t]);

  if (loading || !runtime) {
    return <section className="section"><p className="muted" role="status">{t("courseDetail.testLoading")}</p></section>;
  }

  const attemptStarted = runtime.attempt?.lifecycle === "started" && !runtime.resume.blocked;
  const testPath = `/courses/${courseId}/groups/${groupId}/${studentPreview ? "student-preview/activities" : "activities/assigned"}/${activity.id}/test`;
  const fileSearch = studentPreview ? "" : `?${new URLSearchParams({ view: studentViewMode, sessionId })}`;
  const totalPoints = runtime.test.items.reduce((total, item) => total + item.pointsPossible, 0);
  const isReadOnly = !attemptStarted;
  const reviewing = reviewAnswers !== null && attemptStarted;
  const countdownTone = remainingSeconds === null
    ? null
    : getTestCountdownTone(remainingSeconds, runtime.timing.timeLimitMinutes);

  if (!runtime.attempt) {
    const unavailableMessageKey = testAvailabilityMessageKey(runtime.availability.reason);
    return (
      <section className="section stack">
        <div>
          <p className="eyebrow">{t("courseDetail.testSummative")}</p>
          <h2>{runtime.test.activity.title}</h2>
        </div>
        <MarkdownRenderer markdown={runtime.test.activity.description} />
        <div className="inline-panel stack stack-tight">
          <strong>{t("courseDetail.testActivityCount", { count: runtime.test.items.length })}</strong>
          {runtime.test.settings.timeLimitMinutes ? <span className="muted">{t("courseDetail.testTimeLimit", { count: runtime.test.settings.timeLimitMinutes })}</span> : null}
          <span className="muted">{t(runtime.test.settings.navigationMode === "sequential" ? "courseDetail.testNavigationSequential" : "courseDetail.testNavigationFree")}</span>
        </div>
        <button className="button" disabled={busy || !runtime.availability.canStart} type="button" onClick={() => setShowStartConfirmation(true)}>
          <AppIcon name="run" />
          {t("courseDetail.testStart")}
        </button>
        {!runtime.availability.canStart ? (
          <div className="inline-panel stack stack-tight" role="status">
            <strong>{t("courseDetail.testUnavailableTitle")}</strong>
            <p className="muted">{t(unavailableMessageKey)}</p>
          </div>
        ) : null}
        <ConfirmationDialog
          open={showStartConfirmation}
          eyebrow={t("courseDetail.testStart")}
          title={t("courseDetail.testStartConfirmTitle")}
          message={runtime.test.settings.timeLimitMinutes
            ? t("courseDetail.testTimerStarts", { count: runtime.test.settings.timeLimitMinutes })
            : t("courseDetail.testAttemptBegins")}
          confirmLabel={busy ? t("courseDetail.testStarting") : t("courseDetail.testStart")}
          cancelLabel={t("courseDetail.testNotYet")}
          isConfirming={busy}
          onCancel={() => setShowStartConfirmation(false)}
          onConfirm={startTest}
        />
        <ProgressDialog
          open={longRunningStudentAction === "start"}
          eyebrow={runtime.test.activity.title}
          title={t("courseDetail.testStarting")}
          progressLabel={t("common.operationProgress")}
        />
      </section>
    );
  }

  return (
    <MonacoModelScope key={`${runtime.attempt.id}:${runtime.attempt.lifecycle}:${studentViewMode}`}>
    <div className="stack">
      {attemptStarted && remainingSeconds !== null && countdownTone ? (
        <ActivityLiveControlPortal>
          <div
            aria-label={t("courseDetail.testTimeRemaining", { time: formatRemainingTime(remainingSeconds) })}
            aria-live="off"
            className={`test-countdown test-countdown--${countdownTone}`}
            role="timer"
          >
            {t("courseDetail.testTimeRemaining", { time: formatRemainingTime(remainingSeconds) })}
          </div>
        </ActivityLiveControlPortal>
      ) : null}
      {reviewing ? (
        <section className="section stack test-submission-review" aria-labelledby="test-submission-review-heading">
          <div>
            <p className="eyebrow">{runtime.test.activity.title}</p>
            <h2 id="test-submission-review-heading" ref={reviewHeadingRef} tabIndex={-1}>{t("courseDetail.testReviewTitle")}</h2>
            <p className="muted">{t("courseDetail.testReviewDescription")}</p>
          </div>
          <p className="test-review-summary">{t("courseDetail.testReviewCount", {
            answered: runtime.test.items.filter((item) => reviewAnswers[item.id]).length,
            total: runtime.test.items.length
          })}</p>
          <ol className="test-review-list">
            {runtime.test.items.map((item, index) => (
              <li className="test-review-item" key={item.id}>
                <span className="test-review-number" aria-hidden="true">{index + 1}</span>
                <div className="test-review-title stack stack-tight">
                  <strong>{item.activity.title}</strong>
                  <TestItemWeight points={item.pointsPossible} totalPoints={totalPoints} locale={locale} />
                </div>
                <span className={`metadata-badge${reviewAnswers[item.id] ? "" : " is-warning"}`}>
                  {t(reviewAnswers[item.id] ? "courseDetail.testAnswered" : "courseDetail.testNotAnswered")}
                </span>
                <button className="button secondary" disabled={busy} type="button" onClick={() => returnToActivity(item.id)}
                  aria-label={t("courseDetail.testReviewExercise", { title: item.activity.title })}>
                  <AppIcon name="review" />
                  {t("courseDetail.testReviewAction")}
                </button>
              </li>
            ))}
          </ol>
          <div className="section-actions">
            <button className="button secondary" disabled={busy} type="button" onClick={() => goToPage(pageIndex, activeElement)}>
              <AppIcon name="back" />
              {t("courseDetail.testBackToAnswers")}
            </button>
            <button className="button" disabled={busy || pendingSaveCount > 0} type="button" onClick={() => setShowSubmitConfirmation(true)}>
              <AppIcon name="submit" />
              {t("courseDetail.testSubmitForGrading")}
            </button>
          </div>
        </section>
      ) : (
        <>
          <section className="section stack">
            <div>
              <p className="eyebrow">{isReadOnly ? t("courseDetail.testSubmittedLabel") : t("courseDetail.testAttemptNumber", { number: runtime.attempt.attemptNumber })}</p>
              <h2>{runtime.test.activity.title}</h2>
            </div>
            <MarkdownRenderer markdown={runtime.test.activity.description} />
            <div className="inline-panel">
              <strong>{t(usesPageLabels ? "courseDetail.testPagePosition" : "courseDetail.testActivityPosition", { current: Math.min(pageIndex + 1, pages.length), total: pages.length })}</strong>
            </div>
            <nav className="section-actions" aria-label={t("courseDetail.testPagesLabel")}>
              {navigationSteps.map((step, index) => {
                const sequentiallyLocked = runtime.test.settings.navigationMode === "sequential" && index > Math.max(pageIndex, furthestVisitedPage);
                return (
                  <button
                    aria-current={pageIndex === index ? "step" : undefined}
                    aria-label={step.label}
                    title={step.label}
                    className="button test-activity-step test-page-step"
                    disabled={sequentiallyLocked || busy || pendingSaveCount > 0}
                    key={step.key}
                    type="button"
                    onClick={() => goToPage(index)}
                  >
                    <span>{step.page}</span>
                    <small>{step.summary}</small>
                  </button>
                );
              })}
            </nav>
          </section>

          {page.map((element) => {
            const key = testElementKey(element);
            const question = element.kind === "question" ? questionById.get(element.testItemId) : null;
            return (
              <section className="section stack" key={key} id={`test-element-${key}`} tabIndex={-1}
                onFocusCapture={() => selectElement(element)} onPointerDownCapture={() => selectElement(element)}>
                {runtime.resume.blocked ? <p className="muted">{t("courseDetail.testResumeDisabledSubmitting")}</p> :
                  element.kind === "material" ? (
                    <TestRuntimeMaterial material={element} testPath={testPath} search={fileSearch} t={t} />
                  ) : question ? (
                    <>
                      <div>
                        <p className="eyebrow">{t("courseDetail.testActivityPosition", { current: question.number, total: runtime.test.items.length })}</p>
                        <div className="row row-between">
                          <h2>{question.item.activity.title}</h2>
                          <TestItemWeight points={question.item.pointsPossible} totalPoints={totalPoints} locale={locale} />
                        </div>
                      </div>
                      <TestPageQuestion
                        key={question.contentKey}
                        courseId={courseId} groupId={groupId} activityId={activity.id}
                        sessionId={sessionId} previewSessionId={studentPreview?.sessionId}
                        runtime={runtime} item={question.item} disabled={isReadOnly} renderStudentItem={renderStudentItem}
                        waitForSaves={waitForSaves} queueSave={queueSave} unavailableLabel={t("courseDetail.testRendererUnavailable")}
                      />
                    </>
                  ) : null}
              </section>
            );
          })}

          <section className="section section-actions">
            <button className="button secondary" disabled={pageIndex === 0 || busy || pendingSaveCount > 0} type="button" onClick={() => goToPage(pageIndex - 1)}>
              <AppIcon name="back" />
              {t(usesPageLabels ? "courseDetail.testPreviousPage" : "courseDetail.testPreviousActivity")}
            </button>
            {pageIndex < pages.length - 1 ? <button
              className="button secondary"
              disabled={busy || pendingSaveCount > 0}
              type="button"
              onClick={() => goToPage(pageIndex + 1)}
            >
              <AppIcon name="next" />
              {t(usesPageLabels ? "courseDetail.testNextPage" : "courseDetail.testNextActivity")}
            </button> : null}
            {attemptStarted && pageIndex === pages.length - 1 ? (
              <button className="button" disabled={busy || pendingSaveCount > 0} type="button" onClick={() => void openSubmissionReview()}>
                <AppIcon name="submit" />
                {pendingSaveCount > 0 ? t("courseDetail.testSavingAnswers") : t("courseDetail.testSubmit")}
              </button>
            ) : null}
          </section>
        </>
      )}
      <ConfirmationDialog
        open={showSubmitConfirmation}
        eyebrow={t("courseDetail.testSubmitForGrading")}
        title={t("courseDetail.testSubmitConfirmTitle")}
        message={t("courseDetail.testSubmitConfirmMessage")}
        confirmLabel={busy ? t("courseDetail.testSubmitting") : t("courseDetail.testSubmitForGrading")}
        cancelLabel={t("courseDetail.testKeepWorking")}
        isConfirming={busy}
        onCancel={() => setShowSubmitConfirmation(false)}
        onConfirm={finishTest}
      />
      <ProgressDialog
        open={longRunningStudentAction === "submit"}
        eyebrow={runtime.test.activity.title}
        title={t("courseDetail.testSubmitting")}
        progressLabel={t("common.operationProgress")}
      />
    </div>
    </MonacoModelScope>
  );
}

function testElementKey(element: TestLayoutContentElement) {
  return element.kind === "question" ? `question-${element.testItemId}` : `material-${element.id}`;
}

function TestPageQuestion({
  courseId, groupId, activityId, sessionId, previewSessionId, item, runtime, renderStudentItem, disabled,
  waitForSaves, queueSave, unavailableLabel
}: {
  courseId: string; groupId: string; activityId: string; sessionId: string; previewSessionId?: string;
  item: CourseTestRuntimeItem; runtime: CourseTestRuntime; renderStudentItem: Props["renderStudentItem"]; disabled: boolean;
  waitForSaves: () => Promise<void>; queueSave: (write: () => Promise<unknown>) => Promise<void>; unavailableLabel: string;
}) {
  const parentAttemptId = runtime.attempt?.id;
  const executionHost = useMemo<ActivityExecutionStateHost<Record<string, unknown>> | null>(() => {
    if (!parentAttemptId) return null;
    if (previewSessionId) {
      const stateHost = createStudentPreviewStateHost<Record<string, unknown>>({
        courseId,
        groupId,
        activityId: `${activityId}:test-item:${item.id}`,
        sessionId: previewSessionId
      });
      return {
        ...stateHost,
        executeAction: <TResult,>(action: string, payload: unknown) => api.executeStudentPreviewTestItemAction<TResult>(
          courseId,
          groupId,
          activityId,
          item.id,
          action,
          payload
        )
      };
    }
    const testItemId = item.id;
    return {
      context: {
        kind: "test_item",
        parentAttemptId,
        testItemId,
        testItemAttemptId: item.itemAttempt?.id ?? null
      },
      load: async () => {
        await waitForSaves();
        return (await api.testItemAttempt(courseId, groupId, activityId, testItemId, parentAttemptId, sessionId)).itemAttempt?.state ?? null;
      },
      save: async (state) => {
        await queueSave(() => api.saveTestItemState(courseId, groupId, activityId, testItemId, parentAttemptId, state, sessionId, item.activity.config));
        return state;
      },
      executeAction: async <TResult,>(action: string, payload: unknown) => {
        return api.executeTestItemAction<TResult>(
          courseId,
          groupId,
          activityId,
          testItemId,
          parentAttemptId,
          sessionId,
          action,
          payload
        );
      }
    };
  }, [activityId, courseId, groupId, parentAttemptId, item.id, item.activity.config, item.itemAttempt?.id, sessionId, previewSessionId, waitForSaves, queueSave]);

  if (!renderStudentItem || !executionHost) return <p className="error">{unavailableLabel}</p>;
  return <MonacoModelGroup id={item.id}>{renderStudentItem({ runtime, item, disabled, executionHost })}</MonacoModelGroup>;
}

function testAvailabilityMessageKey(reason: string | null) {
  switch (reason) {
    case "GRADES_RELEASED":
      return "courseDetail.testUnavailableGradesReleased";
    case "ATTEMPT_DUE_DATE_PASSED":
      return "courseDetail.testUnavailableDueDatePassed";
    case "ATTEMPT_LIMIT_REACHED":
      return "courseDetail.testUnavailableAttemptLimitReached";
    default:
      return "courseDetail.testUnavailableGeneric";
  }
}
