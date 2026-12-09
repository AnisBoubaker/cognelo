"use client";

import { formatZonedDateTime, SideNavigation, sideNavigationItemId, useApplicationTime } from "@cognelo/activity-ui";
import { useId, useState } from "react";
import type { HomeworkTestExecution, HomeworkTestResult, HomeworkTestRun } from "../function-tests";
import type { CodingHomeworkLocale } from "./messages";
import { homeworkRubricCopy } from "./rubric-copy";

export const testRunLabels = {
  en: { tab: "Test results", latest: "Latest test run", functions: "Tested functions", empty: "No test run has been recorded for this submission.", legacy: "Only pass and fail results were saved for this run.", unscored: "Unscored", unscoredRun: "Saved unscored test results", scoredRun: "Saved grading test results", expected: "Expected output", actual: "Actual output", noOutput: "No output", notRun: "Not run", compiler: "Compiler output", stderr: "Standard error", referenceFailed: "Teacher solution failed", interrupted: "The test run stopped before it finished.", exact: "Exact output", contains_lines: "Contains lines", regex: "Regular expression", missing: "The submitted function is missing.", ambiguous: "The submission contains more than one matching function.", signature: "The submitted function signature differs from the reference." },
  fr: { tab: "Résultats des tests", latest: "Dernière exécution des tests", functions: "Fonctions testées", empty: "Aucune exécution de tests n’a été enregistrée pour cette remise.", legacy: "Seuls les résultats de réussite et d’échec ont été enregistrés pour cette exécution.", unscored: "Non noté", unscoredRun: "Résultats enregistrés des tests non notés", scoredRun: "Résultats enregistrés des tests de notation", expected: "Sortie attendue", actual: "Sortie obtenue", noOutput: "Aucune sortie", notRun: "Non exécuté", compiler: "Sortie du compilateur", stderr: "Sortie d’erreur", referenceFailed: "Échec de la solution enseignante", interrupted: "L’exécution des tests s’est arrêtée avant la fin.", exact: "Sortie exacte", contains_lines: "Contient les lignes", regex: "Expression régulière", missing: "La fonction est absente de la remise.", ambiguous: "La remise contient plusieurs fonctions correspondantes.", signature: "La signature de la fonction soumise diffère de celle de référence." },
  zh: { tab: "测试结果", latest: "最近一次测试", functions: "已测试的函数", empty: "此提交没有已保存的测试运行。", legacy: "此次运行只保存了通过或失败的结果。", unscored: "不计分", unscoredRun: "已保存的不计分测试结果", scoredRun: "已保存的评分测试结果", expected: "预期输出", actual: "实际输出", noOutput: "无输出", notRun: "未运行", compiler: "编译器输出", stderr: "标准错误", referenceFailed: "教师解答未通过", interrupted: "测试运行提前停止。", exact: "完全匹配的输出", contains_lines: "包含指定行", regex: "正则表达式", missing: "提交中缺少该函数。", ambiguous: "提交中有多个匹配的函数。", signature: "提交的函数签名与参考签名不同。" },
  ar: { tab: "نتائج الاختبارات", latest: "آخر تشغيل للاختبارات", functions: "الدوال المختبرة", empty: "لم يُسجّل تشغيل للاختبارات لهذا التسليم.", legacy: "حُفظت نتائج النجاح والفشل فقط لهذا التشغيل.", unscored: "بلا درجة", unscoredRun: "النتائج المحفوظة للاختبارات غير المحتسبة", scoredRun: "النتائج المحفوظة لاختبارات التقييم", expected: "الناتج المتوقع", actual: "الناتج الفعلي", noOutput: "لا يوجد ناتج", notRun: "لم يُشغّل", compiler: "مخرجات المترجم", stderr: "مخرجات الخطأ القياسية", referenceFailed: "أخفق حل المدرّس", interrupted: "توقف تشغيل الاختبارات قبل اكتماله.", exact: "تطابق الناتج", contains_lines: "يحتوي على الأسطر", regex: "تعبير نمطي", missing: "الدالة غير موجودة في التسليم.", ambiguous: "يحتوي التسليم على أكثر من دالة مطابقة.", signature: "يختلف توقيع الدالة المسلّمة عن التوقيع المرجعي." }
};

type Labels = typeof testRunLabels.en;

export function savedHomeworkTestRun(value: unknown): HomeworkTestRun | undefined {
  if (value && typeof value === "object" && "finishedAt" in value && typeof value.finishedAt === "string" && "cases" in value && Array.isArray(value.cases)) {
    return value as HomeworkTestRun;
  }
}

export function HomeworkTestRunPanel({ run, legacyScored, legacyUnscored, locale }: {
  run?: HomeworkTestRun; legacyScored?: HomeworkTestResult[]; legacyUnscored?: HomeworkTestResult[]; locale: CodingHomeworkLocale;
}) {
  const labels = testRunLabels[locale];
  const { timeZone } = useApplicationTime();
  if (run) return <div className="stack">
    <div className="row wrap homework-test-run-heading"><h3>{labels.latest}</h3><time className="muted" dateTime={run.finishedAt}>{formatZonedDateTime(run.finishedAt, timeZone, locale)}</time></div>
    {run.interrupted && <p className="inline-panel">{run.error || labels.interrupted}</p>}
    <FunctionResults cases={run.cases} locale={locale} />
  </div>;
  if (!legacyScored?.length && !legacyUnscored?.length) return <p className="muted">{labels.empty}</p>;
  return <div className="stack">
    <p className="muted">{labels.legacy}</p>
    {legacyScored?.length ? <section className="stack"><h3>{labels.scoredRun}</h3><FunctionResults cases={legacyScored} locale={locale} /></section> : null}
    {legacyUnscored?.length ? <section className="stack"><h3>{labels.unscoredRun}</h3><FunctionResults cases={legacyUnscored} locale={locale} /></section> : null}
  </div>;
}

function FunctionResults({ cases, locale }: { cases: HomeworkTestResult[]; locale: CodingHomeworkLocale }) {
  const id = useId();
  const [selection, setSelection] = useState("");
  const labels = testRunLabels[locale];
  const functions = new Map<string, HomeworkTestResult[]>();
  for (const result of cases) {
    const key = JSON.stringify([result.filePath, result.name]);
    const group = functions.get(key);
    if (group) group.push(result);
    else functions.set(key, [result]);
  }
  const active = functions.has(selection) ? selection : functions.keys().next().value;
  if (active === undefined) return null;
  const panelId = id + "-panel";
  const results = functions.get(active)!;
  return <div className="settings-layout homework-test-run-layout">
    <SideNavigation ariaLabel={labels.functions} items={[...functions].map(([key, tests]) => ({ id: key, label: tests[0].name,
      text: `${tests[0].filePath} · ${tests.filter(test => test.passed).length}/${tests.length}`, isActive: key === active }))}
      tabs={{ idPrefix: id, panelId, onSelect: setSelection }} />
    <section id={panelId} role="tabpanel" aria-labelledby={sideNavigationItemId(id, active)} tabIndex={0} className="stack homework-test-run-cases">
      {results.map((test, index) => <TestRunCase key={index} test={test} locale={locale} />)}
    </section>
  </div>;
}

function TestRunCase({ test, locale }: { test: HomeworkTestResult; locale: CodingHomeworkLocale }) {
  const labels = testRunLabels[locale], copy = homeworkRubricCopy(locale);
  const status = test.execution === null ? labels.notRun : test.passed ? copy.passed : copy.failed;
  return <section className="inline-panel stack homework-test-run-case">
    <header className="row wrap homework-test-run-heading">
      <h4>{test.title}</h4>
      <span className={`status-pill ${test.passed ? "is-enabled" : test.execution === null ? "is-neutral" : "is-disabled"}`}>{status}</span>
      {test.weight === 0 && <span className="status-pill is-neutral">{labels.unscored}</span>}
    </header>
    {test.expectedOutput !== undefined && <div className="homework-test-run-outputs">
      <RunOutput label={labels.expected} value={test.expectedOutput} empty={labels.noOutput} note={labels[test.outputMatchMode ?? "exact"]} />
      <RunOutput label={labels.actual} value={test.execution?.output} empty={test.execution ? labels.noOutput : labels.notRun} />
    </div>}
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
