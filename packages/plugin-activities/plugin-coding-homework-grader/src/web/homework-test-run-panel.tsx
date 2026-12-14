"use client";

import { ActionIcon, formatZonedDateTime, SideNavigation, sideNavigationItemId, useApplicationTime } from "@cognelo/activity-ui";
import { useId, useState } from "react";
import type { HomeworkManualTestReview, HomeworkPlannedTest, HomeworkTestExecution, HomeworkTestOverrides, HomeworkTestResult, HomeworkTestRun } from "../function-tests";
import type { CodingHomeworkLocale } from "./messages";
import { homeworkRubricCopy } from "./rubric-copy";

export const testRunLabels = {
  en: { tab: "Test results", functions: "Tested functions", empty: "No test run has been recorded for this submission.", legacy: "Only pass and fail results were saved for this run.", unscored: "Unscored", expected: "Expected output", actual: "Actual output", noOutput: "No output", notRun: "Not run", compiler: "Compiler output", stderr: "Standard error", referenceFailed: "Teacher solution failed", interrupted: "The test run stopped before it finished. The test score was kept.", exact: "Exact output", contains_lines: "Contains lines", regex: "Regular expression", missing: "The submitted function is missing.", ambiguous: "The submission contains more than one matching function.", signature: "The submitted function signature differs from the reference." },
  fr: { tab: "Résultats des tests", functions: "Fonctions testées", empty: "Aucune exécution de tests n’a été enregistrée pour cette remise.", legacy: "Seuls les résultats de réussite et d’échec ont été enregistrés pour cette exécution.", unscored: "Non noté", expected: "Sortie attendue", actual: "Sortie obtenue", noOutput: "Aucune sortie", notRun: "Non exécuté", compiler: "Sortie du compilateur", stderr: "Sortie d’erreur", referenceFailed: "Échec de la solution enseignante", interrupted: "L’exécution s’est arrêtée avant la fin. La note des tests est conservée.", exact: "Sortie exacte", contains_lines: "Contient les lignes", regex: "Expression régulière", missing: "La fonction est absente de la remise.", ambiguous: "La remise contient plusieurs fonctions correspondantes.", signature: "La signature de la fonction soumise diffère de celle de référence." },
  zh: { tab: "测试结果", functions: "已测试的函数", empty: "此提交没有已保存的测试运行。", legacy: "此次运行只保存了通过或失败的结果。", unscored: "不计分", expected: "预期输出", actual: "实际输出", noOutput: "无输出", notRun: "未运行", compiler: "编译器输出", stderr: "标准错误", referenceFailed: "教师解答未通过", interrupted: "测试提前停止，保留原有测试成绩。", exact: "完全匹配的输出", contains_lines: "包含指定行", regex: "正则表达式", missing: "提交中缺少该函数。", ambiguous: "提交中有多个匹配的函数。", signature: "提交的函数签名与参考签名不同。" },
  ar: { tab: "نتائج الاختبارات", functions: "الدوال المختبرة", empty: "لم يُسجّل تشغيل للاختبارات لهذا التسليم.", legacy: "حُفظت نتائج النجاح والفشل فقط لهذا التشغيل.", unscored: "بلا درجة", expected: "الناتج المتوقع", actual: "الناتج الفعلي", noOutput: "لا يوجد ناتج", notRun: "لم يُشغّل", compiler: "مخرجات المترجم", stderr: "مخرجات الخطأ القياسية", referenceFailed: "أخفق حل المدرّس", interrupted: "توقّف تشغيل الاختبارات قبل اكتماله. بقيت درجة الاختبارات محفوظة.", exact: "تطابق الناتج", contains_lines: "يحتوي على الأسطر", regex: "تعبير نمطي", missing: "الدالة غير موجودة في التسليم.", ambiguous: "يحتوي التسليم على أكثر من دالة مطابقة.", signature: "يختلف توقيع الدالة المسلّمة عن التوقيع المرجعي." }
};

type Labels = typeof testRunLabels.en;
export const reviewTestLabels = {
  en: { rerun: "Run tests", running: "Running tests", unavailable: "Not recorded", mismatch: "The output did not match.", override: "Override result", automatic: "Use recorded result", recorded: "Recorded result" },
  fr: { rerun: "Exécuter les tests", running: "Exécution des tests", unavailable: "Non enregistré", mismatch: "La sortie ne correspond pas à celle attendue.", override: "Modifier le résultat", automatic: "Utiliser le résultat enregistré", recorded: "Résultat enregistré" },
  zh: { rerun: "运行测试", running: "正在运行测试", unavailable: "未记录", mismatch: "输出不匹配。", override: "覆盖结果", automatic: "使用记录结果", recorded: "记录结果" },
  ar: { rerun: "تشغيل الاختبارات", running: "إعادة تشغيل الاختبارات", unavailable: "غير مسجّل", mismatch: "الناتج غير مطابق.", override: "تعديل النتيجة", automatic: "استخدام النتيجة المسجّلة", recorded: "النتيجة المسجّلة" }
};
type Overrides = { values?: HomeworkTestOverrides; change?: (index: number, result: HomeworkTestOverrides[string] | undefined) => void };
const pendingLabels = { en: "Needs decision", fr: "À décider", zh: "待判定", ar: "بحاجة إلى قرار" };
const testOutcomeStyles = {
  passed: { style: "is-enabled", icon: "check" },
  failed: { style: "is-disabled", icon: "close" },
  notRun: { style: "is-neutral", icon: "minus" },
  pending: { style: "is-pending", icon: "alert" }
} as const;
type TestOutcome = keyof typeof testOutcomeStyles;

function testOutcome(test: HomeworkTestResult, override?: HomeworkTestOverrides[string], assessed?: boolean): TestOutcome {
  if (override) return override;
  if (test.execution === null) return "notRun";
  if (assessed === false) return "pending";
  return test.passed ? "passed" : "failed";
}

function testOutcomeLabels(locale: CodingHomeworkLocale) {
  const { passed, failed } = homeworkRubricCopy(locale);
  return { passed, failed, notRun: testRunLabels[locale].notRun, pending: pendingLabels[locale] };
}

export function savedHomeworkTestRun(value: unknown): HomeworkTestRun | undefined {
  if (value && typeof value === "object" && "finishedAt" in value && typeof value.finishedAt === "string" && "cases" in value && Array.isArray(value.cases)) {
    return value as HomeworkTestRun;
  }
}

export function HomeworkTestRunPanel({ run, configuredTests, gradedRunAt, unscoredRunAt, legacyScored, legacyUnscored, locale, overrides, unscoredOverrides, manual, onManualDecision }: {
  run?: HomeworkTestRun; gradedRunAt?: string; legacyScored?: HomeworkTestResult[];
  configuredTests?: HomeworkPlannedTest[];
  unscoredRunAt?: string; legacyUnscored?: HomeworkTestResult[]; locale: CodingHomeworkLocale; overrides?: Overrides; unscoredOverrides?: Overrides;
  manual?: HomeworkManualTestReview; onManualDecision?: Overrides["change"];
}) {
  const labels = testRunLabels[locale];
  const { timeZone } = useApplicationTime();
  const graded = run && run.finishedAt === gradedRunAt && run.cases.length === legacyScored?.length;
  const unscored = run && run.finishedAt === unscoredRunAt && run.cases.length === legacyUnscored?.length;
  const saved = legacyScored?.length ? { cases: legacyScored, overrides }
    : legacyUnscored?.length ? { cases: legacyUnscored, overrides: unscoredOverrides } : undefined;
  const visible = run && (graded || unscored || run.interrupted || !saved) ? {
    cases: run.cases, overrides: graded ? overrides : unscored ? unscoredOverrides : undefined,
    finishedAt: run.finishedAt, interrupted: run.interrupted, error: run.error
  } : saved;
  const finishedAt = visible && "finishedAt" in visible ? visible.finishedAt : undefined;
  const interrupted = visible && "interrupted" in visible && visible.interrupted;
  const plan = interrupted ? run?.plannedCases ?? configuredTests : !visible ? configuredTests : undefined;
  return <section className="stack" aria-label={labels.tab}>
    {!visible && <p className="muted">{labels.empty}</p>}
    {finishedAt && <time className="muted" dateTime={finishedAt}>{formatZonedDateTime(finishedAt, timeZone, locale)}</time>}
    {interrupted && <div className="inline-panel stack stack-tight">
      <strong>{labels.interrupted}</strong>{visible.error && <p>{visible.error}</p>}
    </div>}
    {visible && !finishedAt && visible.cases.every(test => test.expectedOutput === undefined) && <p className="muted">{labels.legacy}</p>}
    <FunctionResults cases={visible?.cases ?? []} plan={plan} locale={locale} overrides={manual ? { values: manual.outcomes, change: onManualDecision } : visible?.overrides}
      manualCases={manual?.cases} />
  </section>;
}

type DisplayCase = { test: HomeworkTestResult; index: number | null; assessed?: boolean };
function displayCases(cases: HomeworkTestResult[], plan: HomeworkPlannedTest[] = []): DisplayCase[] {
  const recorded = new Map(cases.map((test, index) => [index, { test, index }]));
  const planned = plan.map((test): DisplayCase => {
    const match = [...recorded.values()].find(result => result.test.name === test.name && result.test.filePath === test.filePath &&
      result.test.title === test.title && result.test.expectedOutput === test.expectedOutput);
    if (!match) return { test: { ...test, execution: null, passed: false }, index: null };
    recorded.delete(match.index);
    return match;
  });
  return [...planned, ...recorded.values()];
}

function FunctionResults({ cases, plan, locale, overrides, manualCases }: {
  cases: HomeworkTestResult[]; plan?: HomeworkPlannedTest[]; locale: CodingHomeworkLocale; overrides?: Overrides;
  manualCases?: HomeworkManualTestReview["cases"];
}) {
  const id = useId();
  const [selection, setSelection] = useState("");
  const labels = testRunLabels[locale];
  const outcomes = testOutcomeLabels(locale);
  const functions = new Map<string, DisplayCase[]>();
  const items = manualCases?.map((entry, index) => ({ ...entry, index })) ?? displayCases(cases, plan);
  for (const entry of items) {
    const { test } = entry;
    const key = JSON.stringify([test.filePath, test.name]);
    const group = functions.get(key);
    if (group) group.push(entry);
    else functions.set(key, [entry]);
  }
  const active = functions.has(selection) ? selection : functions.keys().next().value;
  if (active === undefined) return null;
  const panelId = id + "-panel";
  const results = functions.get(active)!;
  const change = overrides?.change;
  return <div className="settings-layout homework-test-run-layout">
    <SideNavigation ariaLabel={labels.functions} items={[...functions].map(([key, tests]) => {
      const counts = { passed: 0, failed: 0, notRun: 0, pending: 0 };
      for (const { test, index, assessed } of tests) {
        counts[testOutcome(test, index === null ? undefined : overrides?.values?.[index], assessed)]++;
      }
      return { id: key, label: tests[0].test.name, text: tests[0].test.filePath, isActive: key === active,
        status: <span className="homework-test-nav-outcomes">
          {(Object.keys(counts) as TestOutcome[]).filter(outcome => counts[outcome] > 0).map(outcome => {
            const { icon, style } = testOutcomeStyles[outcome];
            return <span className={`status-pill ${style}`} key={outcome}>
              <ActionIcon name={icon} size={14} />
              {outcomes[outcome]}{tests.length > 1 && ` · ${counts[outcome]}`}
            </span>;
          })}
        </span> };
    })}
      tabs={{ idPrefix: id, panelId, onSelect: setSelection }} />
    <section id={panelId} role="tabpanel" aria-labelledby={sideNavigationItemId(id, active)} tabIndex={0} className="stack homework-test-run-cases">
      {results.map(({ test, index, assessed }, position) => <TestRunCase key={index ?? `pending-${position}`} test={test} locale={locale} assessed={assessed}
        override={index === null ? undefined : overrides?.values?.[index]}
        onOverride={change && index !== null ? value => change(index, value) : undefined} />)}
    </section>
  </div>;
}

function TestRunCase({ test, locale, override, onOverride, assessed }: {
  test: HomeworkTestResult; locale: CodingHomeworkLocale; override?: HomeworkTestOverrides[string]; onOverride?: (value: HomeworkTestOverrides[string] | undefined) => void;
  assessed?: boolean;
}) {
  const labels = testRunLabels[locale], copy = homeworkRubricCopy(locale);
  const review = reviewTestLabels[locale], outcomes = testOutcomeLabels(locale);
  const outcome = testOutcome(test, override, assessed);
  const recorded = outcomes[testOutcome(test)];
  const defaultOutcome = assessed === false ? (test.execution === null ? labels.notRun : pendingLabels[locale]) : review.automatic;
  return <section className="inline-panel stack homework-test-run-case">
    <header className="row wrap homework-test-run-heading">
      <h4>{test.title}</h4>
      <span className={`status-pill ${testOutcomeStyles[outcome].style}`}>{outcomes[outcome]}</span>
      {test.weight === 0 && <span className="status-pill is-neutral">{labels.unscored}</span>}
      {override && <small className="muted">{review.recorded} · {recorded}</small>}
      {onOverride && <label className="row homework-test-override"><span>{review.override}</span>
        <select value={override ?? ""} onChange={event => {
          const value = event.currentTarget.value;
          onOverride(value === "passed" || value === "failed" ? value : undefined);
        }}><option value="">{defaultOutcome}</option><option value="passed">{copy.passed}</option><option value="failed">{copy.failed}</option></select>
      </label>}
    </header>
    <div className="homework-test-run-outputs">
      <RunOutput label={labels.expected} value={test.expectedOutput} empty={test.expectedOutput === undefined ? review.unavailable : labels.noOutput}
        note={test.expectedOutput === undefined ? undefined : labels[test.outputMatchMode ?? "exact"]} />
      <RunOutput label={labels.actual} value={test.execution?.output}
        empty={test.execution === undefined ? review.unavailable : test.execution === null ? labels.notRun : labels.noOutput} />
    </div>
    {test.execution && !test.execution.passed && !test.execution.status && <p className="muted">{review.mismatch}</p>}
    {test.skippedReason && <p className="muted">{labels[test.skippedReason]}</p>}
    {test.execution && <ExecutionDiagnostics execution={test.execution} labels={labels} />}
    {test.referencePassed === false && <div className="stack homework-test-reference-failure">
      <strong>{labels.referenceFailed}</strong>
      {test.referenceFailure && <>
        <RunOutput label={labels.actual} value={test.referenceFailure.output} empty={labels.noOutput} />
        <ExecutionDiagnostics execution={test.referenceFailure} labels={labels} />
      </>}
    </div>}
  </section>;
}

function ExecutionDiagnostics({ execution, labels }: { execution: HomeworkTestExecution; labels: Labels }) {
  return <>
    {execution.status && <p className="muted">{execution.status}</p>}
    {execution.compileOutput && <RunOutput label={labels.compiler} value={execution.compileOutput} />}
    {execution.stderr && <RunOutput label={labels.stderr} value={execution.stderr} />}
  </>;
}

function RunOutput({ label, value, empty, note }: { label: string; value?: string; empty?: string; note?: string }) {
  return <div className="homework-test-run-output">
    <div className="row wrap"><strong>{label}</strong>{note && <small className="muted">{note}</small>}</div>
    {value ? <pre dir="ltr" translate="no" tabIndex={0} aria-label={label}>{value}</pre> : <p className="muted">{empty}</p>}
  </div>;
}
