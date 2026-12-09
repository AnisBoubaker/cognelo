"use client";

import { ProgressDialog, useNotifications } from "@cognelo/activity-ui";
import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { AppIcon } from "./app-icon";

type ReportTarget = { courseId: string; groupId: string; activityId: string; participantId?: string; attemptId?: string; submissionId?: string };

export function useGradingReportDownload() {
  const { locale, t } = useI18n();
  const notifications = useNotifications();
  const current = useRef<AbortController | null>(null);
  const [running, setRunning] = useState(false);
  useEffect(() => () => { current.current?.abort(); current.current = null; }, []);

  async function download({ courseId, groupId, activityId, ...selection }: ReportTarget) {
    if (current.current) return;
    const controller = new AbortController();
    current.current = controller;
    setRunning(true);
    try {
      const file = await api.downloadGradingReport(courseId, groupId, activityId, { ...selection, locale }, controller.signal);
      if (controller.signal.aborted) return;
      const url = URL.createObjectURL(file.blob), link = document.createElement("a");
      link.href = url;
      link.download = file.fileName;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (error) {
      if (!controller.signal.aborted) notifications.error(error instanceof Error ? error.message : t("gradingReport.failed"));
    } finally {
      if (current.current === controller) { current.current = null; setRunning(false); }
    }
  }

  return { download, running, progress: <ProgressDialog open={running} title={t("gradingReport.preparing")} progressLabel={t("common.operationProgress")}
    cancelLabel={t("common.cancel")} onCancel={() => { current.current?.abort(); }} /> };
}

export function GradingReportDownloadButton({ compact = false, ...target }: ReportTarget & { compact?: boolean }) {
  const { t } = useI18n();
  const { download, running, progress } = useGradingReportDownload();
  const label = t("gradingReport.download");
  return <>
    <button className="secondary" type="button" aria-label={label} title={compact ? label : undefined} disabled={running} onClick={() => void download(target)}>
      <AppIcon name="download" /><span className={compact ? "review-toolbar-label" : undefined}>{label}</span>
    </button>
    {progress}
  </>;
}
