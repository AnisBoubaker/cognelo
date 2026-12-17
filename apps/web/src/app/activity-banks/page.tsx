"use client";
import { ConfirmationDialog, DialogHeader, HelpLabel } from "@cognelo/activity-ui";
import Link from "next/link";
import { type FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { BankAccessDialog } from "@/components/bank-access-dialog";
import { ActionsMenu } from "@/components/actions-menu";
import { AppShell } from "@/components/app-shell";
import { AppIcon } from "@/components/app-icon";
import { CatalogHeader, CatalogResults, matchesCatalogQuery } from "@/components/catalog";
import { api, type ActivityBank, type SubjectOption } from "@/lib/api";
import { useI18n } from "@/lib/i18n";

type BankDraft = { subjectId: string; title: string; description: string };
type DeleteState = { bank: ActivityBank; step: "options" | "confirm-delete"; mode: "move" | "delete"; targetId: string };

function CollaboratorCount({ count }: { count: number }) {
  const { locale, t } = useI18n();
  const number = new Intl.NumberFormat(locale).format(count);
  const label = t(count === 0 ? "bankAccess.private" : count === 1 ? "bankAccess.sharedOne" : "bankAccess.sharedMany", { count: number });
  return (
    <span className={`catalog-bank-count${count === 0 ? " is-private" : ""}`} role="img" aria-label={label} title={label}>
      <AppIcon name="participants" size={15} />{number}
    </span>
  );
}

export default function ActivityBanksPage() {
  const { locale, t } = useI18n();
  const [subjects, setSubjects] = useState<SubjectOption[]>([]);
  const [sharing, setSharing] = useState<ActivityBank | null>(null);
  const [activityBanks, setActivityBanks] = useState<ActivityBank[]>([]);
  const [query, setQuery] = useState("");
  const [subjectFilter, setSubjectFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [editorBank, setEditorBank] = useState<ActivityBank | null | undefined>(undefined);
  const [draft, setDraft] = useState<BankDraft>({ subjectId: "", title: "", description: "" });
  const [deleteState, setDeleteState] = useState<DeleteState | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const loadPage = useCallback(async () => {
    const [subjectsResult, banksResult] = await Promise.all([api.subjectOptions(), api.activityBanks()]);
    setSubjects(subjectsResult.subjects);
    setActivityBanks(banksResult.activityBanks);
  }, []);

  useEffect(() => {
    loadPage()
      .catch((err) => setError(err instanceof Error ? err.message : t("activityBanks.loadError")))
      .finally(() => setLoading(false));
  }, [loadPage, t]);

  const visibleBanks = activityBanks.filter((bank) =>
    (!subjectFilter || bank.subjectId === subjectFilter) &&
    matchesCatalogQuery(query, locale, bank.title, bank.subject?.title, bank.owner?.name || bank.owner?.email)
  );
  const subjectOptions = useMemo(() => {
    const order = new Intl.Collator(locale, { numeric: true, sensitivity: "base" });
    return [...subjects].sort((left, right) => order.compare(left.title, right.title));
  }, [locale, subjects]);

  const moveTargets = useMemo(() => {
    if (!deleteState) return [];
    return activityBanks.filter((bank) => bank.id !== deleteState.bank.id && bank.subjectId === deleteState.bank.subjectId && bank.canCreate);
  }, [activityBanks, deleteState]);

  function openCreate() {
    setError("");
    setDraft({ subjectId: subjectFilter || subjects[0]?.id || "", title: "", description: "" });
    setEditorBank(null);
  }

  function openEdit(bank: ActivityBank) {
    setError("");
    setDraft({ subjectId: bank.subjectId, title: bank.title, description: bank.description });
    setEditorBank(bank);
  }

  async function saveActivityBank(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      if (editorBank) await api.updateActivityBank(editorBank.id, draft);
      else {
        await api.createActivityBank({ ...draft, metadata: {} });
        setQuery("");
      }
      setEditorBank(undefined);
      await loadPage();
    } catch (err) {
      setError(err instanceof Error ? err.message : editorBank ? t("activityBanks.updateError") : t("activityBanks.createError"));
    } finally {
      setSaving(false);
    }
  }

  function openDelete(bank: ActivityBank) {
    const populated = (bank.activities?.length ?? 0) > 0;
    setDeleteState({ bank, step: populated ? "options" : "confirm-delete", mode: populated ? "move" : "delete", targetId: "" });
  }

  async function submitDeleteOptions(event: FormEvent) {
    event.preventDefault();
    if (!deleteState) return;
    if (deleteState.mode === "delete") {
      setDeleteState({ ...deleteState, step: "confirm-delete" });
      return;
    }
    await performDelete({ action: "move", targetActivityBankId: deleteState.targetId });
  }

  async function performDelete(input: { action: "move" | "delete"; targetActivityBankId?: string; force?: boolean }) {
    if (!deleteState) return;
    setSaving(true);
    setError("");
    try {
      await api.deleteActivityBank(deleteState.bank.id, input);
      setDeleteState(null);
      await loadPage();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("activityBanks.deleteError"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <AppShell>
      <main className="page catalog catalog-banks">
        <CatalogHeader title={t("activityBanks.listTitle")} icon="folder" action={
          <button type="button" onClick={openCreate} disabled={loading}><AppIcon name="add" /> {t("activityBanks.addTitle")}</button>
        } />
        {error ? <p className="error" role="alert">{error}</p> : null}

        <CatalogResults
          query={query}
          onQueryChange={setQuery}
          count={visibleBanks.length}
          loading={loading}
          error={error}
          empty={t(subjectFilter ? "activityBanks.emptySubject" : "activityBanks.empty")}
          icon="folder"
          filters={
            <label className="catalog-subject-filter">
              <AppIcon name="filter" size={18} />
              <span className="sr-only">{t("activityBanks.filterSubject")}</span>
              <select value={subjectFilter} disabled={loading} onChange={(event) => setSubjectFilter(event.target.value)}>
                <option value="">{t("activityBanks.allSubjects")}</option>
                {subjectOptions.map((subject) => <option key={subject.id} value={subject.id}>{subject.title}</option>)}
              </select>
              <AppIcon name="chevronDown" size={16} />
            </label>
          }
        >
          {(["mine", "shared", "other"] as const).map(group => {
            const banks = visibleBanks.filter(bank => (bank.isOwner ? "mine" : bank.canManage ? "other" : "shared") === group);
            if (!banks.length) return null;
            return <section key={group} className="bank-list-group" aria-labelledby={`bank-group-${group}`}>
              <h2 id={`bank-group-${group}`}>{t(`bankAccess.${group}`)}</h2>
              <ul className="catalog-list" role="list">
                {banks.map((bank) => (
                  <li className="catalog-row" key={bank.id}>
                    <Link className="catalog-row-link" href={`/activity-banks/${bank.id}`}>
                      <span className="catalog-icon"><AppIcon name="folder" /></span>
                      <span className="catalog-row-identity">
                        <strong className="catalog-row-title">{bank.title}</strong>
                        <span className="catalog-row-subtitle">{bank.subject?.title ?? t("activityBanks.noSubject")}</span>
                      </span>
                      <span className="catalog-row-meta">
                        <span>{t("activityBanks.activityCount", { count: bank.activities?.length ?? 0 })}</span>
                        <span className="catalog-bank-sharing">
                          {bank.owner ? <span className="catalog-bank-owner">{bank.owner.name || bank.owner.email}</span> : null}
                          <CollaboratorCount count={bank.collaboratorCount ?? 0} />
                        </span>
                      </span>
                      <span className="catalog-row-arrow"><AppIcon name="next" /></span>
                    </Link>
                    {bank.canManage ? (
                      <ActionsMenu label={t("activityBanks.actions", { title: bank.title })} actions={[
                        { id: "access", label: t("bankAccess.manage"), icon: "participants", onSelect: () => setSharing(bank) },
                        { id: "edit", label: t("common.edit"), icon: "edit", onSelect: () => openEdit(bank) },
                        { id: "delete", label: t("common.remove"), icon: "remove", danger: true, onSelect: () => openDelete(bank) }
                      ]} />
                    ) : <span className="catalog-row-menu-spacer" aria-hidden="true" />}
                  </li>
                ))}
              </ul>
            </section>;
          })}
        </CatalogResults>
        {sharing ? (
          <BankAccessDialog bank={sharing} onClose={() => setSharing(null)}
            onCountChange={collaboratorCount => setActivityBanks(current =>
              current.map(bank => bank.id === sharing.id ? { ...bank, collaboratorCount } : bank)
            )} />
        ) : null}

        {editorBank !== undefined ? (
          <div className="dialog-backdrop" role="presentation"><section aria-modal="true" className="dialog-panel" role="dialog" aria-labelledby="bank-editor-title">
            <DialogHeader className="section-heading" closeLabel={t("common.close")} onClose={() => setEditorBank(undefined)}><div><p className="eyebrow">{t("activityBanks.eyebrow")}</p><h2 id="bank-editor-title">{editorBank ? t("activityBanks.editTitle") : t("activityBanks.addTitle")}</h2></div></DialogHeader>
            <form className="form" onSubmit={saveActivityBank}>
              <div className={`field ${editorBank?.activities?.length ? "field-readonly" : ""}`}><HelpLabel help={editorBank?.activities?.length ? <>{t("activityBanks.subjectLockedHelp")}</> : null}><label htmlFor="bank-subject">{t("activityBanks.subjectLabel")}</label></HelpLabel><select id="bank-subject" value={draft.subjectId} disabled={Boolean(editorBank?.activities?.length)} onChange={(event) => setDraft({ ...draft, subjectId: event.target.value })} required>{subjects.map((subject) => <option key={subject.id} value={subject.id}>{subject.title}</option>)}</select></div>
              <div className="field"><label htmlFor="bank-title">{t("activityBanks.titleLabel")}</label><input id="bank-title" minLength={2} maxLength={160} required value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} /></div>
              <div className="field"><label htmlFor="bank-description">{t("activityBanks.descriptionLabel")}</label><textarea id="bank-description" maxLength={4000} value={draft.description} onChange={(event) => setDraft({ ...draft, description: event.target.value })} /></div>
              <div className="dialog-actions"><button className="secondary" type="button" onClick={() => setEditorBank(undefined)}><AppIcon name="close" /> {t("common.cancel")}</button><button disabled={saving || !draft.subjectId} type="submit"><AppIcon name="save" /> {saving ? t("common.saving") : t("common.save")}</button></div>
            </form>
          </section></div>
        ) : null}

        {deleteState?.step === "options" ? (
          <div className="dialog-backdrop" role="presentation"><section aria-modal="true" className="dialog-panel" role="dialog" aria-labelledby="bank-delete-options-title">
            <DialogHeader closeLabel={t("common.close")} onClose={() => setDeleteState(null)}><p className="eyebrow">{t("activityBanks.deleteEyebrow")}</p><h2 id="bank-delete-options-title">{t("activityBanks.deleteTitle")}</h2></DialogHeader>
            <p>{t("activityBanks.deletePopulatedMessage", { title: deleteState.bank.title, count: deleteState.bank.activities?.length ?? 0 })}</p>
            <form className="form" onSubmit={submitDeleteOptions}>
              <label className="checkbox-row"><input type="radio" name="delete-mode" checked={deleteState.mode === "move"} onChange={() => setDeleteState({ ...deleteState, mode: "move" })} /><span>{t("activityBanks.moveActivities")}</span></label>
              {deleteState.mode === "move" ? <div className="field"><label htmlFor="destination-bank">{t("activityBanks.destinationLabel")}</label><select id="destination-bank" required value={deleteState.targetId} onChange={(event) => setDeleteState({ ...deleteState, targetId: event.target.value })}><option value="">{t("activityBanks.chooseDestination")}</option>{moveTargets.map((bank) => <option key={bank.id} value={bank.id}>{bank.title}</option>)}</select>{!moveTargets.length ? <p className="muted">{t("activityBanks.noMoveTargets")}</p> : null}</div> : null}
              <label className="checkbox-row"><input type="radio" name="delete-mode" checked={deleteState.mode === "delete"} onChange={() => setDeleteState({ ...deleteState, mode: "delete" })} /><span>{t("activityBanks.deleteAllActivities")}</span></label>
              <div className="dialog-actions"><button className="secondary" type="button" onClick={() => setDeleteState(null)}><AppIcon name="close" /> {t("common.cancel")}</button><button disabled={saving || (deleteState.mode === "move" && !deleteState.targetId)} className={deleteState.mode === "delete" ? "danger" : ""} type="submit"><AppIcon name="next" /> {saving ? t("common.saving") : t("activityBanks.continueLabel")}</button></div>
            </form>
          </section></div>
        ) : null}

        <ConfirmationDialog open={deleteState?.step === "confirm-delete"} eyebrow={t("activityBanks.deleteEyebrow")} title={t("activityBanks.deleteTitle")} message={deleteState && (deleteState.bank.activities?.length ?? 0) > 0 ? t("activityBanks.deleteAllConfirm", { title: deleteState.bank.title, count: deleteState.bank.activities?.length ?? 0 }) : t("activityBanks.deleteEmptyConfirm", { title: deleteState?.bank.title ?? "" })} confirmLabel={t("activityBanks.deleteConfirmLabel")} cancelLabel={t("common.cancel")} confirmVariant="danger" isConfirming={saving} onCancel={() => setDeleteState(null)} onConfirm={() => performDelete({ action: "delete", force: Boolean(deleteState?.bank.activities?.length) })} />
      </main>
    </AppShell>
  );
}
