"use client";
import { useEffect, useRef, useState } from "react";
import { ActionIcon, AuthoringSection, ProgressDialog, useNotifications } from "@cognelo/activity-ui";
import { functionSuiteSchema, type HomeworkFunctionCase, type HomeworkFunctionSuite } from "../function-tests";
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
type Target = Pick<HomeworkFunctionSuite, "filePath" | "name">;
const key = (target: Target) => target.filePath + ":" + target.name;

export function HomeworkFunctionTests({ locale, suites, onChange, required, language, prompt, request, disabled }: {
  locale: keyof typeof labels; suites: HomeworkFunctionSuite[]; onChange: (suites: HomeworkFunctionSuite[]) => void;
  required: { name: string; filePath?: string; required?: boolean }[]; language: string; prompt: string; request?: HomeworkRequest; disabled: boolean;
}) {
  const { title, targetLabel, empty, weight, add, generate, validate, testName, code, stdin, output, remove, pass, fail, cancel, help, removeSuite } = labels[locale];
  const { error: notifyError } = useNotifications();
  const [catalog, setCatalog] = useState<TeacherSolutionSelection["functions"]>([]);
  const [selected, setSelected] = useState(""), [busy, setBusy] = useState(""), [results, setResults] = useState<boolean[]>([]);
  const active = useRef<AbortController | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    request?.<TeacherSolutionSelection>("teacher-solution", { signal: controller.signal }).then(data => { if (!controller.signal.aborted) setCatalog(data.functions); })
      .catch(error => { if (!controller.signal.aborted) notifyError(error.message); });
    return () => { controller.abort(); active.current?.abort(); };
  }, [request, notifyError]);
  const available = catalog.filter(fn => required.some(r => r.required !== false && r.name === fn.functionName && (!r.filePath || r.filePath === fn.sourcePath)))
    .map(fn => ({ filePath: fn.sourcePath, name: fn.functionName }));
  const targets = [...available, ...suites.filter(s => !available.some(t => key(t) === key(s)))];
  const target = targets.find(t => key(t) === selected) ?? targets[0];
  const suite = target && (suites.find(s => key(s) === key(target)) ?? { ...target, weight: 1, cases: [] });
  const write = (next: HomeworkFunctionSuite) => {
    setResults([]);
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
        if (!controller.signal.aborted) write({ ...suite, cases: [...suite.cases, ...cases.slice(0, 12 - suite.cases.length)] });
      } else {
        const response = await request<{ results: boolean[] }>("validate-function-tests", options);
        if (!controller.signal.aborted) setResults(response.results);
      }
    } catch (error) { if (!controller.signal.aborted) notifyError(error instanceof Error ? error.message : fail); }
    finally { if (!controller.signal.aborted) { active.current = null; setBusy(""); } }
  }
  return <AuthoringSection title={title} icon="review" tone="violet">
    {!target || !suite ? <p>{empty}</p> : <>
      <label className="field"><span>{targetLabel}</span><select aria-label={targetLabel} value={key(target)} onChange={e => { setSelected(e.target.value); setResults([]); }}>{targets.map(t => <option key={key(t)} value={key(t)}>{t.name} · {t.filePath}</option>)}</select></label>
      <div className="row wrap">
        <button type="button" disabled={disabled || suite.cases.length >= 12} onClick={() => write({ ...suite, cases: [...suite.cases, { title: "", code: "", stdin: "", expectedOutput: "" }] })}><ActionIcon name="add" />{add}</button>
        <button type="button" disabled={disabled || !request || suite.cases.length >= 12} onClick={() => void run(true)}><ActionIcon name="generate" />{generate}</button>
        <button type="button" disabled={disabled || !request || !functionSuiteSchema.safeParse(suite).success} onClick={() => void run(false)}>{validate}</button>
      </div>
      {suite.cases.length > 0 && <label className="field"><span>{weight}</span><input type="number" min={1} max={100} disabled={disabled} value={suite.weight} onChange={e => write({ ...suite, weight: Number(e.target.value) })} /></label>}
      {suite.cases.map((test, i) => {
        const change = (field: keyof HomeworkFunctionCase, value: string) => write({ ...suite, cases: suite.cases.map((old, j) => j === i ? { ...old, [field]: value } : old) });
        return <section className="inline-panel stack" key={i}>
          <div className="row wrap"><strong>{test.title || testName + " " + (i + 1)}</strong>{results[i] !== undefined && <strong role="status">{results[i] ? pass : fail}</strong>}
            <button type="button" disabled={disabled} onClick={() => write({ ...suite, cases: suite.cases.filter((_, j) => i !== j) })}>{remove}</button></div>
          <label className="field"><span>{testName}</span><input value={test.title} maxLength={160} disabled={disabled} onChange={e => change("title", e.target.value)} /></label>
          <label className="field"><span>{code} · {language}</span><small>{help}</small><textarea translate="no" spellCheck={false} rows={4} value={test.code} maxLength={8000} disabled={disabled} onChange={e => change("code", e.target.value)} /></label>
          <div className="settings-grid">{(["stdin", "expectedOutput"] as const).map(field => <label className="field" key={field}><span>{field === "stdin" ? stdin : output}</span><textarea translate="no" spellCheck={false} value={test[field]} maxLength={8000} disabled={disabled} onChange={e => change(field, e.target.value)} /></label>)}</div>
        </section>;
      })}
      {!available.some(t => key(t) === key(target)) && <button type="button" onClick={() => write({ ...suite, cases: [] })}>{removeSuite}</button>}
    </>}
    <ProgressDialog open={!!busy} title={busy} progressLabel={busy} cancelLabel={cancel} onCancel={() => { active.current?.abort(); active.current = null; setBusy(""); }} />
  </AuthoringSection>;
}
