vi.mock("./activity-ip", async importOriginal => ({
  ...await importOriginal<typeof import("./activity-ip")>(),
  getActivityIpFlags: async () => new Map()
}));
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CurrentUser } from "@cognelo/contracts";
const mocks = vi.hoisted(() => ({ flags: vi.fn(), authorize: vi.fn(), view: vi.fn(), research: vi.fn(), db: {
  $transaction: vi.fn(), $queryRaw: vi.fn(), activityAttempt: { findFirst: vi.fn() }, grade: { findUnique: vi.fn() },
  activityEvaluationFlagDecision: { findUnique: vi.fn(), findMany: vi.fn(), upsert: vi.fn() }, courseAuditEvent: { create: vi.fn() }
} }));
vi.mock("@cognelo/db", () => ({ prisma: mocks.db }));
vi.mock("@cognelo/activity-sdk", () => ({ getActivityPluginForActivityType: () => ({ key: "future-plugin" }) }));
vi.mock("@cognelo/activity-sdk/server", () => ({ resolvePluginEvaluationFlagHandler: (key: string) => key === "provider" ? mocks.flags : null }));
vi.mock("./authorization", () => ({ assertCanGradeGroup: mocks.authorize, assertCanViewCourseGradebook: mocks.view }));
vi.mock("./ai-feedback", () => ({ recordAiFeedbackResearchEvent: mocks.research }));
vi.mock("./gradebook", () => ({ assignmentAssessmentMode: (metadata: { assessmentMode?: string }) => metadata.assessmentMode === "formative" ? "formative" : "summative", sanitizeStudentGradeFeedback: (value: { studentFeedback?: unknown }) => value.studentFeedback ?? null }));
import { getEvaluationFlagReview, saveEvaluationFlagDecision, getGradebookEvaluationFlagStates, evaluationFlagRowKey } from "./evaluation-flags";

const user = { id: "teacher", roles: ["teacher"] } as CurrentUser;
const flag = { kind: "possible_unauthorized_assistance" as const, reasonCode: "low-score", messages: { en: "Answer average 40% is below 60%." } };
const submittedAt = new Date("2026-11-28T12:00:00Z");
const attempt = { id: "attempt", courseId: "course", groupId: "section", groupActivityId: "assignment", activityId: "activity", gradebookItemId: "item", participantId: "student", userId: "learner",
  lifecycle: "submitted", assessmentMode: "summative", attemptNumber: 1, pluginAttemptRef: "source", submittedAt, metadata: {},
  activity: { activityType: { key: "provider" } }, groupActivity: { metadata: { assessmentMode: "summative" } } };
const row = { activityId: "activity", activityTypeKey: "provider", groupId: "section", participantId: "student", assessmentMode: "summative", feedback: null, gradeCompletionContext: { gradingResult: {} },
  attempts: [{ id: "attempt", lifecycle: "submitted", assessmentMode: "summative", attemptNumber: 1, pluginAttemptRef: "source", submittedAt: submittedAt.toISOString() }] };
type Stored = { id: string; attemptId: string; submissionKey: string; decision: string; version: number; reason: string; decidedAt: Date; actor: { firstName: string; lastName: string; name: null } };
let stored: Stored[] = [];
beforeEach(() => {
  vi.resetAllMocks(); stored = [];
  mocks.db.$transaction.mockImplementation(async callback => callback(mocks.db));
  mocks.db.activityAttempt.findFirst.mockImplementation(async input => input.select ? { id: "attempt" } : attempt);
  mocks.db.grade.findUnique.mockResolvedValue(null);
  mocks.flags.mockResolvedValue({ student: [flag] });
  mocks.db.activityEvaluationFlagDecision.findUnique.mockImplementation(async input => stored.find(item => item.attemptId === input.where.attemptId_kind_submissionKey.attemptId && item.submissionKey === input.where.attemptId_kind_submissionKey.submissionKey) ?? null);
  mocks.db.activityEvaluationFlagDecision.findMany.mockImplementation(async input => stored.filter(item => input.where.attemptId.in.includes(item.attemptId) && input.where.submissionKey.in.includes(item.submissionKey)));
  mocks.db.activityEvaluationFlagDecision.upsert.mockImplementation(async input => {
    const previous = stored.find(item => item.submissionKey === input.where.attemptId_kind_submissionKey.submissionKey);
    const next = { ...(previous ?? input.create), ...input.update, id: previous?.id ?? `decision-${stored.length}`, version: previous ? previous.version + 1 : 1,
      actor: { firstName: "Grading", lastName: "Teacher", name: null } };
    stored = [...stored.filter(item => item.submissionKey !== next.submissionKey), next]; return next;
  });
});
async function decide(decision: "flagged" | "not_flagged" | "automatic", reason: string) {
  const { review } = await getEvaluationFlagReview(user, "course", "attempt");
  return saveEvaluationFlagDecision(user, "course", "attempt", { decision, reason, expectedRevision: review.revision });
}
describe("teacher evaluation-flag decisions", () => {
  it("confirms and clears automatic flags, preserving the automatic result and research ground truth", async () => {
    const confirmed = await decide("flagged", "Verified understanding orally.");
    expect(confirmed.review).toMatchObject({ automaticFlagged: true, effectiveFlagged: true, decision: { value: "flagged", reviewerName: "Grading Teacher" } });
    const cleared = await decide("not_flagged", "The student explained the missed answer.");
    expect(cleared.review).toMatchObject({ automaticFlagged: true, effectiveFlagged: false, decision: { value: "not_flagged" } });
    expect(mocks.research.mock.calls.map(call => call[0].outcome)).toEqual(["confirmed", "overruled"]);
    expect(mocks.research.mock.calls[1][0]).toMatchObject({ eventType: "evaluation_flag_teacher_decision", actorUserId: "teacher", participantId: "student", attemptId: "attempt",
      metadata: { previousFlagged: true, nextFlagged: false, automaticFlagged: true, automaticSnapshot: [flag], reason: "The student explained the missed answer." } });
    expect(mocks.research.mock.calls[1][1]).toBe(mocks.db);
    expect(mocks.db.courseAuditEvent.create).toHaveBeenCalledTimes(2);
  });
  it("can manually flag an unflagged result in another plugin without any automatic flag reader", async () => {
    mocks.db.activityAttempt.findFirst.mockImplementation(async input => input.select ? { id: "attempt" } : { ...attempt, activity: { activityType: { key: "no-provider" } } });
    const result = await decide("flagged", "The student reported receiving prohibited assistance.");
    expect(result.review).toMatchObject({ automaticFlagged: false, effectiveFlagged: true });
    expect(mocks.flags).not.toHaveBeenCalled();
    expect(mocks.research.mock.calls[0][0].outcome).toBe("flagged");
  });
  it("retains an override when automatic evidence changes, and can explicitly return to automatic", async () => {
    await decide("not_flagged", "Reviewed by the teacher.");
    mocks.flags.mockResolvedValue({ student: [{ ...flag, messages: { en: "New automatic evidence." } }] });
    const state = await getGradebookEvaluationFlagStates(user, "course", [row]);
    expect(state.get(evaluationFlagRowKey(row))).toMatchObject({ flags: [], review: { automaticFlagged: true, effectiveFlagged: false } });
    expect(mocks.research).toHaveBeenCalledTimes(1);
    const reset = await decide("automatic", "A fresh automatic assessment is appropriate.");
    expect(reset.review.effectiveFlagged).toBe(true);
    expect(mocks.research.mock.calls[1][0].outcome).toBe("reset_to_automatic");
  });
  it("rejects stale decisions and stale automatic results without adding research records", async () => {
    const { review } = await getEvaluationFlagReview(user, "course", "attempt");
    await saveEvaluationFlagDecision(user, "course", "attempt", { decision: "flagged", reason: "Checked", expectedRevision: review.revision });
    await expect(saveEvaluationFlagDecision(user, "course", "attempt", { decision: "not_flagged", reason: "Stale", expectedRevision: review.revision })).rejects.toMatchObject({ code: "EVALUATION_FLAG_DECISION_CHANGED" });
    expect(mocks.research).toHaveBeenCalledTimes(1);
    const current = await getEvaluationFlagReview(user, "course", "attempt"); mocks.flags.mockResolvedValue({});
    await expect(saveEvaluationFlagDecision(user, "course", "attempt", { decision: "flagged", reason: "Old evidence", expectedRevision: current.review.revision })).rejects.toMatchObject({ code: "EVALUATION_FLAG_DECISION_CHANGED" });
    expect(mocks.research).toHaveBeenCalledTimes(1);
  });
  it("requires a reason and grading scope, and rejects unfinished, old and formative attempts", async () => {
    await expect(saveEvaluationFlagDecision(user, "course", "attempt", { decision: "flagged", reason: " ", expectedRevision: "0".repeat(64) })).rejects.toThrow();
    expect(mocks.db.$transaction).not.toHaveBeenCalled();
    mocks.authorize.mockRejectedValueOnce(new Error("No section access"));
    await expect(getEvaluationFlagReview(user, "course", "attempt")).rejects.toThrow("No section access");
    for (const patch of [{ lifecycle: "started" }, { lifecycle: "deleted" }, { assessmentMode: "formative" }]) {
      mocks.db.activityAttempt.findFirst.mockResolvedValueOnce({ ...attempt, ...patch });
      await expect(getEvaluationFlagReview(user, "course", "attempt")).rejects.toMatchObject({ code: "EVALUATION_FLAG_SUBMISSION_REQUIRED" });
    }
    mocks.db.activityAttempt.findFirst.mockImplementation(async input => input.select ? { id: "newer" } : attempt);
    await expect(getEvaluationFlagReview(user, "course", "attempt")).rejects.toMatchObject({ code: "EVALUATION_FLAG_SUBMISSION_CHANGED" });
    expect(mocks.research).not.toHaveBeenCalled();
  });
  it("starts a new submission epoch without applying or erasing the old teacher decision", async () => {
    await decide("not_flagged", "Cleared old submission.");
    const changed = { ...attempt, pluginAttemptRef: "replacement", submittedAt: new Date("2026-11-28T14:00:00Z") };
    mocks.db.activityAttempt.findFirst.mockImplementation(async input => input.select ? { id: "attempt" } : changed);
    const result = await getEvaluationFlagReview(user, "course", "attempt");
    expect(result.review).toMatchObject({ decision: null, automaticFlagged: true, effectiveFlagged: true });
    expect(stored).toHaveLength(1); expect(mocks.research).toHaveBeenCalledTimes(1);
  });
});
