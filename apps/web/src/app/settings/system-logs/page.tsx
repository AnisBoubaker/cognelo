"use client";

import { Fragment, useEffect, useRef, useState, type FormEvent } from "react";
import { AppDateTime } from "@cognelo/activity-ui";
import { systemLogTypes, type SystemLogPage, type SystemLogQuery, type SystemLogType } from "@cognelo/contracts";
import { AppShell } from "@/components/app-shell";
import { AppIcon } from "@/components/app-icon";
import { SettingsNav } from "@/components/settings-nav";
import { useAuth } from "@/components/auth-provider";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";

export default function SystemLogsPage() {
  const { user } = useAuth();
  const { t } = useI18n();
  return <AppShell><main className="page settings-layout"><SettingsNav /><section className="section stack system-log-panel">
    <h1 className="content-title">{t("systemLogs.title")}</h1>
    {user?.roles.includes("admin") ? <SystemLogs key={user.id} /> : <p>{t("systemLogs.adminOnly")}</p>}
  </section></main></AppShell>;
}

type DetailState = { id: string; state: "loading" } | { id: string; state: "ready"; text: string | null } | { id: string; state: "error"; message: string };

function SystemLogs() {
  const { t, locale } = useI18n();
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [type, setType] = useState<SystemLogType | "">("");
  const [query, setQuery] = useState<SystemLogQuery>({});
  const [history, setHistory] = useState<SystemLogQuery[]>([]);
  const [result, setResult] = useState<SystemLogPage | null>(null);
  const [error, setError] = useState("");
  const [expanded, setExpanded] = useState<DetailState | null>(null);
  const detailRequest = useRef<AbortController | null>(null);
  useEffect(() => () => detailRequest.current?.abort(), []);

  useEffect(() => {
    const controller = new AbortController();
    api.systemLogs(query, controller.signal).then(page => {
      if (controller.signal.aborted) return;
      setResult(page);
      setFrom(value => value || page.from);
      setTo(value => value || page.to);
    }).catch(err => {
      if (!controller.signal.aborted) setError(err instanceof Error ? err.message : t("systemLogs.loadError"));
    });
    return () => controller.abort();
  }, [query, t]);

  async function toggleDetails(id: string) {
    detailRequest.current?.abort();
    if (expanded?.id === id) { setExpanded(null); return; }
    const controller = new AbortController();
    detailRequest.current = controller;
    setExpanded({ id, state: "loading" });
    try {
      const { details } = await api.systemLogDetails(id, controller.signal);
      if (!controller.signal.aborted) setExpanded({ id, state: "ready", text: details });
    } catch (err) {
      if (!controller.signal.aborted) setExpanded({ id, state: "error", message: err instanceof Error ? err.message : t("systemLogs.loadError") });
    }
  }
  function load(next: SystemLogQuery) {
    detailRequest.current?.abort();
    setExpanded(null);
    setResult(null);
    setError("");
    setQuery(next);
  }
  function apply(event: FormEvent) {
    event.preventDefault();
    setHistory([]);
    load({ ...(from && { from }), ...(to && { to }), ...(type && { type }) });
  }
  return <>
    <form className="form inline-panel system-log-filters" onSubmit={apply}>
      <div className="field"><label htmlFor="logs-from">{t("systemLogs.from")}</label>
        <input id="logs-from" type="date" max={to || undefined} value={from} onChange={e => setFrom(e.target.value)} /></div>
      <div className="field"><label htmlFor="logs-to">{t("systemLogs.to")}</label>
        <input id="logs-to" type="date" min={from || undefined} value={to} onChange={e => setTo(e.target.value)} /></div>
      <div className="field"><label htmlFor="logs-type">{t("systemLogs.type")}</label>
        <div className="system-log-select">
          <select id="logs-type" value={type} onChange={e => setType(e.target.value as typeof type)}>
            <option value="">{t("systemLogs.all")}</option>
            {systemLogTypes.map(key => <option key={key} value={key}>{t(`systemLogs.types.${key}`)}</option>)}
          </select>
          <AppIcon name="chevronDown" size={16} />
        </div></div>
      <button type="submit"><AppIcon name="filter" />{t("systemLogs.apply")}</button>
    </form>
    {error ? <p className="error" role="alert">{error}</p> : !result ? <p className="muted" role="status">{t("common.loading")}</p> :
      result.events.length === 0 ? <p className="system-log-empty muted" role="status"><AppIcon name="history" size={20} />{t("systemLogs.empty")}</p> :
      <div className="table-list system-log-table"><table role="table">
        <thead role="rowgroup" className="table-head"><tr role="row"><th scope="col">{t("systemLogs.date")}</th><th scope="col">{t("systemLogs.type")}</th><th scope="col">{t("systemLogs.event")}</th></tr></thead>
        <tbody role="rowgroup">{result.events.map(entry => <Fragment key={entry.id}>
          <tr role="row" className="system-log-entry">
            <td role="cell"><AppDateTime value={entry.occurredAt} locale={locale} options={{ dateStyle: "medium", timeStyle: "medium" }} /></td>
            <td role="cell">{t(`systemLogs.types.${entry.type}`)}</td>
            <td role="cell"><p className="system-log-codes"><strong>{entry.code}</strong>
              {entry.systemCode && <span>{entry.systemCode}</span>}{entry.httpStatus && <span>HTTP {entry.httpStatus}</span>}</p>
              {entry.systemCode && <p>{entry.code === "UPLOAD_STORAGE_UNAVAILABLE" ? t("systemLogs.uploadStorage") : t(`systemErrors.${entry.systemCode}`)}</p>}
              <button type="button" aria-expanded={expanded?.id === entry.id} onClick={() => void toggleDetails(entry.id)}>
                <AppIcon name={expanded?.id === entry.id ? "hidden" : "visible"} />{t(expanded?.id === entry.id ? "systemLogs.hide" : "systemLogs.show")}
              </button></td>
          </tr>
          {expanded?.id === entry.id && <tr role="row"><td role="cell" colSpan={3}><RawDetails detail={expanded} /></td></tr>}
        </Fragment>)}</tbody>
      </table></div>}
    {(history.length > 0 || result?.next) && <div className="pagination-controls">
      <button type="button" disabled={!history.length} onClick={() => {
        load(history[history.length - 1]); setHistory(history.slice(0, -1));
      }}><AppIcon name="back" />{t("systemLogs.previous")}</button>
      <button type="button" disabled={!result?.next} onClick={() => {
        if (result?.next) { setHistory([...history, query]); load({ ...query, from: result.from, to: result.to, ...result.next }); }
      }}><AppIcon name="next" />{t("systemLogs.next")}</button>
    </div>}
  </>;
}

function RawDetails({ detail }: { detail: DetailState }) {
  const { t } = useI18n();
  if (detail.state === "error") return <p className="error" role="alert">{detail.message}</p>;
  if (detail.state === "loading") return <p role="status">{t("common.loading")}</p>;
  return detail.text === null ? <p>{t("systemLogs.noDetails")}</p> : <pre className="system-log-raw" dir="auto">{detail.text}</pre>;
}
