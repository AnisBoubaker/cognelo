"use client";
import { useEffect, useId, useRef, useState } from "react";
import type { AiGradingRunSummary } from "@cognelo/contracts";
import { ActionIcon } from "./action-icon";
import { AppDateTime } from "./application-time";

export type TestRunUpdate = { run: AiGradingRunSummary; finalizing?: boolean };
export type ReportTestRun = (update: TestRunUpdate) => void;
export function testGradingPercent(run?: AiGradingRunSummary) {
  if (!run?.total) return null;
  const last = run.testProgress?.at(-1);
  const partial = last && last.total && run.students.some(unit => unit.status === "processing") ? (last.index - Number(last.stage === "starting")) / last.total : 0;
  return 100 * (run.completed + partial) / run.total;
}
export function TestGradingDetails({ run, locale, t }: { run?: AiGradingRunSummary; locale: string; t: (key: string) => string }) {
  const [open, setOpen] = useState(false);
  const id = useId(), output = useRef<HTMLOListElement>(null), follow = useRef(true);
  const lines = run?.testProgress;
  const last = lines?.at(-1);
  useEffect(() => {
    if (open && follow.current && output.current) output.current.scrollTop = output.current.scrollHeight;
  }, [open, last?.at, last?.index, last?.stage]);
  return <div className="test-grading-details">
    <button type="button" className="secondary" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
      <ActionIcon name={open ? "hidden" : "visible"} />{t(open ? "testGrading.hide" : "testGrading.show")}
    </button>
    {open && <ol id={id} className="test-grading-output" role="log" aria-label={t("testGrading.output")} aria-live="off" tabIndex={0} ref={output}
      onScroll={() => { const el = output.current; if (el) follow.current = el.scrollHeight-el.scrollTop-el.clientHeight < 12; }}>
      {!lines?.length && <li>{t("testGrading.preparing")}</li>}
      {lines?.map((line,i) => <li key={i}><time dateTime={line.at}><AppDateTime value={line.at} locale={locale} options={{ timeStyle: "medium" }} /></time>
        {" · "}{line.unit} · {line.index}/{line.total} · <code>{line.functionName}</code> · {line.test} · <strong>{t(`testGrading.${line.stage}`)}</strong></li>)}
    </ol>}
  </div>;
}
