"use client";

import { formatZonedDateTime, SideNavigation, sideNavigationItemId, useApplicationTime } from "@cognelo/activity-ui";
import { useId, useState } from "react";
import { homeworkTestPassed, type HomeworkTestExecution, type HomeworkTestOverrides, type HomeworkTestResult, type HomeworkTestRun } from "../function-tests";
import type { CodingHomeworkLocale } from "./messages";
import { homeworkRubricCopy } from "./rubric-copy";

export const testRunLabels = {
  en: { tab: "Test results", latest: "Latest test run", functions: "Tested functions", empty: "No test run has been recorded for this submission.", legacy: "Only pass and fail results were saved for this run.", unscored: "Unscored", unscoredRun: "Saved unscored test results", scoredRun: "Saved grading test results", expected: "Expected output", actual: "Actual output", noOutput: "No output", notRun: "Not run", compiler: "Compiler output", stderr: "Standard error", referenceFailed: "Teacher solution failed", interrupted: "The test run stopped before it finished.", exact: "Exact output", contains_lines: "Contains lines", regex: "Regular expression", missing: "The submitted function is missing.", ambiguous: "The submission contains more than one matching function.", signature: "The submitted function signature differs from the reference." },
  fr: { tab: "Résultats des tests", latest: "Dernière exécution des tests", functions: "Fonctions testées", empty: "Aucune exécution de tests n’a été enregistrée pour cette remise.", legacy: "Seuls les résultats de réussite et d’échec ont été enregistrés pour cette exécution.", unscored: "Non noté", unscoredRun: "Résultats enregistrés des tests non notés", scoredRun: "Résultats enregistrés des tests de notation", expected: "Sortie attendue", actual: "Sortie obtenue", noOutput: "Aucune sortie", notRun: "Non exécuté", compiler: "Sortie du compilateur", stderr: "Sortie d’erreur", referenceFailed: "Échec de la solution enseignante", interrupted: "L’exécution des tests s’est arrêtée avant la fin.", exact: "Sortie exacte", contains_lines: "Contient les lignes", regex: "Expression régulière", missing: "La fonction est absente de la remise.", ambiguous: "La remise contient plusieurs fonctions correspondantes.", signature: "La signature de la fonction soumise diffère de celle de référence." },
  zh: { tab: "测试结果", latest: "最近一次测试", functions: "已测试的函数", empty: "此提交没有已保存的测试运行。", legacy: "此次运行只保存了通过或失败的结果。", unscored: "不计分", unscoredRun: "已保存的不计分测试结果", scoredRun: "已保存的评分测试结果", expected: "预期输出", actual: "实际输出", noOutput: "无输出", notRun: "未运行", compiler: "编译器输出", stderr: "标准错误", referenceFailed: "教师解答未通过", interrupted: "测试运行提前停止。", exact: "完全匹配的输出", contains_lines: "包含指定行", regex: "正则表达式", missing: "提交中缺少该函数。", ambiguous: "提交中有多个匹配的函数。", signature: "提交的函数签名与参考签名不同。" },
  ar: { tab: "نتائج الاختبارات", latest: "آخر تشغيل للاختبارات", functions: "الدوال المختبرة", empty: "لم يُسجّل تشغيل للاختبارات لهذا التسليم.", legacy: "حُفظت نتائج النجاح والفشل فقط لهذا التشغيل.", unscored: "بلا درجة", unscoredRun: "النتائج المحفوظة للاختبارات غير المحتسبة", scoredRun: "النتائج المحفوظة لاختبارات التقييم", expected: "الناتج المتوقع", actual: "الناتج الفعلي", noOutput: "لا يوجد ناتج", notRun: "لم يُشغّل", compiler: "مخرجات المترجم", stderr: "مخرجات الخطأ القياسية", referenceFailed: "أخفق حل المدرّس", interrupted: "توقف تشغيل الاختبارات قبل اكتماله.", exact: "تطابق الناتج", contains_lines: "يحتوي على الأسطر", regex: "تعبير نمطي", missing: "الدالة غير موجودة في التسليم.", ambiguous: "يحتوي التسليم على أكثر من دالة مطابقة.", signature: "يختلف توقيع الدالة المسلّمة عن التوقيع المرجعي." }
};

type Labels = typeof testRunLabels.en;
export const reviewTestLabels = {
  en: { rerun: "Run for diagnostics", diagnostic: "Diagnostic rerun", description: "Uses the current saved tests on the submitted code. Grades stay as saved.", unavailable: "Not recorded", mismatch: "The output did not match.", override: "Override result", automatic: "Use recorded result", recorded: "Recorded result" },
  fr: { rerun: "Relancer pour le diagnostic", diagnostic: "Exécution de diagnostic", description: "Utilise les tests actuellement enregistrés sur le code soumis. Les notes enregistrées sont conservées.", unavailable: "Non enregistré", mismatch: "La sortie ne correspond pas à celle attendue.", override: "Modifier le résultat", automatic: "Utiliser le résultat enregistré", recorded: "Résultat enregistré" },
  zh: { rerun: "运行诊断", diagnostic: "诊断重跑", description: "使用当前保存的测试检查已提交的代码，保留原有成绩。", unavailable: "未记录", mismatch: "输出不匹配。", override: "覆盖结果", automatic: "使用记录结果", recorded: "记录结果" },
  ar: { rerun: "تشغيل للتشخيص", diagnostic: "إعادة تشغيل للتشخيص", description: "يستخدم الاختبارات المحفوظة حاليًا مع الشفرة المسلّمة. تبقى الدرجات المسجلة محفوظة.", unavailable: "غير مسجّل", mismatch: "الناتج غير مطابق.", override: "تعديل النتيجة", automatic: "استخدام النتيجة المسجّلة", recorded: "النتيجة المسجّلة" }
};
type Overrides = { values?: HomeworkTestOverrides; change?: (index: number, result: HomeworkTestOverrides[string] | undefined) => void };

export function savedHomeworkTestRun(value: unknown): HomeworkTestRun | undefined {
  if (value && typeof value === "object" && "finishedAt" in value && typeof value.finishedAt === "string" && "cases" in value && Array.isArray(value.cases)) {
    return value as HomeworkTestRun;
  }
}

export function HomeworkTestRunPanel({ run, diagnostic, gradedRunAt, unscoredRunAt, legacyScored, legacyUnscored, locale, overrides, unscoredOverrides }: {
  run?: HomeworkTestRun; diagnostic?: HomeworkTestRun; gradedRunAt?: string; legacyScored?: HomeworkTestResult[];
  unscoredRunAt?: string; legacyUnscored?: HomeworkTestResult[]; locale: CodingHomeworkLocale; overrides?: Overrides; unscoredOverrides?: Overrides;
}) {
  const labels = testRunLabels[locale];
  const { timeZone } = useApplicationTime();
  const scoredRun = run && run.finishedAt === gradedRunAt && run.cases.length === legacyScored?.length;
  const unscoredRun = run && run.finishedAt === unscoredRunAt && run.cases.length === legacyUnscored?.length;
  const report = (value: HomeworkTestRun, title: string, edit?: Overrides) => <section className="stack" aria-label={title}>
    <div className="row wrap homework-test-run-heading"><h3>{title}</h3><time className="muted" dateTime={value.finishedAt}>{formatZonedDateTime(value.finishedAt, timeZone, locale)}</time></div>
    {value.interrupted && <p className="inline-panel">{value.error || labels.interrupted}</p>}
    <FunctionResults cases={value.cases} locale={locale} overrides={edit} />
  </section>;
  if (!run && !diagnostic && !legacyScored?.length && !legacyUnscored?.length) return <p className="muted">{labels.empty}</p>;
  return <div className="stack">
    {diagnostic && report(diagnostic, reviewTestLabels[locale].diagnostic)}
    {run && report(run, labels.latest, scoredRun ? overrides : unscoredRun ? unscoredOverrides : undefined)}
    {!scoredRun && legacyScored?.length ? <section className="stack"><h3>{labels.scoredRun}</h3>
      {legacyScored.every(test => test.expectedOutput === undefined) && <p className="muted">{labels.legacy}</p>}
      <FunctionResults cases={legacyScored} locale={locale} overrides={overrides} />
    </section> : null}
    {!unscoredRun && legacyUnscored?.length ? <section className="stack"><h3>{labels.unscoredRun}</h3>
      <FunctionResults cases={legacyUnscored} locale={locale} overrides={unscoredOverrides} />
    </section> : null}
  </div>;
}

function FunctionResults({ cases, locale, overrides }: { cases: HomeworkTestResult[]; locale: CodingHomeworkLocale; overrides?: Overrides }) {
  const id = useId();
  const [selection, setSelection] = useState("");
  const labels = testRunLabels[locale];
  const functions = new Map<string, Array<{ test: HomeworkTestResult; index: number }>>();
  cases.forEach((test, index) => {
    const key = JSON.stringify([test.filePath, test.name]);
    const group = functions.get(key);
    const entry = { test, index };
    if (group) group.push(entry);
    else functions.set(key, [entry]);
  });
  const active = functions.has(selection) ? selection : functions.keys().next().value;
  if (active === undefined) return null;
  const panelId = id + "-panel";
  const results = functions.get(active)!;
  const change = overrides?.change;
  return <div className="settings-layout homework-test-run-layout">
    <SideNavigation ariaLabel={labels.functions} items={[...functions].map(([key, tests]) => ({ id: key, label: tests[0].test.name,
      text: `${tests[0].test.filePath} · ${tests.filter(({ test, index }) => homeworkTestPassed(test, overrides?.values?.[index])).length}/${tests.length}`, isActive: key === active }))}
      tabs={{ idPrefix: id, panelId, onSelect: setSelection }} />
    <section id={panelId} role="tabpanel" aria-labelledby={sideNavigationItemId(id, active)} tabIndex={0} className="stack homework-test-run-cases">
      {results.map(({ test, index }) => <TestRunCase key={index} test={test} locale={locale} override={overrides?.values?.[index]}
        onOverride={change && (value => change(index, value))} />)}
    </section>
  </div>;
}

function TestRunCase({ test, locale, override, onOverride }: {
  test: HomeworkTestResult; locale: CodingHomeworkLocale; override?: HomeworkTestOverrides[string]; onOverride?: (value: HomeworkTestOverrides[string] | undefined) => void;
}) {
  const labels = testRunLabels[locale], copy = homeworkRubricCopy(locale);
  const review = reviewTestLabels[locale], passed = homeworkTestPassed(test, override);
  const recorded = test.execution === null ? labels.notRun : test.passed ? copy.passed : copy.failed;
  const status = override ? passed ? copy.passed : copy.failed : recorded;
  return <section className="inline-panel stack homework-test-run-case">
    <header className="row wrap homework-test-run-heading">
      <h4>{test.title}</h4>
      <span className={`status-pill ${passed ? "is-enabled" : !override && test.execution === null ? "is-neutral" : "is-disabled"}`}>{status}</span>
      {test.weight === 0 && <span className="status-pill is-neutral">{labels.unscored}</span>}
      {override && <small className="muted">{review.recorded} · {recorded}</small>}
      {onOverride && <label className="row homework-test-override"><span>{review.override}</span>
        <select value={override ?? ""} onChange={event => {
          const value = event.currentTarget.value;
          onOverride(value === "passed" || value === "failed" ? value : undefined);
        }}><option value="">{review.automatic}</option><option value="passed">{copy.passed}</option><option value="failed">{copy.failed}</option></select>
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
