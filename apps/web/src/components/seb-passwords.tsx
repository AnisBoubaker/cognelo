"use client";

import { DialogHeader, ProgressDialog, useBodyScrollLock, useDialogs, useNotifications } from "@cognelo/activity-ui";
import { useEffect, useId, useRef, useState } from "react";
import { api, ApiError, type Course, type CourseGradebookRow } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { AppIcon } from "./app-icon";

export function canManageSebPasswords(course: Course | null, activityId: string, groupId?: string) {
  const activity = course?.activities?.find(item => item.id === activityId);
  const policy = activity?.sebQuitPolicy;
  return Boolean(policy?.enabled && policy.individualLength && (
    course?.permissions?.canReleaseGrades ||
    course?.permissions?.sectionRoles.some(role => role.role === "teacher" && (!groupId || role.groupId === groupId))
  ));
}

export function useSebPasswordDownload(courseId: string) {
  const { t, locale } = useI18n();
  const notifications = useNotifications();
  const current = useRef<AbortController | null>(null);
  const [running, setRunning] = useState(false);
  useEffect(() => () => { current.current?.abort(); }, [courseId]);

  async function download(activityId: string, groupId?: string) {
    if (current.current) return;
    const controller = new AbortController();
    current.current = controller;
    setRunning(true);
    try {
      const blob = await api.downloadSebPasswords(courseId, activityId, groupId, locale, controller.signal);
      controller.signal.throwIfAborted();
      const link = document.createElement("a");
      const url = URL.createObjectURL(blob);
      link.href = url;
      link.download = "seb-quit-passwords.pdf";
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (error) {
      if (!controller.signal.aborted) {
        notifications.error(t(error instanceof ApiError && error.code === "SEB_QUIT_EMPTY" ? "sebExit.empty" : "sebExit.downloadError"));
      }
    } finally {
      if (current.current === controller) {
        current.current = null;
        setRunning(false);
      }
    }
  }
  return {
    download,
    progress: <ProgressDialog open={running} title={t("sebExit.download")} message={t("sebExit.preparing")}
      progressLabel={t("common.operationProgress")} cancelLabel={t("common.cancel")} onCancel={() => current.current?.abort()} />
  };
}

export function SebPasswordDialog({ courseId, activityId, student, onClose }: {
  courseId: string;
  activityId: string;
  student: CourseGradebookRow;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const id = useId();
  const dialogs = useDialogs();
  const notifications = useNotifications();
  const [current, setCurrent] = useState<{ password: string; revision: string } | null>(null);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useBodyScrollLock(true);
  useEffect(() => {
    const controller = new AbortController();
    api.sebStudentPassword(courseId, activityId, student.participantId, controller.signal)
      .then(result => { if (!controller.signal.aborted) setCurrent(result); })
      .catch(() => { if (!controller.signal.aborted) setError(t("sebExit.loadError")); });
    return () => controller.abort();
  }, [courseId, activityId, student.participantId, t]);

  async function change(password?: string) {
    if (!current || busy) return;
    if (!await dialogs.confirm({ message: t("sebExit.confirm", { student: student.participantName }) })) return;
    setBusy(true);
    setError("");
    try {
      const next = await api.changeSebStudentPassword(courseId, activityId, {
        participantId: student.participantId, revision: current.revision, password
      });
      setCurrent(next);
      setValue("");
      notifications.success(t("sebExit.changed"));
    } catch (failure) {
      const duplicate = failure instanceof ApiError && failure.code === "SEB_QUIT_DUPLICATE";
      setError(t(duplicate ? "sebExit.duplicate" : "sebExit.stale"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="dialog-backdrop" role="presentation">
      <section className="dialog-panel stack" role="dialog" aria-modal="true" aria-labelledby={id}>
        <DialogHeader onClose={onClose} closeDisabled={busy} closeLabel={t("common.close")}>
          <h2 id={id}>{t("sebExit.change")}</h2>
          <p className="muted">{student.participantName} · {student.groupTitle}</p>
        </DialogHeader>
        {current ? (
          <>
            <div className="preview-panel">
              <p>{t("sebExit.current")}</p>
              <code className="seb-current-password" dir="ltr" translate="no">{current.password}</code>
            </div>
            <p className="muted">{t("sebExit.nextLaunch")}</p>
            <label className="field">{t("sebExit.newPassword")}
              <input value={value} onChange={event => setValue(event.target.value)} disabled={busy}
                autoComplete="new-password" type="password" maxLength={128} />
            </label>
            <div className="dialog-actions">
              <button type="button" onClick={() => void change()} disabled={busy}>
                <AppIcon name="refresh" /> {t("sebExit.regenerate")}
              </button>
              <button type="button" onClick={() => void change(value)} disabled={busy || !value.trim() || value === current.password}>
                <AppIcon name="save" /> {t("common.save")}
              </button>
            </div>
          </>
        ) : !error ? <p>{t("common.loading")}</p> : null}
        {error ? <p className="error" role="alert">{error}</p> : null}
      </section>
    </div>
  );
}
