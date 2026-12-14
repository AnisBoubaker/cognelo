"use client";

import type { ActivityClassAssessmentOverview } from "@cognelo/contracts";
import type { CourseGradebookRow } from "@/lib/api";
import { classGradeStatistics } from "@/lib/activity-overview";
import { useI18n } from "@/lib/i18n";

const labels = {
  en: { grades: "Class grades", enrolled: "Enrolled", submitted: "Submitted", graded: "Final grades", mean: "Average", median: "Median",
    deviation: "Standard deviation", range: "Range", distribution: "Grade distribution", noGrades: "Final grades will appear here as they’re recorded.",
    distributionHint: "Final grades are normalized to 100. Unfinished grades are excluded.", spreadHint: "Population standard deviation in percentage points",
    tests: "Results by test", code: "Code rubric results", answers: "Answer rubric results", handIns: "Hand-ins", criteria: "Criterion",
    case: "Test case", passed: "Passed", failed: "Failed", skipped: "Skipped", notRun: "Not run", unscored: "Unscored",
    weight: "Weight", assessed: "Assessed", scores: "Score distribution", noSamples: "No scores yet", gradeBand: "Grade band" },
  fr: { grades: "Notes de la classe", enrolled: "Inscriptions", submitted: "Remises", graded: "Notes finales", mean: "Moyenne", median: "Médiane",
    deviation: "Écart-type", range: "Étendue", distribution: "Distribution des notes", noGrades: "Les notes finales apparaîtront ici une fois enregistrées.",
    distributionHint: "Les notes finales sont ramenées sur 100. Les notes incomplètes sont exclues.", spreadHint: "Écart-type de la population, en points de pourcentage",
    tests: "Résultats par test", code: "Résultats de la grille du code", answers: "Résultats de la grille des réponses", handIns: "Remises", criteria: "Critère",
    case: "Cas de test", passed: "Réussis", failed: "Échoués", skipped: "Ignorés", notRun: "Non exécutés", unscored: "Non noté",
    weight: "Poids", assessed: "Évalués", scores: "Distribution des scores", noSamples: "Aucun score", gradeBand: "Tranche de notes" },
  zh: { grades: "班级成绩", enrolled: "已注册", submitted: "已提交", graded: "最终成绩", mean: "平均值", median: "中位数",
    deviation: "标准差", range: "范围", distribution: "成绩分布", noGrades: "记录最终成绩后将在此显示。",
    distributionHint: "最终成绩换算为百分制。未完成的评分不计入。", spreadHint: "总体标准差，以百分点计",
    tests: "各测试结果", code: "代码评分结果", answers: "答题评分结果", handIns: "提交份数", criteria: "评分标准",
    case: "测试用例", passed: "通过", failed: "失败", skipped: "跳过", notRun: "未运行", unscored: "不计分",
    weight: "权重", assessed: "已评分", scores: "分数分布", noSamples: "暂无分数", gradeBand: "分数区间" },
  ar: { grades: "درجات الصف", enrolled: "المسجلون", submitted: "سلّموا", graded: "الدرجات النهائية", mean: "المتوسط", median: "الوسيط",
    deviation: "الانحراف المعياري", range: "النطاق", distribution: "توزيع الدرجات", noGrades: "تظهر الدرجات النهائية هنا بعد تسجيلها.",
    distributionHint: "تُوحّد الدرجات النهائية على مقياس من 100 وتُستبعد الدرجات غير المكتملة.", spreadHint: "الانحراف المعياري للمجتمع بالنقاط المئوية",
    tests: "النتائج حسب الاختبار", code: "نتائج تقييم الشفرة", answers: "نتائج تقييم الإجابات", handIns: "التسليمات", criteria: "المعيار",
    case: "حالة الاختبار", passed: "ناجح", failed: "راسب", skipped: "متخطى", notRun: "لم يُشغّل", unscored: "بلا درجة",
    weight: "الوزن", assessed: "المقيّمون", scores: "توزيع الدرجات", noSamples: "لا توجد درجات", gradeBand: "نطاق الدرجات" }
};

export function ClassGradeOverview({ rows }: { rows: CourseGradebookRow[] }) {
  const { locale } = useI18n();
  const copy = labels[locale];
  const stats = classGradeStatistics(rows);
  const number = new Intl.NumberFormat(locale);
  const percent = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 1 });
  const score = (value: number | null) => value === null ? "—" : percent.format(value / 100);
  const maximum = Math.max(1, ...stats.bands);
  const metrics = [
    { label: copy.enrolled, value: number.format(stats.enrolled) },
    { label: copy.submitted, value: number.format(stats.submitted) },
    { label: copy.graded, value: number.format(stats.count) },
    { label: copy.mean, value: score(stats.mean) },
    { label: copy.median, value: score(stats.median) },
    { label: copy.deviation, value: stats.standardDeviation === null ? "—" : new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(stats.standardDeviation), hint: copy.spreadHint }
  ];
  return <section className="class-overview stack">
    <section className="inline-panel stack">
      <div className="class-overview-heading"><h2>{copy.grades}</h2><small className="muted">{copy.distributionHint}</small></div>
      <dl className="class-overview-metrics">{metrics.map(metric => <div key={metric.label} title={metric.hint}>
        <dt>{metric.label}</dt><dd>{metric.value}</dd>
      </div>)}</dl>
      {stats.count ? <>
        <div className="class-overview-heading"><h3>{copy.distribution}</h3>
          <small className="muted">{copy.range} · {score(stats.lowest)} – {score(stats.highest)}</small>
        </div>
        <ol className="class-overview-histogram" aria-label={copy.distribution}>{stats.bands.map((count, index) =>
          <li key={index} aria-label={`${copy.gradeBand} ${number.format(index * 10)}–${number.format(index === 9 ? 100 : index * 10 + 9)}%, ${number.format(count)}`}>
            <span>{number.format(count)}</span>
            <span className="class-overview-histogram-track" aria-hidden="true">
              <span style={{ height: `${count * 100 / maximum}%` }} />
            </span>
            <small>{number.format(index * 10)}{index === 9 ? "+" : ""}</small>
          </li>)}</ol>
      </> : <p className="muted">{copy.noGrades}</p>}
    </section>
  </section>;
}

export function ClassAssessmentOverview({ assessment }: { assessment: ActivityClassAssessmentOverview }) {
  const { locale } = useI18n();
  const copy = labels[locale];
  const number = new Intl.NumberFormat(locale);
  const percent = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 1 });
  const testGroups = new Map<string, ActivityClassAssessmentOverview["tests"]>();
  for (const test of assessment.tests) {
    const key = JSON.stringify([test.filePath, test.functionName]);
    const group = testGroups.get(key);
    if (group) group.push(test);
    else testGroups.set(key, [test]);
  }
  const outcomes = [
    { key: "passed", label: copy.passed }, { key: "failed", label: copy.failed },
    { key: "skipped", label: copy.skipped }, { key: "notRun", label: copy.notRun }
  ] as const;
  return <div className="class-overview stack">
    {assessment.tests.length > 0 && <section className="inline-panel stack">
      <div className="class-overview-heading"><h2>{copy.tests}</h2><small className="muted">{copy.handIns} · {number.format(assessment.handIns)}</small></div>
      {[...testGroups].map(([key, tests], index) => (
        <details className="class-overview-function" key={key} open={index === 0 ? true : undefined}>
          <summary><strong>{tests[0].functionName}</strong><small>{tests[0].filePath}</small></summary>
          <div className="class-overview-table" tabIndex={0} role="region" aria-label={tests[0].functionName}>
            <table>
              <thead><tr><th scope="col">{copy.case}</th>{outcomes.map(outcome => <th key={outcome.key} scope="col">{outcome.label}</th>)}</tr></thead>
              <tbody>{tests.map(test => <tr key={test.id}>
                <th scope="row">{test.title}{!test.scored && <small className="muted"> · {copy.unscored}</small>}
                  {assessment.handIns > 0 && <span className="class-overview-test-bar" aria-hidden="true">{outcomes.map(({ key }) =>
                    test[key] > 0 && <span key={key} className={`is-${key}`} style={{ flexGrow: test[key] }} />)}</span>}
                </th>
                {outcomes.map(({ key }) => <td key={key} className={`class-overview-count is-${key}`}>{number.format(test[key])}</td>)}
              </tr>)}</tbody>
            </table>
          </div>
        </details>
      ))}
    </section>}
    {assessment.rubrics.map(rubric => {
      const title = copy[rubric.kind];
      return <section className="inline-panel stack" key={rubric.kind}>
        <h2>{title}</h2>
        <div className="class-overview-table" tabIndex={0} role="region" aria-label={title}>
          <table>
            <thead><tr><th scope="col">{copy.criteria}</th><th scope="col">{copy.weight}</th><th scope="col">{copy.assessed}</th><th scope="col">{copy.mean}</th><th scope="col">{copy.scores}</th></tr></thead>
            <tbody>{rubric.criteria.map(criterion => <tr key={criterion.id}>
              <th scope="row">{criterion.title}</th><td>{percent.format(criterion.weightPercent / 100)}</td><td>{number.format(criterion.count)}</td>
              <td>{criterion.average === null ? "—" : percent.format(criterion.average / 100)}</td>
              <td>{criterion.count ? <div className="class-overview-rubric-bar" role="img" aria-label={criterion.bands.map((count, index) =>
                `${index * 20}–${index === 4 ? 100 : index * 20 + 19}% · ${count}`).join(", ")}>
                {criterion.bands.map((count, index) => count > 0 && <span key={index}
                  className={`rubric-score-band-${index + 1}`} style={{ flexGrow: count }}
                  title={`${index * 20}–${index === 4 ? 100 : index * 20 + 19}% · ${number.format(count)}`} />)}
              </div> : <small className="muted">{copy.noSamples}</small>}</td>
            </tr>)}</tbody>
          </table>
        </div>
      </section>;
    })}
  </div>;
}
