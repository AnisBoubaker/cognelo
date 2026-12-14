import { describe, expect, it, vi } from "vitest";
import type { GradebookActionContext } from "@cognelo/activity-sdk/server";
import { hashAiFeedbackValue } from "@cognelo/core";
import { defaultHomeworkGrading, homeworkFeedbackDraft } from "./rubric";

const mocks = vi.hoisted(() => ({ assignment: vi.fn(), query: vi.fn() }));
vi.mock("./db-client", () => ({ prisma: { $queryRaw: mocks.query, pluginCodingHomeworkAssignment: { findUnique: mocks.assignment } } }));
vi.mock("./gradebook-actions", () => ({ currentHomeworkReportTargets: async () => ["one", "two", "three", "four"].map(submissionId => ({ submissionId })) }));
vi.mock("./saved-provided-targets", () => ({ savedProvidedTargets: async () => ({}) }));
const { homeworkClassOverview } = await import("./class-overview");

describe("homework Class overview", () => {
  it("counts shared work once, keeps skipped cases separate and averages challenge criteria by student", async () => {
    const criterion = { id: "quality", title: "Quality", description: "", weightPercent: 100 };
    const rubric = { criteria: [criterion], instructions: "" };
    const test = { title: "A valid path", code: 'printf("ok");', stdin: "", expectedOutput: "ok", outputMatchMode: "exact" as const };
    const policy = {
      ...defaultHomeworkGrading(), enabled: true, testWeightPercent: 20, codeWeightPercent: 40, questionsWeightPercent: 40,
      code: rubric, questions: rubric, functionTests: [{ filePath: "maze.c", name: "solve", weight: 1, cases: [test] }]
    };
    const updatedAt = new Date("2026-12-14T15:00:00Z");
    mocks.assignment.mockResolvedValue({ settings: { grading: policy }, updatedAt });
    const feedback = (code: number, answers: number[]) => {
      const draft = homeworkFeedbackDraft(policy, answers.map((_, index) => String(index)));
      draft.code.criteria[0].scorePercent = code;
      draft.questions.forEach((question, index) => { question.criteria[0].scorePercent = answers[index]; });
      return draft;
    };
    const result = { filePath: "maze.c", name: "solve", title: test.title, expectedOutput: "ok", weight: 1 };
    const run = (testCase: Record<string, unknown>) => ({ privateLatestTestRun: { finishedAt: updatedAt.toISOString(), cases: [{ ...result, ...testCase }] } });
    const one = feedback(72, [70, 90]);
    const two = feedback(68, [40]);
    const shared = { sharedCodeRubric: { policyHash: hashAiFeedbackValue(rubric), code: feedback(80, []).code } };
    const passed = run({ passed: true });
    mocks.query.mockResolvedValue([
      { id: "one", sharedSourceId: "team", metadata: passed, sourceMetadata: shared, feedback: { ...one, privateTestOverrides: { 0: "failed" } } },
      { id: "two", sharedSourceId: "team", metadata: passed, sourceMetadata: shared, feedback: two },
      { id: "three", sharedSourceId: null, metadata: run({ passed: false, execution: null, skippedReason: "missing" }), sourceMetadata: {}, feedback: feedback(60, [60]) },
      { id: "four", sharedSourceId: null, metadata: {}, sourceMetadata: {}, feedback: null }
    ]);
    const report = await homeworkClassOverview({ activity: { id: "homework" } } as GradebookActionContext);
    expect(report.handIns).toBe(3);
    expect(report.tests).toEqual([expect.objectContaining({ title: test.title, passed: 1, failed: 0, skipped: 1, notRun: 1 })]);
    expect(report.rubrics).toEqual([
      { kind: "code", criteria: [expect.objectContaining({ count: 2, average: 70, bands: [0, 0, 0, 1, 1] })] },
      { kind: "answers", criteria: [expect.objectContaining({ count: 3, average: 60, bands: [0, 0, 1, 1, 1] })] }
    ]);
  });
});
