import type { CourseGradebookRow } from "./api";

export function classGradeStatistics(rows: Array<Pick<CourseGradebookRow,
  "assessmentMode" | "score" | "maxScore" | "status" | "gradeCompletion" | "submittedAttemptCount">>) {
  const submitted = rows.filter(row => row.submittedAttemptCount > 0).length;
  const scores = rows.flatMap(row => row.assessmentMode === "summative" && (row.status === "graded" || row.status === "late") &&
    (!row.gradeCompletion || row.gradeCompletion.status === "complete") &&
    row.score !== null && Number.isFinite(row.score) && Number.isFinite(row.maxScore) && row.maxScore > 0
    ? [row.score * 100 / row.maxScore] : []).sort((a, b) => a - b);
  const count = scores.length;
  const bands = Array<number>(10).fill(0);
  for (const score of scores) bands[Math.min(9, Math.max(0, Math.floor(score / 10)))]++;
  const mean = count ? scores.reduce((sum, score) => sum + score, 0) / count : null;
  const median = count ? (scores[Math.floor((count - 1) / 2)] + scores[Math.floor(count / 2)]) / 2 : null;
  const standardDeviation = mean === null ? null : Math.sqrt(scores.reduce((sum, score) => sum + (score - mean) ** 2, 0) / count);
  return { enrolled: rows.length, submitted, count, bands, mean, median, standardDeviation,
    lowest: scores[0] ?? null, highest: scores[count - 1] ?? null };
}
