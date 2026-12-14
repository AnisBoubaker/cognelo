"use client";
import { providedTargetsSchema } from "../provided-targets";
import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ActionIcon, CodeEditor, HelpLabel, MarkdownRenderer, ProgressDialog, TestGradingDetails, testGradingPercent, useNotifications, useUnsavedChangesGuard, type ReportTestRun, type TestRunUpdate } from "@cognelo/activity-ui";
import { HOMEWORK_CRITERION_FEEDBACK_MAX_LENGTH, calculateHomeworkFeedback, isHomeworkFeedback, objectRecord, type HomeworkComponent, type HomeworkRubricFeedback, type HomeworkRubricScore } from "../rubric";
import { HomeworkFileViewer, type HomeworkFileReader } from "./homework-file-viewer";
import { homeworkRubricCopy } from "./rubric-copy";
import { QuestionCodeContext } from "./question-code-context";
import type { StudentQuestionContext } from "../question-context";
import { maxHomeworkTestContextLength, type HomeworkFunctionResult, type HomeworkManualTestReview, type HomeworkPlannedTest, type HomeworkTestContext, type HomeworkTestOverrides, type HomeworkTestResult } from "../function-tests";
import type { CodingHomeworkLocale } from "./messages";
import { HomeworkTestRunPanel, reviewTestLabels, savedHomeworkTestRun, testRunLabels } from "./homework-test-run-panel";

const testReportLabels = {
  en: "Latest unscored test run",
  fr: "Dernière exécution des tests non notés",
  zh: "最近一次不计分测试",
  ar: "آخر تشغيل للاختبارات غير المحتسبة"
};
const contextLabels = {
  en: { title: "Global test context", save: "Save test context", saved: "Test context saved.", help: "Optional declarations, macros or helper functions for every isolated test on this hand-in. Save your changes before running the tests.", team: "This context applies to the whole team’s hand-in.", changed: "The saved context changed since this run." },
  fr: { title: "Contexte global des tests", save: "Enregistrer le contexte des tests", saved: "Contexte des tests enregistré.", help: "Déclarations, macros ou fonctions auxiliaires facultatives pour chaque test isolé de cette remise. Enregistrez vos modifications avant d’exécuter les tests.", team: "Ce contexte s’applique à la remise de toute l’équipe.", changed: "Le contexte enregistré a changé depuis cette exécution." },
  zh: { title: "全局测试上下文", save: "保存测试上下文", saved: "测试上下文已保存。", help: "可以为本次提交的每个独立测试提供声明、宏或辅助函数。请先保存更改，再运行测试。", team: "此上下文适用于全队的提交。", changed: "本次运行后，保存的上下文已更改。" },
  ar: { title: "السياق العام للاختبارات", save: "حفظ سياق الاختبارات", saved: "حُفظ سياق الاختبارات.", help: "تصريحات أو تعريفات ماكرو أو دوال مساعدة اختيارية لكل اختبار معزول لهذا التسليم. احفظ التغييرات قبل تشغيل الاختبارات.", team: "ينطبق هذا السياق على تسليم الفريق بأكمله.", changed: "تغيّر السياق المحفوظ منذ آخر تشغيل." }
};
const outcomeLabels = {
  en: { save: "Save test outcomes", saved: "Test outcomes saved.", hint: "The Tests score updates when every scored case has an outcome. Until then, the previous score is kept.", team: "Outcomes apply to the whole team’s hand-in." },
  fr: { save: "Enregistrer les résultats des tests", saved: "Résultats des tests enregistrés.", hint: "La note des tests est recalculée lorsque tous les cas notés ont un résultat. La note précédente est conservée entre-temps.", team: "Ces résultats s’appliquent à la remise de toute l’équipe." },
  zh: { save: "保存测试结果", saved: "测试结果已保存。", hint: "每个计分用例都有结果时更新测试分数。在此之前保留原分数。", team: "这些结果适用于全队的提交。" },
  ar: { save: "حفظ نتائج الاختبارات", saved: "حُفظت نتائج الاختبارات.", hint: "تُحدّث درجة الاختبارات بعد تحديد نتيجة كل حالة محتسبة. وتبقى الدرجة السابقة إلى ذلك الحين.", team: "تنطبق النتائج على تسليم الفريق بأكمله." }
};

export const homeworkReviewLabels = {
  en: { overview: "Grade overview", files: "Submitted code", manual: "Manual grade", final: "Final grade", recorded: "Recorded grade", empty: "No grading component is enabled.", noRubric: "No code rubric is configured.", noQuestions: "No challenge questions were submitted.", calculated: "Use calculated score", cancel: "Cancel", team: "Code rubric scores and feedback are shared by teammates. Answer scores are individual." },
  fr: { overview: "Aperçu de la note", files: "Code soumis", manual: "Note manuelle", final: "Note finale", recorded: "Note enregistrée", empty: "Aucune composante de notation n’est activée.", noRubric: "Aucune grille du code n’est configurée.", noQuestions: "Aucune question de compréhension n’a été remise.", calculated: "Utiliser la note calculée", cancel: "Annuler", team: "Les notes et les commentaires de la grille du code sont communs à l’équipe. Les notes des réponses sont individuelles." },
  zh: { overview: "成绩概览", files: "已提交的代码", manual: "手动评分", final: "最终成绩", recorded: "已记录成绩", empty: "未启用任何评分项。", noRubric: "未配置代码评分标准。", noQuestions: "没有提交理解题。", calculated: "使用计算分数", cancel: "取消", team: "团队成员共享代码评分和反馈，问答单独评分。" },
  ar: { overview: "نظرة عامة على الدرجة", files: "الشفرة المسلّمة", manual: "الدرجة اليدوية", final: "الدرجة النهائية", recorded: "الدرجة المسجّلة", empty: "لا يوجد مكوّن نشط للتقييم.", noRubric: "لم تُضبط معايير تقييم الشفرة.", noQuestions: "لم تُسلّم أسئلة الفهم.", calculated: "استخدام الدرجة المحسوبة", cancel: "إلغاء", team: "يتشارك أعضاء الفريق درجات تقييم الشفرة وملاحظاته، وتبقى درجات الإجابات فردية." }
};

export function HomeworkRubricReview({ feedback: value, submission, onFeedbackChange, readOnly = false, locale = "en", readFile, runTests, saveTestContext,
  saveTestOutcomes, testOutcomeSaveBlocked, onTestDraftDirtyChange,
  maxScore = 100, recordedGrade, finalOverrideAction, t }: {
  finalOverrideAction?: React.ReactNode;
  feedback: Record<string, unknown>; submission: Record<string, unknown>; onFeedbackChange: (feedback: Record<string, unknown>) => void;
  readOnly?: boolean; locale?: CodingHomeworkLocale; readFile?: HomeworkFileReader; runTests?: (signal: AbortSignal, report: ReportTestRun) => Promise<void>;
  saveTestContext?: (value: HomeworkTestContext) => Promise<HomeworkTestContext>;
  saveTestOutcomes?: (input: { version: string; outcomes: HomeworkTestOverrides }) => Promise<void>;
  testOutcomeSaveBlocked?: boolean;
  onTestDraftDirtyChange?: (dirty: boolean) => void;
  t: (key: string) => string;
  maxScore?: number; recordedGrade?: number | null;
}) {
  const copy = homeworkRubricCopy(locale), labels = homeworkReviewLabels[locale], testLabels = reviewTestLabels[locale];
  const [tab, setTab] = useState("overview"), id = useId();
  const [running, setRunning] = useState(false);
  const [update, setUpdate] = useState<TestRunUpdate | null>(null);
  const [savedContext, setSavedContext] = useState<{ base: string | null; value: HomeworkTestContext }>();
  const [contextExpanded, setContextExpanded] = useState<boolean>();
  const [contextDraft, setContextDraft] = useState<string>();
  const [savingContext, setSavingContext] = useState(false);
  const [testOutcomes, setTestOutcomes] = useState<HomeworkTestOverrides>();
  const [savingOutcomes, setSavingOutcomes] = useState(false);
  const operation = useRef<AbortController | null>(null);
  const notifications = useNotifications();
  useEffect(() => () => {
    operation.current?.abort();
    operation.current = null;
  }, []);
  const serverContext = submission.testContext as HomeworkTestContext | undefined;
  const testContext = savedContext && savedContext.base === serverContext?.revision ? savedContext.value : serverContext;
  const contextCopy = contextLabels[locale];
  const outcomesCopy = outcomeLabels[locale];
  const contextDirty = contextDraft !== undefined && contextDraft !== testContext?.code;
  const lastRun = savedHomeworkTestRun(submission.latestTestRun);
  const suppliedReview = submission.manualTestReview as HomeworkManualTestReview | undefined;
  const hasEarlierTestResults = isHomeworkFeedback(value) && Boolean(value.privateTestCases?.length);
  const manual = submission.teamSubmission === true || lastRun?.interrupted || !hasEarlierTestResults || suppliedReview?.hasSavedDecisions ? suppliedReview : undefined;
  const outcomesDirty = Boolean(manual && testOutcomes && JSON.stringify(testOutcomes) !== JSON.stringify(manual.outcomes));
  const canSaveOutcomes = outcomesDirty || manual?.canShareExistingOutcomes;
  function editOutcomes(outcomes: HomeworkTestOverrides | undefined) {
    setTestOutcomes(outcomes);
    onTestDraftDirtyChange?.(contextDirty || Boolean(outcomes && manual && JSON.stringify(outcomes) !== JSON.stringify(manual.outcomes)));
  }
  function editContext(value: string | undefined) {
    setContextDraft(value);
    onTestDraftDirtyChange?.(outcomesDirty || value !== undefined && value !== testContext?.code);
  }
  async function saveContext() {
    if (!saveTestContext || !serverContext || !testContext || contextDraft === undefined || !contextDirty || savingContext) return;
    setSavingContext(true);
    try {
      const saved = await saveTestContext({ code: contextDraft, revision: testContext.revision });
      setSavedContext({ base: serverContext.revision, value: saved });
      editContext(undefined);
      notifications.success(contextCopy.saved);
    } catch (error) {
      if (error instanceof Error) notifications.error(error.message);
      throw error;
    } finally {
      setSavingContext(false);
    }
  }
  useUnsavedChangesGuard({ isDirty: contextDirty, onSave: saveContext, onDiscard: () => editContext(undefined) });
  async function saveOutcomes() {
    if (!manual || !saveTestOutcomes || !canSaveOutcomes || savingOutcomes) return;
    if (testOutcomeSaveBlocked) throw new Error(t("testGrading.saveReviewFirst"));
    setSavingOutcomes(true);
    try {
      await saveTestOutcomes({ version: manual.version, outcomes: testOutcomes ?? manual.outcomes });
      editOutcomes(undefined);
      notifications.success(outcomesCopy.saved);
    } catch (error) {
      if (error instanceof Error) notifications.error(error.message);
      throw error;
    } finally {
      setSavingOutcomes(false);
    }
  }
  useUnsavedChangesGuard({ isDirty: outcomesDirty, onSave: saveOutcomes, onDiscard: () => editOutcomes(undefined) });
  if (!isHomeworkFeedback(value)) return null;
  const feedback = calculateHomeworkFeedback(value);
  const files = (Array.isArray(submission.files) ? submission.files : []) as Array<{ path: string; sizeBytes: number }>;
  const questions = (Array.isArray(submission.questions) ? submission.questions : []) as Array<{ id: string; questionText: string; studentAnswer: string; context: StudentQuestionContext | null }>;
  const provided = providedTargetsSchema.parse(submission.provided ?? {});
  const excluded = [...provided.providedFiles ?? [], ...provided.providedFunctions?.map(fn => fn.filePath + " · " + fn.name) ?? []];
  const providedLabel = { en: "Provided code excluded from grading", fr: "Code fourni exclu de la notation", zh: "不参与评分的已提供代码", ar: "كود مقدّم مستبعد من التقييم" }[locale];
  const change = (next: HomeworkRubricFeedback) => onFeedbackChange(calculateHomeworkFeedback(next));
  const unscored = objectRecord(submission.unscoredTestRun);
  const hasTestHistory = Boolean(lastRun || hasEarlierTestResults || Array.isArray(unscored.privateTestCases) && unscored.privateTestCases.length);
  const showTestContext = contextExpanded ?? !hasTestHistory;
  const unscoredRunKey = typeof submission.unscoredTestRunKey === "string" ? submission.unscoredTestRunKey : undefined;
  const unscoredTestOverrides = feedback.privateUnscoredTestOverrides?.runKey === unscoredRunKey ? feedback.privateUnscoredTestOverrides?.values : undefined;
  const tabs = [
    { key: "overview", label: labels.overview }, { key: "files", label: labels.files },
    { key: "rubric", label: copy.code }, { key: "tests", label: testRunLabels[locale].tab },
    { key: "questions", label: copy.questionTab }
  ];

  async function runGradingTests() {
    if (!runTests || operation.current) return;
    const controller = new AbortController();
    operation.current = controller;
    setRunning(true);
    setUpdate(null);
    try {
      await runTests(controller.signal, setUpdate);
    } catch (error) {
      if (!controller.signal.aborted && error instanceof Error) notifications.error(error.message);
    } finally {
      if (operation.current === controller) {
        operation.current = null;
        setRunning(false);
      }
    }
  }

  return <div className="stack">
    {submission.teamSubmission === true && <p className="inline-panel muted">{labels.team}</p>}
    <div className="tab-strip homework-review-tabs" role="tablist" aria-label={copy.grading} onKeyDown={event => {
      if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
      const direction = (event.key === "ArrowRight" ? 1 : -1) * (locale === "ar" ? -1 : 1);
      const index = tabs.findIndex(item => item.key === tab);
      const next = tabs[event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 : (index + direction + tabs.length) % tabs.length].key;
      event.preventDefault();
      setTab(next);
      event.currentTarget.querySelector<HTMLButtonElement>(`#${CSS.escape(id + "-" + next)}`)?.focus();
    }}>
      {tabs.map(item => <button key={item.key} id={id + "-" + item.key} role="tab" aria-controls={id + "-panel"}
        aria-selected={tab === item.key} tabIndex={tab === item.key ? 0 : -1} type="button" onClick={() => setTab(item.key)}>{item.label}</button>)}
    </div>
    <section id={id + "-panel"} role="tabpanel" aria-labelledby={id + "-" + tab} className="stack">
      {tab === "overview" && <>
        <HomeworkGradeOverview feedback={feedback} locale={locale} maxScore={maxScore} recordedGrade={recordedGrade} finalOverrideAction={finalOverrideAction} change={readOnly ? undefined : change} />
        <label className="field"><span>{copy.summary}</span><textarea rows={4} maxLength={3000} value={feedback.summary} readOnly={readOnly} onChange={event => change({ ...feedback, summary: event.target.value })} /></label>
        {(["strengths", "improvements"] as const).map(field => <label className="field" key={field}><span>{copy[field]}</span><textarea rows={4} maxLength={10000} value={feedback[field].join("\n\n")} readOnly={readOnly} onChange={event => change({ ...feedback, [field]: [event.target.value] })} /></label>)}
      </>}
      {tab === "files" && <>
        {excluded.length > 0 && <details><summary>{providedLabel} ({excluded.length})</summary><ul>{excluded.map(item => <li key={item}><code>{item}</code></li>)}</ul></details>}
        {readFile && <HomeworkFileViewer key={String(submission.submissionId)} files={files} readFile={readFile} submitted locale={locale} />}
      </>}
      {tab === "rubric" && (feedback.code.criteria.length || feedback.code.summary ? <HomeworkRubricFields rubric={feedback.code} title={copy.code}
        locale={locale} readOnly={readOnly} onChange={code => change({ ...feedback, code })} /> : <p className="muted">{labels.noRubric}</p>)}
      {tab === "tests" && <>
        {testContext && ((!readOnly && saveTestContext) || testContext.code) && <details className="inline-panel homework-test-context" open={showTestContext}
          onToggle={event => {
            if (event.currentTarget.open !== showTestContext) setContextExpanded(event.currentTarget.open);
          }}>
          <summary><HelpLabel inline help={contextCopy.help}>{contextCopy.title}</HelpLabel></summary>
          <div className="stack stack-tight">
            <div className="field" dir="ltr">
              <CodeEditor ariaLabel={contextCopy.title} value={contextDraft ?? testContext.code}
                language={typeof submission.testContextLanguage === "string" ? submission.testContextLanguage : "text"}
                height={176} minHeight={176} maxLength={maxHomeworkTestContextLength}
                readOnly={readOnly || !saveTestContext} disabled={savingContext || running} onChange={editContext} />
            </div>
            {submission.teamSubmission === true && <small className="muted">{contextCopy.team}</small>}
            {!readOnly && saveTestContext && <div className="row wrap">
              <button type="button" className="button secondary" disabled={!contextDirty || savingContext || running}
                onClick={() => void saveContext().catch(() => {})}><ActionIcon name="save" />{savingContext ? t("common.saving") : contextCopy.save}</button>
              {contextDirty && <button type="button" className="button secondary" disabled={savingContext} onClick={() => editContext(undefined)}>{t("common.cancel")}</button>}
            </div>}
          </div>
        </details>}
        {lastRun && testContext && (lastRun.testContextRevision ?? null) !== testContext.revision && <p className="muted">{contextCopy.changed}</p>}
        {!readOnly && runTests && <div className="row wrap">
          <button className="button secondary" type="button" disabled={running || contextDirty || savingContext || outcomesDirty || savingOutcomes} onClick={() => void runGradingTests()}><ActionIcon name="run" />{testLabels.rerun}</button>
        </div>}
        {manual && !readOnly && saveTestOutcomes && <div className="stack stack-tight">
          <small className="muted">{outcomesCopy.hint}{submission.teamSubmission === true ? ` ${outcomesCopy.team}` : ""}</small>
          <div className="row wrap">
            <button className="button secondary" type="button" disabled={!canSaveOutcomes || savingOutcomes || running || testOutcomeSaveBlocked}
              onClick={() => void saveOutcomes().catch(() => {})}><ActionIcon name="save" />{savingOutcomes ? t("common.saving") : outcomesCopy.save}</button>
            {outcomesDirty && <button className="button secondary" type="button" disabled={savingOutcomes}
              onClick={() => editOutcomes(undefined)}>{t("common.cancel")}</button>}
          </div>
          {outcomesDirty && testOutcomeSaveBlocked && <small className="muted">{t("testGrading.saveReviewFirst")}</small>}
        </div>}
        <HomeworkTestRunPanel run={lastRun} configuredTests={submission.configuredTests as HomeworkPlannedTest[] | undefined}
          manual={manual ? { ...manual, outcomes: testOutcomes ?? manual.outcomes } : undefined}
          onManualDecision={manual && !readOnly && saveTestOutcomes && !savingOutcomes && !running ? (index, result) =>
            editOutcomes(setTestOutcome(testOutcomes ?? manual.outcomes, index, result)) : undefined}
          gradedRunAt={feedback.privateGradedTestRunAt} legacyScored={feedback.privateTestCases}
          unscoredRunAt={typeof unscored.finishedAt === "string" ? unscored.finishedAt : undefined}
          legacyUnscored={Array.isArray(unscored.privateTestCases) ? unscored.privateTestCases as HomeworkTestResult[] : undefined} locale={locale}
          overrides={{ values: feedback.privateTestOverrides, change: readOnly || submission.teamSubmission === true ? undefined : (index, result) =>
            change({ ...feedback, privateTestOverrides: setTestOutcome(feedback.privateTestOverrides, index, result) }) }}
          unscoredOverrides={{ values: unscoredTestOverrides, change: readOnly || !unscoredRunKey ? undefined : (index, result) =>
            change({ ...feedback, privateUnscoredTestOverrides: { runKey: unscoredRunKey, values: setTestOutcome(unscoredTestOverrides, index, result) } }) }} />
      </>}
      {tab === "questions" && (questions.length ? questions.map((question, index) => {
        const rubric = feedback.questions.find(item => item.id === question.id);
        return <section className="inline-panel stack" key={question.id}>
          <h3>{copy.question} {index + 1}</h3>
          <MarkdownRenderer markdown={question.questionText} />
          <div className="homework-rubric-review-grid">
            <div className="stack" style={{ minWidth: 0 }}><QuestionCodeContext context={question.context ?? undefined} locale={locale} /><strong>{copy.answer}</strong><p style={{ whiteSpace: "pre-wrap" }}>{question.studentAnswer.trim() || copy.noAnswer}</p></div>
            {rubric && rubric.criteria.length > 0 && <HomeworkRubricFields rubric={rubric} title={copy.questions} locale={locale} readOnly={readOnly}
              onChange={next => change({ ...feedback, questions: feedback.questions.map(item => item.id === question.id ? { ...next, id: question.id } : item) })} />}
          </div>
        </section>;
      }) : <p className="muted">{labels.noQuestions}</p>)}
    </section>
    {running && createPortal(<ProgressDialog open title={testLabels.rerun} progressLabel={testLabels.running}
      progress={testGradingPercent(update?.run)}
      details={<TestGradingDetails run={update?.run} locale={locale} t={t} />}
      message={update?.finalizing ? t("aiGrading.saving") : update?.run.students[0]?.name}
      cancelling={update?.finalizing}
      cancelLabel={labels.cancel} onCancel={() => operation.current?.abort()} />, document.body)}
  </div>;
}

function setTestOutcome(overrides: HomeworkTestOverrides | undefined, index: number, result?: HomeworkTestOverrides[string]) {
  const next = { ...overrides };
  if (result === undefined) delete next[index];
  else next[index] = result;
  return next;
}

function HomeworkGradeOverview({ feedback, locale, maxScore, recordedGrade, change, finalOverrideAction }: {
  finalOverrideAction?: React.ReactNode;
  feedback: HomeworkRubricFeedback; locale: CodingHomeworkLocale; maxScore: number; recordedGrade?: number | null; change?: (value: HomeworkRubricFeedback) => void;
}) {
  const copy = homeworkRubricCopy(locale), labels = homeworkReviewLabels[locale];
  const format = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });
  const components: Array<{ key: HomeworkComponent; name: string; weight: number; score: number | null }> = [
    { key: "tests", name: copy.tests, weight: feedback.testWeightPercent, score: feedback.testScore ?? null },
    { key: "code", name: copy.code, weight: feedback.codeWeightPercent, score: feedback.codeScore },
    { key: "questions", name: copy.questionScore, weight: feedback.questionsWeightPercent, score: feedback.questionsScore }
  ];
  const active = components.filter(component => component.weight > 0);
  const final = feedback.combinedScore === null ? null : feedback.combinedScore * maxScore / 100;
  const displayedFinal = finalOverrideAction && recordedGrade != null ? recordedGrade : final;
  const adjust = (key: HomeworkComponent, score: number | undefined) => {
    const overrides = { ...feedback.privateComponentOverrides };
    if (score === undefined) delete overrides[key];
    else overrides[key] = score;
    change?.({ ...feedback, privateComponentOverrides: overrides });
  };
  return <>
    <div className="grading-breakdown-grid homework-grade-components">
      {active.map(({ key, name, weight, score }) => <section className="inline-panel stack stack-tight" key={key}>
        <h3>{name}</h3>
        <p>{score === null ? copy.pending : format.format(score * weight * maxScore / 10_000)} / {format.format(weight * maxScore / 100)}</p>
        {change && <label className="field"><span>{name} · {copy.score}</span>
          <input type="number" min={0} max={100} step="0.01" value={feedback.privateComponentOverrides?.[key] ?? ""}
            placeholder={score === null ? undefined : String(score)} onChange={event => {
              const { value, valueAsNumber } = event.currentTarget;
              if (value === "") adjust(key, undefined);
              else if (Number.isFinite(valueAsNumber) && valueAsNumber >= 0 && valueAsNumber <= 100) adjust(key, valueAsNumber);
            }} />
        </label>}
        {change && feedback.privateComponentOverrides?.[key] !== undefined && <button className="button secondary" type="button"
          onClick={() => adjust(key, undefined)}>{labels.calculated}</button>}
      </section>)}
    </div>
    {!active.length && <p className="muted">{labels.empty}</p>}
    <section className="inline-panel stack stack-tight homework-final-grade">
      <h3>{labels.final}</h3>
      <output aria-label={labels.final}>{displayedFinal === null ? copy.pending : `${format.format(displayedFinal)} / ${format.format(maxScore)}`}</output>
      {finalOverrideAction}
      {!finalOverrideAction && recordedGrade != null && (final === null || format.format(final) !== format.format(recordedGrade)) &&
        <small className="muted">{labels.recorded} · {format.format(recordedGrade)} / {format.format(maxScore)}</small>}
    </section>
  </>;
}

export function HomeworkRubricFields({ rubric, title, locale, readOnly, onChange }: { rubric: HomeworkRubricScore; title: string; locale: string; readOnly: boolean; onChange?: (rubric: HomeworkRubricScore) => void }) {
  const copy = homeworkRubricCopy(locale);
  return <section className="stack" style={{ minWidth: 0 }}>
    <h3>{title}</h3>
    {rubric.summary && readOnly ? <p style={{ whiteSpace: "pre-wrap" }}>{rubric.summary}</p> : !readOnly ? <label className="field"><span>{copy.summary}</span><textarea rows={3} maxLength={3000} value={rubric.summary} onChange={event => onChange?.({ ...rubric, summary: event.target.value })} /></label> : null}
    {rubric.criteria.map(criterion => <section key={criterion.id} className="inline-panel stack stack-tight">
      <strong>{criterion.title} · {criterion.weightPercent}%</strong>
      {criterion.description && <p className="muted">{criterion.description}</p>}
      {readOnly ? <><p>{copy.score}: {criterion.scorePercent ?? copy.pending}{criterion.scorePercent !== null ? "%" : ""}</p>{criterion.feedback && <p style={{ whiteSpace: "pre-wrap" }}>{criterion.feedback}</p>}</> : <>
        <label className="field"><span>{copy.score}</span><input type="number" min={0} max={100} step="0.01" value={criterion.scorePercent ?? ""} onChange={event => { const scorePercent = event.target.value === "" ? null : Number(event.target.value); onChange?.({ ...rubric, criteria: rubric.criteria.map(item => item.id === criterion.id ? { ...item, scorePercent } : item) }); }} /></label>
        <label className="field"><span>{copy.comment}</span><textarea rows={6} maxLength={HOMEWORK_CRITERION_FEEDBACK_MAX_LENGTH} value={criterion.feedback} onChange={event => { const feedback = event.target.value; onChange?.({ ...rubric, criteria: rubric.criteria.map(item => item.id === criterion.id ? { ...item, feedback } : item) }); }} /></label>
      </>}
    </section>)}
  </section>;
}
function FunctionTestCounts({ results, locale }: { results?: HomeworkFunctionResult[]; locale: string }) {
  const { unscored } = testRunLabels[locale as CodingHomeworkLocale] ?? testRunLabels.en;
  return results?.map(fn => <p key={fn.filePath + ":" + fn.name}><code>{fn.name}</code> · {fn.passed}/{fn.total}{fn.weight === 0 && <> · {unscored}</>}</p>);
}

export function HomeworkRubricBreakdown({ feedback, locale, maxScore = 100 }: { feedback: HomeworkRubricFeedback; locale: string; maxScore?: number }) {
  const copy = homeworkRubricCopy(locale), format = (value: number | null, weight = 100) => value === null ? copy.pending : Number((value * weight / 100 * maxScore / 100).toFixed(2));
  return <div className="inline-panel grading-breakdown-grid">
    {(feedback.testWeightPercent > 0 || Boolean(feedback.testResults?.length)) && <div>
      <p>{copy.tests}{feedback.testWeightPercent > 0 && <>: {format(feedback.testScore ?? null, feedback.testWeightPercent)} / {feedback.testWeightPercent * maxScore / 100}</>}</p>
      <FunctionTestCounts results={feedback.testResults} locale={locale} />
    </div>}
    {feedback.codeWeightPercent > 0 && <p>{copy.codeScore}: {format(feedback.codeScore, feedback.codeWeightPercent)} / {feedback.codeWeightPercent * maxScore / 100}</p>}
    {feedback.questionsWeightPercent > 0 && <p>{copy.questionScore}: {format(feedback.questionsScore, feedback.questionsWeightPercent)} / {feedback.questionsWeightPercent * maxScore / 100}</p>}
    <p>{copy.calculated}: {format(feedback.combinedScore)} / {maxScore}</p>
  </div>;
}

export function HomeworkStudentRubricReport({ feedback: value, report, locale = "en", maxScore = 100 }: {
  feedback: { kind: string; feedbackText?: string | null; details?: Record<string, unknown> } | null;
  report?: Record<string, unknown>; locale?: string; maxScore?: number;
}) {
  const lastUnscored = Array.isArray(report?.unscoredTestResults) && report.unscoredTestResults.length > 0
    ? <section className="inline-panel"><strong>{testReportLabels[locale as CodingHomeworkLocale] ?? testReportLabels.en}</strong>
      <FunctionTestCounts results={report.unscoredTestResults} locale={locale} /></section> : null;
  if (value?.kind !== "homework_rubric" || !isHomeworkFeedback({ ...value.details, kind: value.kind })) return <>{value?.feedbackText && <p>{value.feedbackText}</p>}{lastUnscored}</>;
  const feedback = { ...value.details, kind: value.kind } as HomeworkRubricFeedback, copy = homeworkRubricCopy(locale);
  const questions = Array.isArray(report?.questions) ? report.questions.map(objectRecord) : [];
  return <div className="stack">
    <HomeworkRubricBreakdown feedback={feedback} locale={locale} maxScore={maxScore} />
    {lastUnscored}
    {value.feedbackText && <p style={{ whiteSpace: "pre-wrap" }}>{value.feedbackText}</p>}
    {feedback.summary && <p style={{ whiteSpace: "pre-wrap" }}>{feedback.summary}</p>}
    {(["strengths", "improvements"] as const).map(field => feedback[field]?.some(text => text.trim()) ? <section key={field}><strong>{copy[field]}</strong>{feedback[field].filter(text => text.trim()).map((text, index) => <p key={index} style={{ whiteSpace: "pre-wrap" }}>{text}</p>)}</section> : null)}
    {feedback.codeWeightPercent > 0 && <HomeworkRubricFields rubric={feedback.code} title={copy.code} locale={locale} readOnly />}
    {feedback.questionsWeightPercent > 0 && feedback.questions.map((rubric, index) => {
      const question = questions.find(item => item.id === rubric.id);
      return <section className="inline-panel stack" key={rubric.id}><h3>{copy.question} {index + 1}</h3>
        {question && <><MarkdownRenderer markdown={String(question.questionText)} /><strong>{copy.answer}</strong><p style={{ whiteSpace: "pre-wrap" }}>{String(question.studentAnswer).trim() || copy.noAnswer}</p></>}
        <HomeworkRubricFields rubric={rubric} title={copy.questions} locale={locale} readOnly />
      </section>;
    })}
  </div>;
}
