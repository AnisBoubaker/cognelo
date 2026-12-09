import { describe, expect, it } from "vitest";
import type { GradingReportExportHandler } from "@cognelo/activity-sdk/server";
import { homeworkGradingReportContent } from "./grading-report";
import { defaultHomeworkGrading, homeworkFeedbackDraft } from "./rubric";

describe("homework grading reports", () => {
  it("uses saved function weights and grade scale while projecting only case names and outcomes", () => {
    const current = { ...defaultHomeworkGrading(), testWeightPercent: 90 };
    const input = { audience: "student", maxScore: 40, locale: "en", labels: {
      tests: "Tests", test: "Test", result: "Result", passed: "Passed", failed: "Failed"
    } } as Parameters<GradingReportExportHandler>[0];
    const saved = {
      ...homeworkFeedbackDraft({ ...current, enabled: true, testWeightPercent: 50, codeWeightPercent: 50, questionsWeightPercent: 0 }, []),
      testScore: 62.5,
      testResults: [
        { filePath: "project.c", name: "sort", weight: 3, passed: 1, total: 2 },
        { filePath: "project.c", name: "swap", weight: 1, passed: 1, total: 1 },
        { filePath: "project.c", name: "optional", weight: 0, passed: 1, total: 1 }
      ],
      privateTestCases: [{ filePath: "project.c", name: "sort", title: "Duplicate entries", passed: false, expectedOutput: "private expected value" }]
    };
    const report = homeworkGradingReportContent(input, saved, current, []);
    expect(report.summary).toEqual([expect.objectContaining({ rows: [["Tests", "20", "12.5"], ["Code rubric", "20", "Pending"]] })]);
    expect(report.sections[0].blocks).toEqual(expect.arrayContaining([
      { kind: "text", title: "sort", text: "project.c\nContribution to total 7.5 / 15" },
      { kind: "text", title: "swap", text: "project.c\nContribution to total 5 / 5" },
      { kind: "text", title: "optional", text: "project.c\nContribution to total Unscored (0)" },
      { kind: "table", headers: ["Test", "Result"], rows: [["Duplicate entries", "Failed"]] }
    ]));
    expect(JSON.stringify(report)).not.toContain("private expected value");
  });
});
