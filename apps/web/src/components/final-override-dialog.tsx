"use client";
import { useEffect, useId, useState } from "react";
import { createPortal } from "react-dom";
import type { FinalOverridePreview } from "@cognelo/contracts";
import { ConfirmationDialog, useBodyScrollLock, useNotifications } from "@cognelo/activity-ui";
import { api, type CourseGradebookRow } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { AppIcon } from "./app-icon";

type Props = { courseId: string; row: CourseGradebookRow; onSaved: () => Promise<void> | void };

export function FinalOverrideButton({ disabled, ...props }: Props & { disabled: boolean }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  return <div className="stack stack-tight">
    <div><button type="button" disabled={disabled} onClick={() => setOpen(true)}><AppIcon name="edit" />{t("finalOverride.edit")}</button></div>
    {disabled && <small className="muted">{t("finalOverride.saveDraft")}</small>}
    {open && <FinalOverrideDialog {...props} onClose={() => setOpen(false)} />}
  </div>;
}

export function FinalOverrideDialog({ courseId, row, onSaved, onClose }: Props & { onClose: () => void }) {
  const { locale, t } = useI18n();
  const notifications = useNotifications(), fieldId = useId();
  const [preview, setPreview] = useState<FinalOverridePreview | null>(null);
  const [mode, setMode] = useState<"override" | "calculated">("override");
  const [score, setScore] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [refresh, setRefresh] = useState(0);
  useBodyScrollLock(true);
  useEffect(() => {
    const controller = new AbortController();
    setPreview(null); setError(""); setMode("override");
    api.finalOverridePreview(courseId, row.gradebookItemId, row.participantId, controller.signal).then(value => {
      if (!controller.signal.aborted) { setPreview(value); setScore(String(value.score)); }
    }).catch(e => { if (!controller.signal.aborted) setError(e.message); });
    return () => controller.abort();
  }, [courseId, row.gradebookItemId, row.participantId, refresh]);

  const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 4 });
  const overrideValid = preview && score.trim() !== "" && Number.isFinite(Number(score)) && Number(score) >= 0 && Number(score) <= preview.maxScore;
  async function save() {
    if (!preview || saving || (mode === "override" ? !overrideValid : preview.calculatedScore === null)) return;
    setSaving(true); setError("");
    try {
      const saved = await api.changeFinalOverride(courseId, row.gradebookItemId, row.participantId,
        mode === "calculated" ? { mode, version: preview.version } : { mode, score: Number(score), version: preview.version });
      notifications.success(t("finalOverride.saved", { name: row.participantName, score: number.format(saved.score) }));
      onClose();
      await onSaved();
    } catch (e) { setError(e instanceof Error ? e.message : t("courseDetail.overrideGradeError")); }
    finally { setSaving(false); }
  }
  return createPortal(<ConfirmationDialog open title={t("finalOverride.edit")} eyebrow={row.participantName}
    cancelLabel={t("common.cancel")} confirmLabel={t("common.save")} confirmIcon="save" isConfirming={saving}
    confirmDisabled={!preview || (mode === "override" ? !overrideValid : preview.calculatedScore === null)} onCancel={onClose} onConfirm={save}
    message={<div className="stack">
      {preview && <><label className="checkbox-row">
        <input name={fieldId} type="radio" checked={mode === "override"} onChange={() => setMode("override")} disabled={saving} />
        {t("finalOverride.manual")}
      </label>
      {mode === "override" && <div className="field"><label htmlFor={fieldId}>{t("courseDetail.finalGrade", { max: number.format(preview.maxScore) })}</label>
        <input id={fieldId} type="number" min={0} max={preview.maxScore} step="any" value={score} disabled={saving} onChange={e => setScore(e.target.value)} /></div>}
      <label className="checkbox-row"><input name={fieldId} type="radio" checked={mode === "calculated"} disabled={saving || preview.calculatedScore === null}
        onChange={() => setMode("calculated")} />{t("finalOverride.restore")}
        {preview.calculatedScore !== null && <strong>{number.format(preview.calculatedScore)} / {number.format(preview.calculatedMax)}</strong>}
      </label>
      <small className="muted">{t(preview.reviewRequired ? "finalOverride.pending" : preview.calculatedScore === null ? "finalOverride.incomplete" : "finalOverride.help")}</small></>}
      {!preview && !error && <p role="status">{t("common.loading")}</p>}
      {error && <div role="alert" className="stack"><span className="error">{error}</span><button type="button" onClick={() => setRefresh(n => n + 1)}><AppIcon name="refresh" />{t("common.retry")}</button></div>}
    </div>} />, document.body);
}
