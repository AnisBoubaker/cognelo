"use client";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import type { EvaluationFlagDecisionValue, EvaluationFlagReview } from "@cognelo/contracts";
import { ConfirmationDialog, formatZonedDateTime, useApplicationTime, useBodyScrollLock, useDialogs, useNotifications } from "@cognelo/activity-ui";
import { api, type CourseGradebookRow } from "@/lib/api";
import { evaluationFlagCopy } from "@/lib/evaluation-flag-copy";
import { useI18n } from "@/lib/i18n";

export function EvaluationFlagReviewDialog({ courseId, row, onClose, onSaved }: { courseId: string; row: CourseGradebookRow; onClose: () => void; onSaved: () => Promise<void> }) {
  const { locale } = useI18n(), copy = evaluationFlagCopy(locale), { timeZone } = useApplicationTime();
  const notifications = useNotifications(), dialogs = useDialogs(), id = useId();
  const attemptId = row.evaluationFlagReview!.attemptId;
  const [review, setReview] = useState<EvaluationFlagReview | null>(null), [decision, setDecision] = useState<EvaluationFlagDecisionValue>("automatic");
  const [reason, setReason] = useState(""), [loading, setLoading] = useState(true), [saving, setSaving] = useState(false), [error, setError] = useState("");
  const controller = useRef<AbortController | null>(null), mounted = useRef(true), closing = useRef(false);
  useBodyScrollLock(true);
  const load = useCallback(async (preserveDraft = false) => {
    controller.current?.abort(); const pending = new AbortController(); controller.current = pending;
    setLoading(true); setError("");
    try {
      const result = await api.evaluationFlagReview(courseId, attemptId, pending.signal);
      if (!pending.signal.aborted) { setReview(result.review); if (!preserveDraft) setDecision(result.review.decision?.value ?? (result.review.effectiveFlagged ? "flagged" : "not_flagged")); }
    } catch (error) { if (!pending.signal.aborted) { const message = error instanceof Error ? error.message : copy.failed; setError(message); notifications.error(message); } }
    finally { if (!pending.signal.aborted) setLoading(false); }
  }, [courseId, attemptId, copy.failed, notifications]);
  useEffect(() => { mounted.current = true; void load(); return () => { mounted.current = false; controller.current?.abort(); }; }, [load]);
  async function close() {
    if (saving || closing.current) return;
    closing.current = true;
    try {
      const initial = review?.decision?.value ?? (review?.effectiveFlagged ? "flagged" : "not_flagged");
      if (!reason.trim() && (!review || decision === initial) || await dialogs.confirm({ message: copy.discard, confirmVariant: "danger" })) onClose();
    } finally { closing.current = false; }
  }
  async function save() {
    if (!review || !reason.trim() || loading || saving) return;
    setSaving(true); setError("");
    try { await api.saveEvaluationFlagDecision(courseId, attemptId, { decision, reason, expectedRevision: review.revision }); }
    catch (error) { if (mounted.current) { const message = error instanceof Error ? error.message : copy.saveFailed; setError(message); notifications.error(message); setSaving(false); } return; }
    if (!mounted.current) return;
    onClose(); notifications.success(copy.saved);
    try { await onSaved(); } catch (error) { notifications.error(error instanceof Error ? error.message : copy.failed); }
  }
  return <ConfirmationDialog open title={copy.title} eyebrow={`${row.activityTitle} · ${row.participantName}`} confirmLabel={saving ? copy.saving : copy.save}
    cancelLabel={copy.cancel} confirmIcon="save" isConfirming={saving} confirmDisabled={loading || !review || !reason.trim() || Boolean(error)}
    onConfirm={save} onCancel={() => { void close(); }} message={<div className="stack">
      {loading ? <p>{copy.loading}</p> : review ? <>
        <section className="inline-panel stack stack-tight"><strong>{copy.automatic}: {review.automaticFlagged ? copy.flagged : copy.notFlagged}</strong>
          {review.automaticFlags.map(flag => <p key={flag.reasonCode}>{flag.messages[locale as "en" | "fr" | "zh" | "ar"] ?? flag.messages.en}</p>)}
        </section>
        {review.decision ? <section className="inline-panel stack stack-tight"><strong>{copy.reviewer}: {review.decision.reviewerName ?? copy.unknownReviewer}</strong>
          <span>{formatZonedDateTime(new Date(review.decision.at), timeZone, locale, { dateStyle: "medium", timeStyle: "short" })}</span><p>{review.decision.reason}</p>
        </section> : <p>{copy.unreviewed}</p>}
        <div className="field"><label htmlFor={`${id}-decision`}>{copy.decision}</label><select id={`${id}-decision`} disabled={saving} value={decision} onChange={event => setDecision(event.target.value as EvaluationFlagDecisionValue)}>
          <option value="flagged">{copy.flagged}</option><option value="not_flagged">{copy.notFlagged}</option><option value="automatic">{copy.useAutomatic}</option>
        </select></div>
        <div className="field"><label htmlFor={`${id}-reason`}>{copy.reason}</label><textarea id={`${id}-reason`} rows={4} maxLength={2000} required disabled={saving} value={reason} onChange={event => setReason(event.target.value)} /></div>
      </> : null}
      {error ? <div className="stack" role="alert"><p className="error">{error}</p><button type="button" className="secondary" disabled={saving || loading} onClick={() => void load(true)}>{copy.reload}</button></div> : null}
    </div>} />;
}
