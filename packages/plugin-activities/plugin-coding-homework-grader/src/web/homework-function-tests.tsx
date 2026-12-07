"use client";
import { useEffect, useId, useRef, useState } from "react";
import { ActionIcon, AuthoringSection, ProgressDialog, useNotifications } from "@cognelo/activity-ui";
import { isProvided, type ProvidedTargets } from "../provided-targets";
import { functionSuiteSchema, type HomeworkFunctionCase, type HomeworkFunctionSuite, type HomeworkReferenceDiagnostic } from "../function-tests";
import type { TeacherSolutionSelection } from "../teacher-solution-selection";
import type { HomeworkRequest } from "./workflow-types";

const labels = {
  en: {
    title: "Function tests",
    targetLabel: "Required function",
    empty: "Select required functions from the teacher solution to add tests.",
    weight: "Function weight",
    add: "Add test",
    generate: "Generate tests with AI",
    validate: "Check with teacher solution",
    testName: "Test name",
    code: "Test code",
    stdin: "Standard input",
    output: "Expected output",
    remove: "Remove test",
    pass: "Passed",
    fail: "Failed",
    cancel: "Cancel",
    help: "Call the selected function and print the result.",
    removeSuite: "Remove suite"
  },
  fr: {
    title: "Tests des fonctions",
    targetLabel: "Fonction obligatoire",
    empty: "Sélectionnez des fonctions obligatoires dans la solution enseignante pour ajouter des tests.",
    weight: "Poids de la fonction",
    add: "Ajouter un test",
    generate: "Générer des tests avec l’IA",
    validate: "Vérifier avec la solution enseignante",
    testName: "Nom du test",
    code: "Code du test",
    stdin: "Entrée standard",
    output: "Sortie attendue",
    remove: "Supprimer le test",
    pass: "Réussi",
    fail: "Échoué",
    cancel: "Annuler",
    help: "Appelez la fonction sélectionnée et affichez le résultat.",
    removeSuite: "Supprimer la série"
  },
  zh: {
    title: "函数测试",
    targetLabel: "必需函数",
    empty: "请先在教师解答中选择必需函数。",
    weight: "函数权重",
    add: "添加测试",
    generate: "用 AI 生成测试",
    validate: "检查教师解答",
    testName: "测试名称",
    code: "测试代码",
    stdin: "标准输入",
    output: "预期输出",
    remove: "删除测试",
    pass: "通过",
    fail: "失败",
    cancel: "取消",
    help: "调用所选函数并打印结果。",
    removeSuite: "删除测试组"
  },
  ar: {
    title: "اختبارات الدوال",
    targetLabel: "الدالة المطلوبة",
    empty: "اختر الدوال المطلوبة من حل المدرّس لإضافة الاختبارات.",
    weight: "وزن الدالة",
    add: "إضافة اختبار",
    generate: "توليد اختبارات بالذكاء الاصطناعي",
    validate: "التحقق بحل المدرّس",
    testName: "اسم الاختبار",
    code: "شفرة الاختبار",
    stdin: "الدخل القياسي",
    output: "الخرج المتوقع",
    remove: "حذف الاختبار",
    pass: "نجح",
    fail: "فشل",
    cancel: "إلغاء",
    help: "استدع الدالة المحددة واطبع النتيجة.",
    removeSuite: "حذف المجموعة"
  }
};
const testCopy = {
  en: { actual: "Actual output", noOutput: "No output", exact: "Exact output", contains_lines: "Contains lines", regex: "Regular expression", mode: "Output matching", ordered: "Match lines in order", regexHelp: "Use an RE2 pattern. Use ^ and $ to match the whole output.", literalHelp: "Enter one literal per line. Extra output is allowed.", pattern: "Output pattern", back: "Back to tests", unchecked: "Not checked", tests: "tests", test: "test", search: "Find a function", none: "No tests yet", noMatches: "No matching functions", status: "Reference check", list: "Test cases", review: "Review failed test" },
  fr: { actual: "Sortie obtenue", noOutput: "Aucune sortie", exact: "Sortie exacte", contains_lines: "Contient les lignes", regex: "Expression régulière", mode: "Comparaison de la sortie", ordered: "Respecter l’ordre des lignes", regexHelp: "Utilisez un motif RE2. Utilisez ^ et $ pour vérifier toute la sortie.", literalHelp: "Saisissez un texte par ligne. Les sorties supplémentaires sont acceptées.", pattern: "Motif de sortie", back: "Retour aux tests", unchecked: "Non vérifié", tests: "tests", test: "test", search: "Rechercher une fonction", none: "Aucun test", noMatches: "Aucune fonction correspondante", status: "Vérification", list: "Cas de test", review: "Examiner le test échoué" },
  zh: { actual: "实际输出", noOutput: "无输出", exact: "精确输出", contains_lines: "包含指定行", regex: "正则表达式", mode: "输出匹配", ordered: "按顺序匹配", regexHelp: "使用 RE2 模式，用 ^ 和 $ 匹配整个输出。", literalHelp: "每行输入一段文字，允许额外输出。", pattern: "输出模式", back: "返回测试", unchecked: "未检查", tests: "项测试", test: "项测试", search: "查找函数", none: "暂无测试", noMatches: "没有匹配的函数", status: "参考检查", list: "测试用例", review: "查看失败用例" },
  ar: { actual: "الخرج الفعلي", noOutput: "لا يوجد خرج", exact: "خرج مطابق", contains_lines: "يحتوي على أسطر", regex: "تعبير نمطي", mode: "مطابقة الخرج", ordered: "مطابقة الأسطر بالترتيب", regexHelp: "استخدم نمط RE2. استخدم ^ و $ لمطابقة الخرج كله.", literalHelp: "أدخل نصًا في كل سطر. يُسمح بخرج إضافي.", pattern: "نمط الخرج", back: "العودة إلى الاختبارات", unchecked: "لم يُفحص", tests: "اختبارات", test: "اختبار", search: "البحث عن دالة", none: "لا توجد اختبارات", noMatches: "لا توجد دوال مطابقة", status: "فحص الحل", list: "حالات الاختبار", review: "مراجعة الاختبار الفاشل" }
};
type Target = Pick<HomeworkFunctionSuite, "filePath" | "name">;
const key = (target: Target) => target.filePath + ":" + target.name;

export function HomeworkFunctionTests({ locale, suites, onChange, required, exclusions, language, prompt, request, disabled }: {
  locale: keyof typeof labels; suites: HomeworkFunctionSuite[]; onChange: (suites: HomeworkFunctionSuite[]) => void;
  exclusions: ProvidedTargets; required: { name: string; filePath?: string; required?: boolean }[]; language: string; prompt: string; request?: HomeworkRequest; disabled: boolean;
}) {
  const { title, targetLabel, empty, weight, add, generate, validate, testName, code, stdin, output, remove, pass, fail, cancel, help, removeSuite } = labels[locale];
  const { error: notifyError } = useNotifications();
  const [catalog, setCatalog] = useState<TeacherSolutionSelection["functions"]>([]);
  const t = testCopy[locale], id = useId();
  const [filter, setFilter] = useState(""), [editing, setEditing] = useState<number | null>(null);
  type Check = { results: boolean[]; diagnostics?: Array<HomeworkReferenceDiagnostic | null> };
  const [checks, setChecks] = useState<Record<string, { cases: string } & Check>>({});
  const [selected, setSelected] = useState(""), [busy, setBusy] = useState("");
  const active = useRef<AbortController | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    request?.<TeacherSolutionSelection>("teacher-solution", { signal: controller.signal }).then(data => { if (!controller.signal.aborted) setCatalog(data.functions); })
      .catch(error => { if (!controller.signal.aborted) notifyError(error.message); });
    return () => { controller.abort(); active.current?.abort(); };
  }, [request, notifyError]);
  const available = catalog.filter(fn => !isProvided(exclusions, fn.sourcePath, fn.functionName) && required.some(r => r.required !== false && r.name === fn.functionName && (!r.filePath || r.filePath === fn.sourcePath)))
    .map(fn => ({ filePath: fn.sourcePath, name: fn.functionName }));
  const targets = [...available, ...suites.filter(s => !isProvided(exclusions, s.filePath, s.name) && !available.some(t => key(t) === key(s)))];
  const matches = targets.filter(item => key(item).toLocaleLowerCase().includes(filter.trim().toLocaleLowerCase()));
  const target = matches.find(t => key(t) === selected) ?? matches[0];
  const paths = [...new Set(matches.map(item => item.filePath))];
  const countLabel = (n: number) => n + " " + (n === 1 ? t.test : t.tests);
  const suite = target && (suites.find(s => key(s) === key(target)) ?? { ...target, weight: 1, cases: [] });
  const snapshot = suite && checks[key(suite)];
  const results = snapshot && snapshot.cases === JSON.stringify(suite.cases) ? snapshot.results : [];
  const diagnostic = editing !== null && results[editing] === false ? snapshot?.diagnostics?.[editing] : null;
  const current = editing === null ? undefined : suite?.cases[editing];
  const failed = results.indexOf(false);
  const open = (index: number | null) => {
    setEditing(index);
    requestAnimationFrame(() => document.getElementById(id + (index === null ? "-overview" : "-name"))?.focus());
  };
  const write = (next: HomeworkFunctionSuite) => {

    const others = suites.filter(s => key(s) !== key(next));
    onChange(next.cases.length ? [...others, next] : others);
  };
  async function run(generating: boolean) {
    if (!request || !suite || active.current) return;
    const controller = new AbortController(); active.current = controller; setBusy(generating ? generate : validate);
    try {
      const options = { method: "POST", signal: controller.signal, body: JSON.stringify(generating ? { filePath: suite.filePath, name: suite.name, prompt } : suite) };
      if (generating) {
        const { cases } = await request<{ cases: HomeworkFunctionCase[] }>("generate-function-tests", options);
        if (!controller.signal.aborted) { write({ ...suite, cases: [...suite.cases, ...cases.slice(0, 12 - suite.cases.length)] }); open(suite.cases.length); }
      } else {
        const response = await request<Check>("validate-function-tests", options);
        if (!controller.signal.aborted) setChecks(previous => ({ ...previous, [key(suite)]: { cases: JSON.stringify(suite.cases), ...response } }));
      }
    } catch (error) { if (!controller.signal.aborted) notifyError(error instanceof Error ? error.message : fail); }
    finally { if (!controller.signal.aborted) { active.current = null; setBusy(""); } }
  }
  function change(patch: Partial<HomeworkFunctionCase>) {
    if (suite && editing !== null) write({ ...suite, cases: suite.cases.map((item, index) => index === editing ? { ...item, ...patch } : item) });
  }
  const status = (index: number) => <span className="hw-test-status" data-result={String(results[index])}>{results[index] === undefined ? t.unchecked : results[index] ? pass : fail}</span>;
  return <AuthoringSection title={title} icon="review" tone="violet">
    {!targets.length ? <p>{empty}</p> : <>
      <div className="hw-test-picker">
        {targets.length > 8 && <label className="field"><span>{t.search}</span><input type="search" value={filter} onChange={e => { setFilter(e.target.value); setEditing(null); }} /></label>}
        <label className="field"><span>{targetLabel}</span><select aria-label={targetLabel} value={target ? key(target) : ""} onChange={e => { setSelected(e.target.value); setEditing(null); }}>
          {!matches.length && <option value="">{t.noMatches}</option>}
          {paths.map(path => <optgroup key={path} label={path}>{matches.filter(item => item.filePath === path).map(item => <option key={key(item)} value={key(item)}>{item.name} · {countLabel(suites.find(s => key(s) === key(item))?.cases.length ?? 0)}</option>)}</optgroup>)}
        </select></label>
        {suite && suite.cases.length > 0 && <label className="field hw-test-weight"><span>{weight}</span><input type="number" min={1} max={100} disabled={disabled} value={suite.weight} onChange={e => write({ ...suite, weight: Number(e.target.value) })} /></label>}
      </div>
      {target && suite && <>
        <div className="row wrap hw-test-actions">
          <button type="button" disabled={disabled || suite.cases.length >= 12} onClick={() => { write({ ...suite, cases: [...suite.cases, { title: "", code: "", stdin: "", expectedOutput: "" }] }); open(suite.cases.length); }}><ActionIcon name="add" />{add}</button>
          <button type="button" disabled={disabled || !request || suite.cases.length >= 12} onClick={() => void run(true)}><ActionIcon name="generate" />{generate}</button>
          <button type="button" disabled={disabled || !request || !functionSuiteSchema.safeParse(suite).success} onClick={() => void run(false)}><ActionIcon name="review" />{validate}</button>
        </div>
        {current && editing !== null ? <section className="hw-test-panel">
          <header className="hw-test-head"><button type="button" onClick={() => open(null)}><ActionIcon name="back" />{t.back}</button>{status(editing)}</header>
          <div className="hw-test-fields">
            {diagnostic && <section className="hw-test-diagnostic" role="status"><strong>{fail}{diagnostic.status && " · " + diagnostic.status}</strong><small>{t.actual}</small><pre dir="ltr">{diagnostic.output || t.noOutput}</pre>{diagnostic.error && <pre dir="ltr">{diagnostic.error}</pre>}</section>}
            <div className="settings-grid"><label className="field"><span>{testName}</span><input id={id + "-name"} value={current.title} maxLength={160} disabled={disabled} onChange={e => change({ title: e.target.value })} /></label>
              <label className="field"><span>{t.mode}</span><select aria-label={t.mode} disabled={disabled} value={current.outputMatchMode ?? "exact"} onChange={e => change({ outputMatchMode: e.target.value as HomeworkFunctionCase["outputMatchMode"] })}>
                {(["exact","contains_lines","regex"] as const).map(mode => <option key={mode} value={mode}>{t[mode]}</option>)}</select></label></div>
            <label className="field"><span>{code} · {language}</span><small>{help}</small><textarea translate="no" dir="ltr" spellCheck={false} rows={4} value={current.code} maxLength={8000} disabled={disabled} onChange={e => change({ code: e.target.value })} /></label>
            <div className="settings-grid"><label className="field"><span>{stdin}</span><textarea aria-label={stdin} translate="no" dir="ltr" spellCheck={false} rows={4} maxLength={8000} value={current.stdin} disabled={disabled} onChange={e => change({ stdin: e.target.value })} /></label>
              <label className="field"><span>{current.outputMatchMode === "regex" ? t.pattern : output}</span><textarea aria-label={current.outputMatchMode === "regex" ? t.pattern : output} translate="no" dir="ltr" spellCheck={false} rows={4} value={current.expectedOutput} maxLength={current.outputMatchMode === "regex" ? 4000 : 8000} disabled={disabled} onChange={e => change({ expectedOutput: e.target.value })} /></label></div>
            {current.outputMatchMode === "contains_lines" && <><small>{t.literalHelp}</small><label className="hw-test-order"><input type="checkbox" disabled={disabled} checked={!!current.containsLinesOrderMatters} onChange={e => change({ containsLinesOrderMatters: e.target.checked })} />{t.ordered}</label></>}
            {current.outputMatchMode === "regex" && <small>{t.regexHelp}</small>}
            <div><button type="button" disabled={disabled} onClick={() => { write({ ...suite, cases: suite.cases.filter((_, i) => i !== editing) }); open(null); }}><ActionIcon name="remove" />{remove}</button></div>
          </div>
        </section> : <section className="hw-test-panel">
          <header className="hw-test-head"><div><small>{target.filePath}</small><h4 id={id + "-overview"} tabIndex={-1}>{target.name} <span>{countLabel(suite.cases.length)}</span></h4></div>{failed >= 0 && <button type="button" onClick={() => open(failed)}>{t.review}</button>}</header>
          {suite.cases.length > 0 && <div className="hw-test-columns" aria-hidden="true"><span>{testName}</span><span>{t.mode}</span><span>{t.status}</span><span /></div>}
          {suite.cases.length ? <ul className="hw-test-list" aria-label={t.list}>{suite.cases.map((item, i) => <li key={i}><button type="button" onClick={() => open(i)}>
            <strong>{item.title || testName + " " + (i + 1)}</strong><small>{t[item.outputMatchMode ?? "exact"]}</small>{status(i)}<ActionIcon name="edit" size={15} />
          </button></li>)}</ul> : <p className="hw-test-empty">{t.none}</p>}
        </section>}
        {!available.some(item => key(item) === key(target)) && <button type="button" disabled={disabled} onClick={() => { write({ ...suite, cases: [] }); setEditing(null); }}>{removeSuite}</button>}
      </>}
    </>}
    <ProgressDialog open={!!busy} title={busy} progressLabel={busy} cancelLabel={cancel} onCancel={() => { active.current?.abort(); active.current = null; setBusy(""); }} />
  </AuthoringSection>;
}
