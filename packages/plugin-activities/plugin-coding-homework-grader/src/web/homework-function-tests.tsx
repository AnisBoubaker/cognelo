"use client";
import { createPortal } from "react-dom";
import { HomeworkFunctionPicker } from "./homework-function-picker";
import { HomeworkTestDialog } from "./homework-test-dialog";
import { useEffect, useId, useRef, useState } from "react";
import { ActionIcon, AuthoringSection, CodeEditor, HelpLabel, ProgressDialog, useNotifications } from "@cognelo/activity-ui";
import { isProvided, type ProvidedTargets } from "../provided-targets";
import { usesGenerationReview, authoredFunctionCaseSchema, functionSuiteSchema, homeworkGenerationOptions, homeworkTestGenerationTimeoutMs, type HomeworkTestGenerationProgress, maxHomeworkCases, maxHomeworkCasesPerFunction, maxHomeworkSuites, maxHomeworkTestDirectivesLength, type HomeworkGenerationOptions, type HomeworkFunctionCase, type HomeworkFunctionSuite, type HomeworkConformance, type HomeworkReferenceCheck } from "../function-tests";
import type { TeacherSolutionSelection } from "../teacher-solution-selection";
import type { HomeworkRequest } from "./workflow-types";

const labels = {
  en: {
    title: "Function tests",
    targetLabel: "Required function",
    empty: "Select required functions from the teacher solution to add tests.",
    weight: "Function weight",
    weightHint: "Weight 0 runs and reports the tests without affecting the grade.",
    optionWeight: "Weight",
    noWeight: "No weight",
    functionName: "Function",
    testCount: "Tests",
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
    weightHint: "Avec un poids de 0, les tests sont exécutés et leurs résultats sont affichés sans effet sur la note.",
    optionWeight: "Poids",
    noWeight: "Sans poids",
    functionName: "Fonction",
    testCount: "Tests",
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
    weightHint: "权重为 0 时仍运行测试并显示结果，但不计入成绩。",
    optionWeight: "权重",
    noWeight: "无权重",
    functionName: "函数",
    testCount: "测试",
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
    weightHint: "عندما يكون الوزن 0، تُشغّل الاختبارات وتُعرض نتائجها دون التأثير على الدرجة.",
    optionWeight: "الوزن",
    noWeight: "بلا وزن",
    functionName: "الدالة",
    testCount: "الاختبارات",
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
  en: { up: "Move test up", down: "Move test down", actual: "Actual output", noOutput: "No output", exact: "Exact output", contains_lines: "Contains lines", regex: "Regular expression", mode: "Output matching", ordered: "Match lines in order", regexHelp: "Use an RE2 pattern. Use ^ and $ to match the whole output.", literalHelp: "Enter one literal per line. Extra output is allowed.", pattern: "Output pattern", unchecked: "Not checked", tests: "tests", test: "test", search: "Find a function", none: "No tests yet", noMatches: "No matching functions", status: "Reference check", list: "Test cases", review: "Review failed test" },
  fr: { up: "Monter le test", down: "Descendre le test", actual: "Sortie obtenue", noOutput: "Aucune sortie", exact: "Sortie exacte", contains_lines: "Contient les lignes", regex: "Expression régulière", mode: "Comparaison de la sortie", ordered: "Respecter l’ordre des lignes", regexHelp: "Utilisez un motif RE2. Utilisez ^ et $ pour vérifier toute la sortie.", literalHelp: "Saisissez un texte par ligne. Les sorties supplémentaires sont acceptées.", pattern: "Motif de sortie", unchecked: "Non vérifié", tests: "tests", test: "test", search: "Rechercher une fonction", none: "Aucun test", noMatches: "Aucune fonction correspondante", status: "Vérification", list: "Cas de test", review: "Examiner le test échoué" },
  zh: { up: "上移测试", down: "下移测试", actual: "实际输出", noOutput: "无输出", exact: "精确输出", contains_lines: "包含指定行", regex: "正则表达式", mode: "输出匹配", ordered: "按顺序匹配", regexHelp: "使用 RE2 模式，用 ^ 和 $ 匹配整个输出。", literalHelp: "每行输入一段文字，允许额外输出。", pattern: "输出模式", unchecked: "未检查", tests: "项测试", test: "项测试", search: "查找函数", none: "暂无测试", noMatches: "没有匹配的函数", status: "参考检查", list: "测试用例", review: "查看失败用例" },
  ar: { up: "نقل الاختبار لأعلى", down: "نقل الاختبار لأسفل", actual: "الخرج الفعلي", noOutput: "لا يوجد خرج", exact: "خرج مطابق", contains_lines: "يحتوي على أسطر", regex: "تعبير نمطي", mode: "مطابقة الخرج", ordered: "مطابقة الأسطر بالترتيب", regexHelp: "استخدم نمط RE2. استخدم ^ و $ لمطابقة الخرج كله.", literalHelp: "أدخل نصًا في كل سطر. يُسمح بخرج إضافي.", pattern: "نمط الخرج", unchecked: "لم يُفحص", tests: "اختبارات", test: "اختبار", search: "البحث عن دالة", none: "لا توجد اختبارات", noMatches: "لا توجد دوال مطابقة", status: "فحص الحل", list: "حالات الاختبار", review: "مراجعة الاختبار الفاشل" }
};
const dialogCopy = {
  en: { requirements: "Assignment review", needs_review: "Needs teacher review", supported: "Supported by assignment", teacher_approved: "Teacher approved", approve: "Approve this test for grading", excluded: "Excluded from scoring until reviewed.", discardTitle: "Discard test changes?", discardMessage: "Your edits to this test have not been applied.", keepEditing: "Keep editing", discardChanges: "Discard changes", unavailable: "Check unavailable", checking: "Running test…", run: "Run test", stop: "Cancel run", min: "Minimum new tests", max: "Maximum new tests", directions: "Directions for the AI (optional)", range: "Choose a range from 1 to {n}.", edit: "Edit test case", apply: "Apply changes", submit: "Generate tests", badRange: "The minimum cannot exceed the maximum." },
  fr: { requirements: "Conformité à l’énoncé", needs_review: "À vérifier", supported: "Conforme à l’énoncé", teacher_approved: "Approuvé", approve: "Approuver ce test pour la notation", excluded: "Exclu de la note en attente de vérification.", discardTitle: "Abandonner les modifications du test ?", discardMessage: "Vos modifications à ce test n’ont pas été appliquées.", keepEditing: "Continuer la modification", discardChanges: "Abandonner les modifications", unavailable: "Vérification indisponible", checking: "Exécution du test…", run: "Exécuter le test", stop: "Annuler l’exécution", min: "Nombre minimal de nouveaux tests", max: "Nombre maximal de nouveaux tests", directions: "Consignes pour l’IA (facultatif)", range: "Choisissez un intervalle entre 1 et {n}.", edit: "Modifier le cas de test", apply: "Appliquer les modifications", submit: "Générer les tests", badRange: "Le minimum ne peut pas dépasser le maximum." },
  zh: { requirements: "作业要求审核", needs_review: "需要教师审核", supported: "符合作业要求", teacher_approved: "教师已批准", approve: "批准此测试用于评分", excluded: "审核前不计分。", discardTitle: "放弃测试更改？", discardMessage: "对此测试的编辑尚未应用。", keepEditing: "继续编辑", discardChanges: "放弃更改", unavailable: "无法检查", checking: "正在运行测试…", run: "运行测试", stop: "取消运行", min: "最少新增测试数", max: "最多新增测试数", directions: "给 AI 的指导（可选）", range: "请选择 1 至 {n} 之间的范围。", edit: "编辑测试用例", apply: "应用更改", submit: "生成测试", badRange: "最小值不能大于最大值。" },
  ar: { requirements: "مراجعة متطلبات الواجب", needs_review: "يتطلب مراجعة المدرّس", supported: "تدعمه متطلبات الواجب", teacher_approved: "وافق المدرّس", approve: "اعتماد الاختبار للتقييم", excluded: "مستبعد من التقييم حتى المراجعة.", discardTitle: "تجاهل تغييرات الاختبار؟", discardMessage: "لم تُطبّق تعديلاتك على هذا الاختبار بعد.", keepEditing: "متابعة التحرير", discardChanges: "تجاهل التغييرات", unavailable: "تعذّر التحقق", checking: "جارٍ تشغيل الاختبار…", run: "تشغيل الاختبار", stop: "إلغاء التشغيل", min: "الحد الأدنى للاختبارات الجديدة", max: "الحد الأقصى للاختبارات الجديدة", directions: "توجيهات للذكاء الاصطناعي (اختياري)", range: "اختر نطاقًا بين 1 و{n}.", edit: "تعديل حالة الاختبار", apply: "تطبيق التغييرات", submit: "توليد الاختبارات", badRange: "لا يمكن أن يتجاوز الحد الأدنى الحد الأقصى." }
};
const generationStatus = {
  en: { requirements: "Reading assignment requirements…", drafting: "Writing test cases…", checking: "Checking and repairing test cases…", requirementsTimeout: "The model took too long to read the assignment. Try again.", draftTimeout: "The model took too long to generate tests. Try requesting fewer tests.", interrupted: "Verification did not finish. Incomplete checks are marked for teacher review.", timeout: "Test generation timed out. Try again." },
  fr: { requirements: "Lecture des exigences de l’énoncé…", drafting: "Rédaction des cas de test…", checking: "Vérification et correction des tests…", requirementsTimeout: "Le modèle a mis trop de temps à analyser l’énoncé. Réessayez.", draftTimeout: "Le modèle a mis trop de temps à générer les tests. Demandez moins de cas.", interrupted: "La vérification est incomplète. Les cas concernés sont à vérifier.", timeout: "Le délai de génération est écoulé. Réessayez." },
  zh: { requirements: "正在读取作业要求…", drafting: "正在编写测试用例…", checking: "正在检查和修复测试用例…", requirementsTimeout: "模型读取作业要求超时，请重试。", draftTimeout: "模型生成测试超时，请减少请求的测试数。", interrupted: "验证未完成，相关测试需要教师审核。", timeout: "测试生成超时，请重试。" },
  ar: { requirements: "جارٍ قراءة متطلبات الواجب…", drafting: "جارٍ كتابة حالات الاختبار…", checking: "جارٍ التحقق من الاختبارات وإصلاحها…", requirementsTimeout: "استغرق النموذج وقتًا طويلًا لقراءة الواجب. أعد المحاولة.", draftTimeout: "استغرق النموذج وقتًا طويلًا لتوليد الاختبارات. اطلب اختبارات أقل.", interrupted: "لم يكتمل التحقق. تتطلب الاختبارات المعنية مراجعة المدرّس.", timeout: "انتهت مهلة توليد الاختبارات. أعد المحاولة." }
};
type CaseEditor = { index: number | null; initial: HomeworkFunctionCase; draft: HomeworkFunctionCase; error?: string; confirmDiscard?: boolean };

function hasCaseEdits({ initial, draft }: CaseEditor) {
  return initial.conformance?.status !== draft.conformance?.status || initial.title !== draft.title || initial.code !== draft.code || initial.stdin !== draft.stdin
    || initial.expectedOutput !== draft.expectedOutput || (initial.outputMatchMode ?? "exact") !== (draft.outputMatchMode ?? "exact")
    || Boolean(initial.containsLinesOrderMatters) !== Boolean(draft.containsLinesOrderMatters);
}

type Target = Pick<HomeworkFunctionSuite, "filePath" | "name">;
const key = (target: Target) => target.filePath + ":" + target.name;

function sameTestInputs(a: HomeworkFunctionCase, b: HomeworkFunctionCase) {
  return a.code.trim() === b.code.trim() && a.stdin === b.stdin && a.expectedOutput === b.expectedOutput
    && (a.outputMatchMode ?? "exact") === (b.outputMatchMode ?? "exact")
    && (a.outputMatchMode !== "contains_lines" || !!a.containsLinesOrderMatters === !!b.containsLinesOrderMatters);
}

export function HomeworkFunctionTests({ locale, suites, onChange, required, exclusions, language, prompt, request, disabled }: {
  locale: keyof typeof labels; suites: HomeworkFunctionSuite[]; onChange: (suites: HomeworkFunctionSuite[]) => void;
  exclusions: ProvidedTargets; required: { name: string; filePath?: string; required?: boolean }[]; language: string; prompt: string; request?: HomeworkRequest; disabled: boolean;
}) {
  const { title, targetLabel, empty, weight, add, generate, validate, testName, code, stdin, output, remove, pass, fail, cancel, help, removeSuite } = labels[locale];
  const { error: notifyError, warning: notifyWarning } = useNotifications();
  const [catalog, setCatalog] = useState<(TeacherSolutionSelection & { revision: string }) | null>(null);
  const t = testCopy[locale], dialog = dialogCopy[locale], id = useId();
  const [editor, setEditor] = useState<CaseEditor | null>(null);
  const [generation, setGeneration] = useState<{ min: string; max: string; directives: string } | null>(null);
  const [selected, setSelected] = useState(""), [busy, setBusy] = useState("");
  const active = useRef<AbortController | null>(null);
  const [progress, setProgress] = useState<HomeworkTestGenerationProgress | null>(null);
  const generationCopy = generationStatus[locale];
  const progressLabel = progress ? generationCopy[progress.stage] : busy;
  useEffect(() => {
    const controller = new AbortController();
    request?.<TeacherSolutionSelection & { revision: string }>("teacher-solution", { signal: controller.signal }).then(data => { if (!controller.signal.aborted) setCatalog(data); })
      .catch(error => { if (!controller.signal.aborted) notifyError(error.message); });
    return () => { controller.abort(); active.current?.abort(); };
  }, [request, notifyError]);
  const available = (catalog?.functions ?? []).filter(fn => !isProvided(exclusions, fn.sourcePath, fn.functionName) && required.some(r => r.required !== false && r.name === fn.functionName && (!r.filePath || r.filePath === fn.sourcePath)))
    .map(fn => ({ filePath: fn.sourcePath, name: fn.functionName }));
  const targets = [...available, ...suites.filter(s => !isProvided(exclusions, s.filePath, s.name) && !available.some(t => key(t) === key(s)))];
  const countLabel = (n: number) => n + " " + (n === 1 ? t.test : t.tests);
  const suitesByFunction = new Map(suites.map(suite => [key(suite), suite]));
  const choices = targets.map(item => {
    const suite = suitesByFunction.get(key(item));
    return { ...item, id: key(item), count: suite?.cases.length ?? 0, weight: suite?.cases.length ? suite.weight : null };
  });
  const target = choices.find(item => item.id === selected) ?? choices[0];
  const suite = target && (suitesByFunction.get(target.id) ?? { filePath: target.filePath, name: target.name, weight: 1, cases: [] });
  function lastCheck(test?: HomeworkFunctionCase) {
    const check = test?.referenceCheck;
    return check && check.revision === catalog?.revision ? check : undefined;
  }
  const editing = editor?.index ?? null, current = editor?.draft;
  const draftCheck = lastCheck(current), diagnostic = draftCheck?.diagnostic;
  const failed = suite?.cases.findIndex(test => lastCheck(test)?.passed === false) ?? -1;
  const checkingDraft = Boolean(editor && busy);
  const runnableDraft = current && { ...current, title: current.title.trim() || testName };
  const total = suites.reduce((sum, item) => sum + item.cases.length, 0);
  const remaining = suite && (suite.cases.length || suites.length < maxHomeworkSuites)
    ? Math.max(0, Math.min(maxHomeworkCasesPerFunction - suite.cases.length, maxHomeworkCases - total)) : 0;
  const options = generation && homeworkGenerationOptions.safeParse({
    minTests: Number(generation.min), maxTests: Number(generation.max), directives: generation.directives
  });
  const validRange = options?.success && options.data.maxTests <= remaining;
  function open(index: number | null) {
    if (!suite) return;
    const initial = index === null ? { origin: "manual" as const, title: "", code: "", stdin: "", expectedOutput: "" } : suite.cases[index];
    setEditor({ index, initial, draft: initial });
  }
  const write = (next: HomeworkFunctionSuite) => {
    if (!next.cases.length) onChange(suites.filter(item => key(item) !== key(next)));
    else if (suites.some(item => key(item) === key(next))) onChange(suites.map(item => key(item) === key(next) ? next : item));
    else onChange([...suites, next]);
  };
  function moveTest(index: number, direction: "up" | "down") {
    if (!suite || disabled || busy) return;
    const destination = index + (direction === "up" ? -1 : 1);
    if (destination < 0 || destination >= suite.cases.length) return;
    const cases = [...suite.cases];
    [cases[index], cases[destination]] = [cases[destination], cases[index]];
    write({ ...suite, cases });

    // Keep keyboard focus on the moved case, including when it reaches either end.
    const nextArrow = destination === 0 ? "down" : destination === cases.length - 1 ? "up" : direction;
    requestAnimationFrame(() => document.getElementById(`${id}-${nextArrow}-${destination}`)?.focus());
  }
  function cancelRun() {
    active.current?.abort();
    active.current = null;
    setBusy("");
  }
  function dismissEditor() {
    if (editor && hasCaseEdits(editor)) {
      setEditor(previous => previous && ({ ...previous, confirmDiscard: true }));
      return;
    }
    closeEditor();
  }
  function keepEditing() {
    setEditor(previous => previous && ({ ...previous, confirmDiscard: false }));
  }
  function closeEditor() {
    if (active.current) cancelRun();
    setEditor(null);
  }
  type Operation = { kind: "approve" } | { kind: "generate"; options: HomeworkGenerationOptions } | { kind: "suite" } | { kind: "row"; index: number } | { kind: "draft" };
  async function run(operation: Operation) {
    if (!request || !suite || active.current) return;
    const controller = new AbortController();
    active.current = controller;
    const isGeneration = operation.kind === "generate";
    const timeout = isGeneration ? AbortSignal.timeout(homeworkTestGenerationTimeoutMs) : null;
    setProgress(isGeneration ? { stage: "requirements" } : null);
    setBusy(operation.kind === "approve" ? dialog.approve : operation.kind === "generate" ? generate : operation.kind === "suite" ? validate : dialog.run);
    if (operation.kind === "draft") setEditor(previous => previous && ({ ...previous, error: undefined }));
    const post = { method: "POST", signal: timeout ? AbortSignal.any([controller.signal, timeout]) : controller.signal };
    try {
      if (operation.kind === "approve" && current) {
        const conformance = await request<HomeworkConformance>("approve-function-test", { ...post,
          body: JSON.stringify({ filePath: suite.filePath, name: suite.name, prompt, cases: [current] }) });
        controller.signal.throwIfAborted();
        setEditor(previous => previous && ({ ...previous, draft: { ...previous.draft, conformance } }));
      } else if (operation.kind === "generate") {
        const { cases, verificationInterrupted } = await request<{ cases: HomeworkFunctionCase[]; verificationInterrupted: boolean }>("generate-function-tests", {
          ...post, headers: { Accept: "application/x-ndjson" },
          body: JSON.stringify({ filePath: suite.filePath, name: suite.name, prompt, ...operation.options })
        }, update => { if (active.current === controller) setProgress(update); });
        post.signal.throwIfAborted();
        write({ ...suite, cases: [...suite.cases, ...cases] });
        if (verificationInterrupted) notifyWarning(generationCopy.interrupted);
      } else if (operation.kind !== "approve") {
        const tests = operation.kind === "suite" ? suite.cases : operation.kind === "row" ? [suite.cases[operation.index]] : runnableDraft ? [runnableDraft] : [];
        if (!tests.length) return;
        const { checks } = await request<{ checks: HomeworkReferenceCheck[] }>("validate-function-tests", {
          ...post, body: JSON.stringify({ filePath: suite.filePath, name: suite.name, weight: 1, cases: tests })
        });
        controller.signal.throwIfAborted();
        if (operation.kind === "draft") {
          setEditor(previous => previous && ({ ...previous, draft: { ...previous.draft, referenceCheck: checks[0] } }));
          // Running an unchanged case also updates its list badge. Edits stay in the modal until Apply.
          if (editing !== null && current && sameTestInputs(current, suite.cases[editing])) {
            write({ ...suite, cases: suite.cases.map((item, i) => i === editing ? { ...item, referenceCheck: checks[0] } : item) });
          }
        } else {
          write({ ...suite, cases: suite.cases.map((item, i) => operation.kind === "suite" ? { ...item, referenceCheck: checks[i] }
            : i === operation.index ? { ...item, referenceCheck: checks[0] } : item) });
        }
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        const code = error && typeof error === "object" && "code" in error ? error.code : null;
        const message = isGeneration && (timeout?.aborted || code === "HOMEWORK_TEST_DRAFT_TIMEOUT" || code === "HOMEWORK_TEST_REQUIREMENTS_TIMEOUT")
          ? code === "HOMEWORK_TEST_REQUIREMENTS_TIMEOUT" ? generationCopy.requirementsTimeout
            : code === "HOMEWORK_TEST_DRAFT_TIMEOUT" ? generationCopy.draftTimeout : generationCopy.timeout
          : error instanceof Error ? error.message : fail;
        if (operation.kind === "draft" || operation.kind === "approve") setEditor(previous => previous && ({ ...previous, error: message }));
        else notifyError(message);
      }
    } finally {
      if (active.current === controller) { active.current = null; setBusy(""); }
    }
  }
  function change(patch: Partial<HomeworkFunctionCase>) {
    setEditor(previous => {
      if (!previous) return null;
      const draft = { ...previous.draft, ...patch };
      if (!sameTestInputs(draft, previous.draft)) {
        delete draft.referenceCheck;
        if (sameTestInputs(draft, previous.initial)) {
          draft.referenceCheck = previous.initial.referenceCheck;
          draft.conformance = previous.initial.conformance;
        } else if (draft.conformance) {
          draft.conformance = { ...draft.conformance, status: "needs_review", reason: dialog.excluded, evidence: [], findings: [] };
        }
      }
      return { ...previous, draft, error: undefined };
    });
  }
  const status = (test?: HomeworkFunctionCase) => {
    const checked = lastCheck(test);
    return <span className="hw-test-status" data-result={String(checked?.passed)}>{checked ? checked.passed ? pass : fail : t.unchecked}</span>;
  };
  return <AuthoringSection title={title} icon="review" tone="violet">
    {!targets.length ? <p>{empty}</p> : <>
      <div className="hw-test-picker">
        <HomeworkFunctionPicker choices={choices} current={target} onSelect={setSelected}
          copy={{ label: targetLabel, search: t.search, empty: t.noMatches, name: labels[locale].functionName,
            tests: labels[locale].testCount, weight: labels[locale].optionWeight, noWeight: labels[locale].noWeight }} />
        {suite && suite.cases.length > 0 && <div className="field hw-test-weight">
          <HelpLabel help={labels[locale].weightHint}><label htmlFor={id + "-weight"}>{weight}</label></HelpLabel>
          <input id={id + "-weight"} type="number" min={0} max={100} step={1} required disabled={disabled}
            value={suite.weight} onChange={event => {
              if (event.currentTarget.validity.valid) write({ ...suite, weight: event.currentTarget.valueAsNumber });
            }} />
        </div>}
      </div>
      {target && suite && <>
        <div className="row wrap hw-test-actions">
          <button type="button" disabled={disabled || !remaining} onClick={() => open(null)}><ActionIcon name="add" />{add}</button>
          <button type="button" disabled={disabled || !request || !remaining} onClick={() => setGeneration({ min: "1", max: String(Math.min(6, remaining)), directives: "" })}><ActionIcon name="generate" />{generate}</button>
          <button type="button" disabled={disabled || !request || !functionSuiteSchema.safeParse(suite).success} onClick={() => void run({ kind: "suite" })}><ActionIcon name="review" />{validate}</button>
        </div>
        {generation && <HomeworkTestDialog title={generate} context={target.name + " · " + target.filePath} locale={locale} onDismiss={() => setGeneration(null)}>
          <div className="stack">
            <p className="muted">{dialog.range.replace("{n}", String(remaining))}</p>
            <div className="settings-grid">{(["min", "max"] as const).map(field => <label key={field} className="field"><span>{dialog[field]}</span>
              <input type="number" min={1} max={remaining} step={1} required data-initial-focus={field === "min" ? true : undefined} value={generation[field]}
                onChange={e => setGeneration({ ...generation, [field]: e.target.value })} /></label>)}</div>
            {generation.min && generation.max && Number(generation.min) > Number(generation.max) && <small className="error" role="alert">{dialog.badRange}</small>}
            <label className="field"><span>{dialog.directions}</span><textarea rows={4} value={generation.directives} maxLength={maxHomeworkTestDirectivesLength} onChange={e => setGeneration({ ...generation, directives: e.target.value })} /></label>
          </div>
          <div className="dialog-actions"><button type="button" onClick={() => setGeneration(null)}>{cancel}</button>
            <button type="button" disabled={!validRange} onClick={() => {
              if (!validRange || !options?.success) return;
              setGeneration(null);
              void run({ kind: "generate", options: options.data });
            }}><ActionIcon name="generate" />{dialog.submit}</button></div>
        </HomeworkTestDialog>}
        {current && <HomeworkTestDialog title={editing === null ? add : dialog.edit} context={target.name + " · " + target.filePath} locale={locale} wide onDismiss={dismissEditor}>
          <fieldset className="hw-test-fields" disabled={checkingDraft}>
            {usesGenerationReview(current) && <section className="hw-test-conformance">
              <strong>{dialog.requirements} · {dialog[current.conformance?.status ?? "needs_review"]}</strong>
              {current.conformance && <p>{current.conformance.reason}</p>}
              {current.conformance?.findings?.map((f, i) => <p key={i}>{f.expectation}{f.evidence && <> · <small>{f.evidence.source}</small> · <q>{f.evidence.quote}</q></>}</p>)}
              {!current.conformance?.findings?.length && current.conformance?.evidence.map((e, i) => <p key={i}><small>{e.source}</small> · <q>{e.quote}</q></p>)}
              {(current.conformance?.status ?? "needs_review") === "needs_review" && <><p>{dialog.excluded}</p><button type="button" disabled={!request || disabled || checkingDraft || !authoredFunctionCaseSchema.safeParse(current).success} onClick={() => void run({ kind: "approve" })}>{dialog.approve}</button></>}
            </section>}
            {editor?.error && <p role="alert" className="error">{editor.error}</p>}
            {diagnostic && <section className="hw-test-diagnostic" role="status"><strong>{fail}{diagnostic.status && " · " + diagnostic.status}</strong><small>{t.actual}</small><pre dir="ltr">{diagnostic.output || t.noOutput}</pre>{diagnostic.error && <pre dir="ltr">{diagnostic.error}</pre>}</section>}
            <div className="settings-grid"><label className="field"><span>{testName}</span><input id={id + "-name"} data-initial-focus value={current.title} maxLength={160} disabled={disabled} onChange={e => change({ title: e.target.value })} /></label>
              <label className="field"><span>{t.mode}</span><select aria-label={t.mode} disabled={disabled} value={current.outputMatchMode ?? "exact"} onChange={e => change({ outputMatchMode: e.target.value as HomeworkFunctionCase["outputMatchMode"] })}>
                {(["exact","contains_lines","regex"] as const).map(mode => <option key={mode} value={mode}>{t[mode]}</option>)}</select></label></div>
            <div className="field hw-test-code">
              <label htmlFor={id + "-code"}>{code} · {language}</label><small>{help}</small>
              <div className="hw-test-editor" dir="ltr">
                <CodeEditor id={id + "-code"} ariaLabel={code} value={current.code} language={language}
                  height="100%" minHeight={144} disabled={disabled} onChange={value => change({ code: value.slice(0, 8000) })} />
              </div>
            </div>
            <div className="settings-grid"><label className="field"><span>{stdin}</span><textarea aria-label={stdin} translate="no" dir="ltr" spellCheck={false} rows={4} maxLength={8000} value={current.stdin} disabled={disabled} onChange={e => change({ stdin: e.target.value })} /></label>
              <label className="field"><span>{current.outputMatchMode === "regex" ? t.pattern : output}</span><textarea aria-label={current.outputMatchMode === "regex" ? t.pattern : output} translate="no" dir="ltr" spellCheck={false} rows={4} value={current.expectedOutput} maxLength={current.outputMatchMode === "regex" ? 4000 : 8000} disabled={disabled} onChange={e => change({ expectedOutput: e.target.value })} /></label></div>
            {current.outputMatchMode === "contains_lines" && <><small>{t.literalHelp}</small><label className="hw-test-order"><input type="checkbox" disabled={disabled} checked={!!current.containsLinesOrderMatters} onChange={e => change({ containsLinesOrderMatters: e.target.checked })} />{t.ordered}</label></>}
            {current.outputMatchMode === "regex" && <small>{t.regexHelp}</small>}
          </fieldset>
          <div className="dialog-actions">
            {editing !== null && <button className="hw-test-delete" type="button" disabled={disabled || checkingDraft} onClick={() => {
              write({ ...suite, cases: suite.cases.filter((_, index) => index !== editing) });
              setEditor(null);
              requestAnimationFrame(() => document.getElementById(id + "-overview")?.focus());
            }}><ActionIcon name="remove" />{remove}</button>}
            <div className="hw-test-run-controls">
              <span role="status" aria-atomic="true"><span className="sr-only">{t.status}: </span>
                {checkingDraft || editor?.error ? <span className="hw-test-status">{checkingDraft ? dialog.checking : dialog.unavailable}</span> : status(current)}
              </span>
              {checkingDraft ? <button type="button" onClick={cancelRun}><ActionIcon name="close" />{dialog.stop}</button> :
                <button type="button" disabled={disabled || !request || !authoredFunctionCaseSchema.safeParse(runnableDraft).success} onClick={() => void run({ kind: "draft" })}><ActionIcon name="run" />{dialog.run}</button>}
            </div>
            <button type="button" onClick={dismissEditor}>{cancel}</button>
            <button type="button" disabled={disabled || checkingDraft || !authoredFunctionCaseSchema.safeParse(current).success} onClick={() => {
              write({ ...suite, cases: editing === null ? [...suite.cases, current] : suite.cases.map((item, index) => index === editing ? current : item) });
              setEditor(null);
            }}><ActionIcon name="check" />{editing === null ? add : dialog.apply}</button>
          </div>
        </HomeworkTestDialog>}
        {editor?.confirmDiscard && <HomeworkTestDialog title={dialog.discardTitle} context={target.name + " · " + target.filePath} locale={locale} onDismiss={keepEditing}>
          <p>{dialog.discardMessage}</p>
          <div className="dialog-actions">
            <button type="button" data-initial-focus onClick={keepEditing}>{dialog.keepEditing}</button>
            <button type="button" className="danger" onClick={event => {
              // Release the top modal before the editor restores focus to the list.
              event.currentTarget.closest("dialog")?.close();
              closeEditor();
            }}>{dialog.discardChanges}</button>
          </div>
        </HomeworkTestDialog>}
        <section className="hw-test-panel">
          <header className="hw-test-head"><div><small>{target.filePath}</small><h4 id={id + "-overview"} tabIndex={-1}>{target.name} <span>{countLabel(suite.cases.length)}</span></h4></div>{failed >= 0 && <button type="button" onClick={() => open(failed)}>{t.review}</button>}</header>
          {suite.cases.length > 0 && <div className="hw-test-columns" aria-hidden="true"><span>{testName}</span><span>{t.mode}</span><span>{t.status}</span><span /></div>}
          {suite.cases.length ? <ul className="hw-test-list" aria-label={t.list}>{suite.cases.map((item, i) => <li key={i}>
            <div className="hw-test-moves">{(["up", "down"] as const).map(direction =>
              <button key={direction} type="button" id={`${id}-${direction}-${i}`} title={t[direction]} aria-label={t[direction] + " · " + item.title}
                disabled={disabled || Boolean(busy) || (direction === "up" ? i === 0 : i === suite.cases.length - 1)}
                onClick={() => moveTest(i, direction)}><ActionIcon name={direction} size={14} /></button>
            )}</div>
            <button className="hw-test-edit" type="button" onClick={() => open(i)}>
            <span><strong>{item.title || testName + " " + (i + 1)}</strong>{usesGenerationReview(item) && <small className={item.conformance?.status === "needs_review" ? "hw-conformance-warning" : "hw-conformance-status"}>{item.conformance ? dialog[item.conformance.status] : dialog.needs_review}</small>}</span><small>{t[item.outputMatchMode ?? "exact"]}</small>{status(item)}<ActionIcon name="edit" size={15} />
          </button><button type="button" className="hw-test-run" aria-label={dialog.run + " · " + item.title} title={dialog.run}
            disabled={disabled || !request} onClick={() => void run({ kind: "row", index: i })}><ActionIcon name="run" /><span>{dialog.run}</span></button></li>)}</ul> : <p className="hw-test-empty">{t.none}</p>}
        </section>
        {!available.some(item => key(item) === key(target)) && <button type="button" disabled={disabled} onClick={() => { write({ ...suite, cases: [] }); setEditor(null); }}>{removeSuite}</button>}
      </>}
    </>}
    {busy && !editor && createPortal(<ProgressDialog open title={busy} progressLabel={progressLabel}
      progress={progress?.stage === "checking" ? 100 * progress.completed / progress.total : undefined}
      progressSummary={progress?.stage === "checking" ? `${progressLabel} ${progress.completed}/${progress.total}` : undefined} cancelLabel={cancel} onCancel={cancelRun} />, document.body)}
  </AuthoringSection>;
}
