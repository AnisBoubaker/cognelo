import type { buildGradingReportExport } from "@cognelo/core";
import type { GradingReportBlock } from "@cognelo/activity-sdk/server";
import { answerExportLabels } from "./answer-export-labels";
import { blockHtml, escapeExportHtml as escape, exportDocumentHtml } from "./answer-export-pdf";

type Report = Awaited<ReturnType<typeof buildGradingReportExport>>;
const reportLabels = {
  en: { title: "Grading report", grade: "Final grade", unreleased: "Grades not released", override: "Teacher override", late: "Late penalty", calculated: "Calculated grade" },
  fr: { title: "Rapport d’évaluation", grade: "Note finale", unreleased: "Notes non publiées", override: "Note ajustée par l’enseignant", late: "Pénalité de retard", calculated: "Note calculée" },
  zh: { title: "评分报告", grade: "最终成绩", unreleased: "成绩尚未发布", override: "教师调整", late: "迟交扣分", calculated: "计算成绩" },
  ar: { title: "تقرير التقييم", grade: "الدرجة النهائية", unreleased: "الدرجات غير منشورة", override: "تعديل المدرّس", late: "خصم التأخير", calculated: "الدرجة المحتسبة" }
};

function reportBlockHtml(block: GradingReportBlock) {
  if (block.kind !== "text") return blockHtml(block);
  const title = block.title ? `<h4>${escape(block.title)}</h4>` : "";
  return `${title}<div class="report-text">${escape(block.text)}</div>`;
}

export function gradingReportHtml(report: Report, css: string) {
  const labels = answerExportLabels(report.locale), copy = reportLabels[report.locale];
  const number = new Intl.NumberFormat(report.locale, { maximumFractionDigits: 2 });
  const grade = report.score === null ? labels.ungraded : `${number.format(report.score)} / ${number.format(report.maxScore)}`;
  const submitted = report.submittedAt ? new Intl.DateTimeFormat(report.locale, { timeZone: report.timeZone, dateStyle: "medium", timeStyle: "short" }).format(new Date(report.submittedAt)) : null;
  const metadata = [report.attemptNumber === null ? null : `${labels.attempt} ${report.attemptNumber}`, submitted ? `${labels.submitted} ${submitted}` : null].filter(Boolean);
  const notes = [!report.published ? copy.unreleased : null, report.override ? copy.override : null,
    report.latePenalty === null ? null : `${copy.late} ${number.format(report.latePenalty)}%`].filter(Boolean);
  const calculated = report.calculatedScore !== undefined && report.score !== null && number.format(report.calculatedScore) !== number.format(report.score)
    ? `<p class="meta">${escape(copy.calculated)} ${escape(number.format(report.calculatedScore))} / ${escape(number.format(report.maxScore))}</p>` : "";
  const summary = `<article class="report-summary"><header><p class="course">${escape(report.courseTitle)} · ${escape(report.groupTitle)}</p>
      <h1>${escape(copy.title)}</h1><h2>${escape(report.activityTitle)}</h2><p class="report-student">${escape(report.studentName)}</p>
      ${metadata.length ? `<p class="meta">${escape(metadata.join(" · "))}</p>` : ""}</header>
      <h3>${escape(labels.summary)}</h3><div class="report-total"><div class="meta">${escape(copy.grade)}</div><strong>${escape(grade)}</strong>
      ${notes.length ? `<div class="meta">${escape(notes.join(" · "))}</div>` : ""}</div>${report.summary.map(reportBlockHtml).join("")}${calculated}</article>`;
  const details = report.sections.map(section => `<section><h3>${escape(section.title)}</h3>${section.blocks.map(reportBlockHtml).join("")}</section>`).join("");
  const comment = report.comment ? `<section><h3>${escape(labels.comments)}</h3><div class="report-text">${escape(report.comment)}</div></section>` : "";
  const reportCss = `.report-summary header{overflow-wrap:anywhere}.report-student{font-weight:bold;margin-top:10px}.report-total{background:#eef5fc;border:1px solid #c5d8eb;border-radius:8px;padding:13px 16px;margin-bottom:16px}.report-total strong{font-size:24pt}.report-details{break-before:page}.report-details>section+section{margin-top:22px}.report-text{white-space:pre-wrap;overflow-wrap:anywhere;margin:5px 0 10px}.report-details th:last-child{width:28%}`;
  return exportDocumentHtml(copy.title, report.locale, summary + (comment || details ? `<article class="report-details">${details}${comment}</article>` : ""), css + reportCss);
}
