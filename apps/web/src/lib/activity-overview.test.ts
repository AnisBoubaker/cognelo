import { expect, it } from "vitest";
import type { CourseGradebookRow } from "./api";
import { classGradeStatistics } from "./activity-overview";

it("normalizes final grades and excludes incomplete and formative rows from the distribution", () => {
  const row = { assessmentMode: "summative", score: 12, maxScore: 20, status: "graded", gradeCompletion: null, submittedAttemptCount: 1 } as const;
  const partial: CourseGradebookRow["gradeCompletion"] = { status: "partial", completedComponentCount: 1, requiredComponentCount: 2 };
  const overview = classGradeStatistics([
    row,
    { ...row, score: 40, maxScore: 50 },
    { ...row, score: 100, maxScore: 100, status: "late" },
    { ...row, score: 0, maxScore: 10, gradeCompletion: partial },
    { ...row, score: 18, assessmentMode: "formative" },
    { ...row, score: null, status: "missing", submittedAttemptCount: 0 }
  ]);
  expect(overview).toMatchObject({ enrolled: 6, submitted: 5, count: 3, mean: 80, median: 80, lowest: 60, highest: 100,
    bands: [0, 0, 0, 0, 0, 0, 1, 0, 1, 1] });
  expect(overview.standardDeviation).toBeCloseTo(Math.sqrt(800 / 3));
});
