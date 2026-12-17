"use client";

import { useEffect, useId, useState } from "react";
import { AppDateTime, DialogHeader, useBodyScrollLock, useDialogs, useNotifications } from "@cognelo/activity-ui";
import type { ActivityBankRights } from "@cognelo/contracts";
import { api, ApiError, type ActivityBank, type BankCollaborator, type BankEvent, type BankGrant } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { AppIcon } from "./app-icon";

const readOnly: ActivityBankRights = { canEdit: false, canCreate: false, canDelete: false };
const options = ["canEdit", "canCreate", "canDelete"] as const;

function displayName(person: BankCollaborator) {
  return [person.firstName, person.lastName].filter(Boolean).join(" ") || person.name || person.email;
}

function Identity({ person }: { person: BankCollaborator }) {
  const name = displayName(person);
  return <span className="bank-person">
    <strong>{name}</strong>
    {person.email !== name ? <small className="muted" dir="ltr">{person.email}</small> : null}
  </span>;
}

export function BankAccessDialog({ bank, onClose, onCountChange }: {
  bank: ActivityBank;
  onClose: () => void;
  onCountChange?: (count: number) => void;
}) {
  const titleId = useId();
  const { t, locale } = useI18n();
  const dialogs = useDialogs();
  const notifications = useNotifications();
  const [history, setHistory] = useState(false);
  const [events, setEvents] = useState<BankEvent[]>([]);
  const [more, setMore] = useState(false);
  const [grants, setGrants] = useState<BankGrant[]>([]);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<BankCollaborator[] | null>(null);
  const [person, setPerson] = useState<BankCollaborator | null>(null);
  const [rights, setRights] = useState(readOnly);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const grant = grants.find(row => row.user.id === person?.id);
  useBodyScrollLock(true);

  useEffect(() => {
    let active = true;
    api.bankAccess(bank.id).then(data => { if (active) setGrants(data.grants); })
      .catch(() => { if (active) setError(t("bankAccess.error")); })
      .finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, [bank.id, t]);

  useEffect(() => {
    const term = query.trim();
    if (term.length < 2 || person || history) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      api.bankCollaborators(bank.id, term, controller.signal)
        .then(data => { if (!controller.signal.aborted) setResults(data.users); })
        .catch(() => { if (!controller.signal.aborted) setError(t("bankAccess.error")); });
    }, 250);
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [bank.id, query, history, person, t]);

  function select(next: BankCollaborator | null, current?: BankGrant) {
    setPerson(next);
    setQuery("");
    setResults(null);
    setError("");
    setRights(current ? { canEdit: current.canEdit, canCreate: current.canCreate, canDelete: current.canDelete } : readOnly);
  }

  function describe(value: ActivityBankRights) {
    return [t("bankAccess.read"), ...options.filter(key => value[key]).map(key => t(`bankAccess.${key}`))].join(" · ");
  }

  async function save(next: ActivityBankRights | null) {
    if (!person || busy) return;
    if (!next && !await dialogs.confirm({ message: t("bankAccess.confirm", { name: displayName(person) }) })) return;
    setBusy(true);
    try {
      const result = await api.changeBankAccess(bank.id, { userId: person.id, revision: grant?.revision ?? null, rights: next });
      setGrants(result.grants);
      onCountChange?.(result.collaboratorCount);
      select(null);
      notifications.success(t("bankAccess.saved"));
    } catch (failure) {
      if (failure instanceof ApiError && failure.code === "BANK_ACCESS_STALE") {
        select(null);
        const refreshed = await api.bankAccess(bank.id).catch(() => null);
        if (refreshed) {
          setGrants(refreshed.grants);
          onCountChange?.(refreshed.collaboratorCount);
        }
        setError(t("bankAccess.stale"));
      } else setError(t("bankAccess.error"));
    } finally { setBusy(false); }
  }

  async function showHistory(cursor?: string) {
    setBusy(true);
    setError("");
    try {
      const data = await api.bankEvents(bank.id, cursor);
      setEvents(current => cursor ? [...current, ...data.events] : data.events);
      setMore(data.events.length === 50);
      setHistory(true);
    } catch { setError(t("bankAccess.error")); }
    finally { setBusy(false); }
  }

  return (
    <div className="dialog-backdrop" role="presentation">
      <section className="dialog-panel stack bank-access" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <DialogHeader closeDisabled={busy} closeLabel={t("common.close")} onClose={onClose}>
          <div><p className="eyebrow">{bank.title}</p><h2 id={titleId}>{t("bankAccess.manage")}</h2></div>
        </DialogHeader>
        {!person ? <div className="bank-access-nav">
          <button className="secondary" type="button" aria-pressed={!history} disabled={busy} onClick={() => setHistory(false)}>
            <AppIcon name="participants" />{t("bankAccess.people")}
          </button>
          <button className="secondary" type="button" aria-pressed={history} disabled={busy} onClick={() => void showHistory()}>
            <AppIcon name="history" />{t("bankAccess.history")}
          </button>
        </div> : null}
        {error ? <p className="error" role="alert">{error}</p> : null}
        {history ? (
          <div className="bank-access-list">
            {events.map(event => <div key={event.id} className="bank-access-event">
              <strong>{t(`bankAccess.events.${event.action}`)} · {event.title}</strong>
              {event.metadata.after && typeof event.metadata.after === "object" ?
                <span>{describe(event.metadata.after)}</span> : null}
              <small className="muted">{event.actorName} · <AppDateTime value={event.createdAt} locale={locale}
                options={{ dateStyle: "medium", timeStyle: "short" }} /></small>
            </div>)}
            {!events.length ? <p className="muted">{t("bankAccess.noHistory")}</p> : null}
            {more ? <button className="secondary" type="button" disabled={busy} onClick={() => void showHistory(events.at(-1)?.id)}>{t("bankAccess.more")}</button> : null}
          </div>
        ) : person ? (
          <>
            <Identity person={person} />
            <fieldset className="bank-rights" disabled={busy}>
              <legend className="sr-only">{t("bankAccess.manage")}</legend>
              <label><input type="checkbox" checked disabled />{t("bankAccess.read")}</label>
              {options.map(key => <label key={key}>
                <input type="checkbox" checked={rights[key]} disabled={key !== "canEdit" && !rights.canEdit}
                  onChange={event => setRights(key === "canEdit" && !event.target.checked ? readOnly : { ...rights, [key]: event.target.checked })} />
                {t(`bankAccess.${key}`)}
              </label>)}
            </fieldset>
            <p className="muted">{t("bankAccess.help")}</p>
            <div className="dialog-actions">
              {grant ? <button type="button" className="danger" disabled={busy} onClick={() => void save(null)}>{t("bankAccess.revoke")}</button> : null}
              <button type="button" className="secondary" disabled={busy} onClick={() => select(null)}>{t("common.cancel")}</button>
              <button type="button" disabled={busy || (grant && options.every(key => rights[key] === grant[key]))} onClick={() => void save(rights)}>
                <AppIcon name="check" />{t(grant ? "common.save" : "bankAccess.grant")}
              </button>
            </div>
          </>
        ) : (
          <>
            <label className="field">{t("bankAccess.search")}
              <input type="search" value={query} disabled={busy} maxLength={160} autoComplete="off" placeholder={t("bankAccess.name")}
                onChange={event => { setQuery(event.target.value); setResults(null); setError(""); }} />
            </label>
            {query.trim().length >= 2 ? <div className="bank-access-list">
              {results?.map(user => <button className="secondary bank-access-row" key={user.id} type="button" onClick={() => select(user)}>
                <Identity person={user} /><AppIcon name="add" />
              </button>)}
              {!error && !results?.length ? <p className="muted" role="status">{t(results ? "bankAccess.noMatch" : "common.loading")}</p> : null}
            </div> : <div className="bank-access-list">
              {bank.owner ? <div className="bank-access-row">
                <strong>{bank.owner.name || bank.owner.email}</strong><span className="muted">{t("bankAccess.owner")}</span>
              </div> : null}
              {grants.map(row => <button className="secondary bank-access-row" key={row.user.id} type="button" disabled={busy} onClick={() => select(row.user, row)}>
                <Identity person={row.user} /><span className="bank-access-summary">{describe(row)}</span><AppIcon name="edit" />
              </button>)}
              {busy ? <p className="muted" role="status">{t("common.loading")}</p> : null}
            </div>}
          </>
        )}
      </section>
    </div>
  );
}
