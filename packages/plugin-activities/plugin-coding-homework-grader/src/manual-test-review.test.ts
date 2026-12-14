import { describe, expect, it } from "vitest";
import { manualHomeworkTestReview, scoreManualTestReview } from "./manual-test-review";
import type { HomeworkTestResult } from "./function-tests";

const plan = [
  { filePath: "maze.c", name: "solve", title: "Single path", weight: 1 },
  { filePath: "maze.c", name: "solve", title: "Multiple paths", weight: 1 }
];
const recorded: HomeworkTestResult[] = [{ ...plan[0], passed: true }, { ...plan[1], passed: false, skippedReason: "signature" }];
const assignmentVersion = "2026-12-14T10:00:00.000Z";
const finishedAt = "2026-12-14T12:00:00.000Z";
const feedback = {
  kind: "homework_rubric", code: { criteria: [] }, questions: [], codeWeightPercent: 0, questionsWeightPercent: 0,
  privateTestCases: recorded, privateTestOverrides: { 1: "passed" }, privateGradedTestRunAt: finishedAt
};
const run = { privateLatestTestRun: { cases: recorded, finishedAt, assignmentVersion } };

describe("shared reviews of completed homework tests", () => {
  it("lets a teacher share legacy individual overrides from a completed run and restores the original verdict when cleared", () => {
    expect(manualHomeworkTestReview(run, {}, plan, assignmentVersion, { feedback })).toBeNull();
    const editable = manualHomeworkTestReview(run, {}, plan, assignmentVersion, { shared: true, feedback })!;
    expect(editable.review).toMatchObject({ canShareExistingOutcomes: true, outcomes: { 1: "passed" } });
    expect(scoreManualTestReview(editable.review, editable.review.outcomes)?.testScore).toBe(100);
    const owner = { privateTestCaseReview: { completed: editable.completed, outcomes: editable.review.outcomes,
      planKey: editable.planKey, revision: "5ac64cf5-4484-4ad1-98c4-fd94c83bcabd" } };
    const peer = manualHomeworkTestReview({}, owner, plan, assignmentVersion, { shared: true })!;
    expect(peer.review).toMatchObject({ hasSavedDecisions: true, canShareExistingOutcomes: false, outcomes: { 1: "passed" } });
    expect(peer.review.version).not.toBe(editable.review.version);
    expect(scoreManualTestReview(peer.review, {})?.testScore).toBe(50);
  });

  it("opens older completed team grades from their recorded cases when there is no detailed run", () => {
    const legacy = manualHomeworkTestReview({}, {}, plan, assignmentVersion, { shared: true, feedback })!;
    expect(legacy.completed?.cases).toEqual(recorded);
    expect(legacy.review.outcomes).toEqual({ 1: "passed" });
  });
});
