"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { ActionIcon, CodeEditor, HelpLabel, ToggleSwitch, codeInputProtectionAttributes } from "@cognelo/activity-ui";
import type { z } from "zod";
import {
  codingExerciseMaxGeneratedTestCount, codingExerciseMaxHiddenTestCount,
  type CodingExerciseSampleTest, type CodingExerciseOutputMatchMode, type codingExerciseHiddenTestSchema
} from "../coding-exercises";
import { formatCodingExercisesMessage, type CodingExercisesLocale } from "./messages";

export type HiddenTest = z.infer<typeof codingExerciseHiddenTestSchema> & { orderIndex?: number };
type TestCase = CodingExerciseSampleTest | HiddenTest;
type TestKind = "sample" | "hidden";
export type TestSelection = { kind: TestKind; index: number };

export type ReferenceValidationTestResult = {
  id: string;
  name: string;
  passed: boolean;
  weight: number;
  statusId?: number | null;
  statusLabel?: string | null;
  stdout?: string | null;
  stderr?: string | null;
  compileOutput?: string | null;
  message?: string | null;
  timeSeconds?: string | null;
  memoryKb?: number | null;
};

const matchLabels = { exact: "outputMatchExact", contains_lines: "outputMatchContainsLines", regex: "outputMatchRegex" } as const;
const matchHelp = { exact: "outputMatchExactHelp", contains_lines: "outputMatchContainsLinesHelp", regex: "outputMatchRegexHelp" } as const;

function caseName(test: TestCase, index: number, locale: CodingExercisesLocale) {
  const hidden = "name" in test;
  return (hidden ? test.name : test.title).trim()
    || formatCodingExercisesMessage(locale, hidden ? "numberedHiddenTest" : "numberedSampleTest", { number: index + 1 });
}

function CheckStatus({ test, result, locale }: {
  test: TestCase; result?: ReferenceValidationTestResult; locale: CodingExercisesLocale;
}) {
  const status = "isEnabled" in test && !test.isEnabled ? "testDisabled"
    : !result ? "notChecked" : result.passed ? "passed" : "failed";
  const icon = { testDisabled: "minus", notChecked: "history", passed: "check", failed: "alert" } as const;
  return <span className={`coding-test-status is-${status}`}>
    <ActionIcon name={icon[status]} size={14} />{formatCodingExercisesMessage(locale, status)}
  </span>;
}

export function CodingTestManager({ samples, hidden, onSamplesChange, onHiddenChange, selection, onSelect,
  sampleResults, hiddenResults, locale, language, generateAction }: {
  samples: CodingExerciseSampleTest[];
  hidden: HiddenTest[];
  onSamplesChange: (tests: CodingExerciseSampleTest[]) => void;
  onHiddenChange: (tests: HiddenTest[]) => void;
  selection: TestSelection | null;
  onSelect: (selection: TestSelection | null) => void;
  sampleResults: Map<string, ReferenceValidationTestResult>;
  hiddenResults: Map<string, ReferenceValidationTestResult>;
  locale: CodingExercisesLocale;
  language: string;
  generateAction: ReactNode;
}) {
  const t = (key: Parameters<typeof formatCodingExercisesMessage>[1], values?: Record<string, string | number>) =>
    formatCodingExercisesMessage(locale, key, values);
  const id = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const returnFocus = useRef<string | null>(null);
  const test = selection && (selection.kind === "hidden" ? hidden : samples)[selection.index];
  const groups = [
    { kind: "sample", tests: samples, results: sampleResults, limit: codingExerciseMaxGeneratedTestCount },
    { kind: "hidden", tests: hidden, results: hiddenResults, limit: codingExerciseMaxHiddenTestCount }
  ] as const;
  const toolbar = <div className="coding-test-toolbar"><h3>{t("testCasesSectionTab")}</h3>{generateAction}</div>;

  useEffect(() => {
    if (selection) heading.current?.focus();
    else if (returnFocus.current) {
      document.getElementById(returnFocus.current)?.focus();
      returnFocus.current = null;
    }
  }, [selection]);

  function open(kind: TestKind, index: number) {
    returnFocus.current = `${id}-${kind}-${index}`;
    onSelect({ kind, index });
  }

  function add(kind: TestKind) {
    const defaults = { testCode: "", outputMatchMode: "exact", containsLinesOrderMatters: false } as const;
    const tests = kind === "sample" ? samples : hidden;
    const prefix = kind === "sample" ? "sample-" : "hidden-test-";
    const usedIds = new Set([...samples.map(item => item.id), ...hidden.map(item => item.id), ...sampleResults.keys(), ...hiddenResults.keys()]);
    let number = tests.length + 1;
    while (usedIds.has(prefix + number)) number++;
    const id = prefix + number;
    if (kind === "sample") {
      onSamplesChange([...samples, { ...defaults, id, title: "", input: "", output: "" }]);
      open(kind, samples.length);
    } else {
      onHiddenChange([...hidden, { ...defaults, id, name: t("numberedHiddenTest", { number }),
        stdin: "", expectedOutput: "", weight: 1, isEnabled: true, orderIndex: hidden.length }]);
      open(kind, hidden.length);
    }
  }

  if (selection && test) {
    const { index, kind } = selection;
    const isHidden = "name" in test;
    const result = (isHidden ? hiddenResults : sampleResults).get(test.id);
    const title = t(isHidden ? "hiddenGradingTests" : "visibleSampleTests");
    function update(next: TestCase) {
      if ("name" in next) onHiddenChange(hidden.map((item, i) => i === index ? next : item));
      else onSamplesChange(samples.map((item, i) => i === index ? next : item));
    }
    function remove() {
      const count = isHidden ? hidden.length : samples.length;
      returnFocus.current = count > 1 ? `${id}-${kind}-${Math.min(index, count - 2)}` : `${id}-${kind}-add`;
      if (isHidden) onHiddenChange(hidden.filter((_, i) => i !== index));
      else onSamplesChange(samples.filter((_, i) => i !== index));
      onSelect(null);
    }
    const diagnostics = [
      { label: t("compilerOutput"), value: result?.compileOutput },
      { label: t("runtimeError"), value: result?.stderr },
      { label: t("judgeMessage"), value: result?.message },
      { label: t("programOutput"), value: result?.stdout }
    ].filter(item => item.value?.trim());

    return <div className="coding-test-manager">
      {toolbar}
      <button className="coding-test-back" type="button" onClick={() => onSelect(null)}><ActionIcon name="back" />{t("backToTests")}</button>
      <section className={`coding-test-group coding-test-editor is-${kind}`} aria-labelledby={`${id}-editing`}>
        <header className="coding-test-group-head">
          <div className="coding-test-heading">
            <span className="coding-test-icon"><ActionIcon name={isHidden ? "hidden" : "visible"} /></span>
            <div>
              <div className="coding-test-purpose">{title}</div>
              <h3 id={`${id}-editing`} ref={heading} tabIndex={-1}>{caseName(test, index, locale)}</h3>
            </div>
          </div>
          <span className="coding-test-last-check">{t("lastCheck")} <CheckStatus test={test} result={result} locale={locale} /></span>
        </header>
        <div className="coding-test-fields">
          {result && !result.passed && (!isHidden || test.isEnabled) ? <section className="coding-test-diagnostics">
            <strong><ActionIcon name="alert" />{t("validationFailed")}{result.statusLabel && ` · ${result.statusLabel}`}</strong>
            {diagnostics.length ? diagnostics.map(item => <div key={item.label}><b>{item.label}</b><pre dir="ltr">{item.value}</pre></div>)
              : <p>{t("referenceSolutionFailedHiddenTest")}</p>}
          </section> : null}
          <div className="coding-test-properties">
            <div className="field">
              <label htmlFor={`${id}-name`}>{t(isHidden ? "name" : "testTitle")}</label>
              <input id={`${id}-name`} maxLength={isHidden ? 120 : 200} value={isHidden ? test.name : test.title}
                onChange={event => update(isHidden ? { ...test, name: event.target.value } : { ...test, title: event.target.value })} />
            </div>
            {isHidden && <>
              <div className="field coding-test-weight">
                <label htmlFor={`${id}-weight`}>{t("weight")}</label>
                <input id={`${id}-weight`} type="number" min={1} max={100} value={test.weight}
                  onChange={event => update({ ...test, weight: Number(event.target.value || 1) })} />
              </div>
              <ToggleSwitch label={t("enabled")} checked={test.isEnabled} locale={locale}
                onChange={isEnabled => update({ ...test, isEnabled })} />
            </>}
          </div>
          <div className="coding-test-io">
            <div className="field">
              <label htmlFor={`${id}-input`}>{t("input")}</label>
              <textarea id={`${id}-input`} {...codeInputProtectionAttributes} dir="ltr" rows={4}
                maxLength={isHidden ? 12000 : 8000} value={isHidden ? test.stdin : test.input}
                onChange={event => update(isHidden ? { ...test, stdin: event.target.value } : { ...test, input: event.target.value })} />
            </div>
            <div className="field">
              <label htmlFor={`${id}-output`}>{t("expectedOutput")}</label>
              <textarea id={`${id}-output`} {...codeInputProtectionAttributes} dir="ltr" rows={4}
                maxLength={isHidden ? 12000 : 8000} value={isHidden ? test.expectedOutput : test.output}
                onChange={event => update(isHidden ? { ...test, expectedOutput: event.target.value } : { ...test, output: event.target.value })} />
            </div>
          </div>
          <div className="coding-test-matching">
            <div className="field">
              <HelpLabel help={t(matchHelp[test.outputMatchMode])}><label htmlFor={`${id}-matcher`}>{t("outputMatchMode")}</label></HelpLabel>
              <select id={`${id}-matcher`} value={test.outputMatchMode}
                onChange={event => update({ ...test, outputMatchMode: event.target.value as CodingExerciseOutputMatchMode })}>
                {Object.entries(matchLabels).map(([value, label]) => <option key={value} value={value}>{t(label)}</option>)}
              </select>
            </div>
            {test.outputMatchMode === "contains_lines" ? <ToggleSwitch label={t("containsLinesRequireOrder")} locale={locale}
              checked={test.containsLinesOrderMatters} onChange={ordered => update({ ...test, containsLinesOrderMatters: ordered })} /> : null}
          </div>
          <details className="coding-test-advanced">
            <summary>{t(isHidden ? "testCodeAndId" : "testHarnessCode")}{test.testCode.trim() && <span className="coding-test-code-mark">{t("codePresent")}</span>}</summary>
            <div className="stack">
              <div className="field">
                <HelpLabel help={t("testHarnessCodeHelp")}><label htmlFor={`${id}-code`}>{t("testHarnessCode")}</label></HelpLabel>
                <CodeEditor id={`${id}-code`} value={test.testCode} language={language} minHeight={120}
                  onChange={testCode => update({ ...test, testCode: testCode.slice(0, 40000) })} />
              </div>
              {isHidden && <div className="field">
                <label htmlFor={`${id}-stable`}>{t("stableId")}</label>
                <input id={`${id}-stable`} maxLength={80} value={test.id} onChange={event => update({ ...test, id: event.target.value })} />
              </div>}
            </div>
          </details>
          <button type="button" className="danger coding-test-remove" onClick={remove}><ActionIcon name="remove" />{t("removeTest")}</button>
        </div>
      </section>
    </div>;
  }

  const failures = groups.flatMap(({ kind, tests, results }) =>
    tests.flatMap((item, index) => (!("isEnabled" in item) || item.isEnabled) && results.get(item.id)?.passed === false
      ? [{ kind, index }] : []));
  return <div className="coding-test-manager">
    {toolbar}
    {failures.length > 0 && <div className="coding-test-failures">
      <strong><ActionIcon name="alert" />{t("failedTestCount", { count: failures.length })}</strong>
      <button type="button" onClick={() => open(failures[0].kind, failures[0].index)}>
        <ActionIcon name="review" />{t("reviewFailedTest")}
      </button>
    </div>}
    {groups.map(({ kind, tests, results, limit }) => {
      const isHidden = kind === "hidden";
      return <section key={kind} className={`coding-test-group is-${kind}`} aria-labelledby={`${id}-${kind}`}>
        <header className="coding-test-group-head">
          <div className="coding-test-heading">
            <span className="coding-test-icon"><ActionIcon name={isHidden ? "hidden" : "visible"} /></span>
            <div>
              <div className="coding-test-group-title">
                <h4 id={`${id}-${kind}`}>{t(isHidden ? "hiddenGradingTests" : "visibleSampleTests")}</h4>
                <span className="coding-test-count">{tests.length}</span>
              </div>
              <p className="coding-test-purpose">{t(isHidden ? "hiddenTestPurpose" : "sampleTestPurpose")}</p>
            </div>
          </div>
          <button id={`${id}-${kind}-add`} type="button" disabled={!language || tests.length >= limit} onClick={() => add(kind)}>
            <ActionIcon name="add" />{t(isHidden ? "addHiddenTest" : "addSampleTest")}
          </button>
        </header>
        {tests.length > 0 ? <>
          <div className="coding-test-columns coding-test-list-head" aria-hidden="true">
            <span>{t("name")}</span><span>{t("outputMatchMode")}</span>{isHidden && <span>{t("weight")}</span>}<span>{t("lastCheck")}</span>
          </div>
          <ul className="coding-test-list">
            {tests.map((item, index) => <li key={`${item.id}-${index}`}>
              <button id={`${id}-${kind}-${index}`} type="button" className="coding-test-columns coding-test-row" onClick={() => open(kind, index)}>
                <strong>{caseName(item, index, locale)}</strong>
                <span className="coding-test-match"><span className="sr-only">{t("outputMatchMode")} </span>{t(matchLabels[item.outputMatchMode])}</span>
                {"weight" in item && <span className="coding-test-row-weight"><span>{t("weight")} </span>{item.weight}</span>}
                <span className="coding-test-result"><span className="sr-only">{t("lastCheck")} </span><CheckStatus test={item} result={results.get(item.id)} locale={locale} /></span>
                <ActionIcon name="edit" size={15} />
              </button>
            </li>)}
          </ul>
        </> : <p className="coding-test-empty">{t(isHidden ? "emptyHiddenTests" : "emptySampleTests")}</p>}
      </section>;
    })}
  </div>;
}
