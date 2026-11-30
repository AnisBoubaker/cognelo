import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CurrentUser } from "@cognelo/contracts";
import { applyAssignmentExceptions, resolveAssignmentExceptions } from "./activity-assignment-exceptions";

const db = vi.hoisted(() => ({
  $transaction: vi.fn(), $queryRaw: vi.fn(),
  testSubmissionClaim: { findUnique: vi.fn() },
  courseGroupParticipant: { findFirst: vi.fn() },
  test: { findFirst: vi.fn() },
  contentTypePluginInstallation: { findMany: vi.fn() },
  activityAttempt: { findMany: vi.fn(), findFirst: vi.fn(), findUniqueOrThrow: vi.fn(), update: vi.fn() },
  testItemAttempt: { findUnique: vi.fn(), upsert: vi.fn(), update: vi.fn() },
  testRevision: { findUnique: vi.fn(), findFirst: vi.fn(), create: vi.fn() }
}));

const gradebook = vi.hoisted(() => ({
  getActivityAttemptAvailability: vi.fn(),
  getActivityAttemptRegradeContext: vi.fn(),
  recordActivityAttemptGradingResult: vi.fn(),
  startActivityAttempt: vi.fn(),
  submitActivityAttempt: vi.fn()
}));

const groups = vi.hoisted(() => ({ getGroupAssignedActivity: vi.fn() }));
const sdk = vi.hoisted(() => ({ getActivityDefinition: vi.fn() }));

vi.mock("@cognelo/db", () => ({ prisma: db, Prisma: {} }));
vi.mock("@cognelo/activity-sdk", () => sdk);
vi.mock("./gradebook", () => gradebook);
vi.mock("./groups", () => groups);

import {
  gradeTestItemManually,
  getTestRuntime,
  getTestItemExecutionContext,
  getTestAttemptReview,
  recordTestItemAiFeedback,
  saveTestItemAttemptState,
  startOrResumeTestAttempt,
  submitTestAttempt,
  submitTestItemAttemptResult
} from "./test-execution";

const student: CurrentUser = {
  id: "student-1",
  email: "student@example.test",
  name: null,
  firstName: null,
  lastName: null,
  roles: ["student"]
};

const childActivity = {
  id: "mcq-1",
  courseId: "course-1",
  bankActivityId: null,
  activityVersionId: null,
  title: "Knowledge check",
  description: "",
  lifecycle: "published",
  config: { source: "## One\n\n- [x] Yes\n- [ ] No" },
  metadata: {},
  position: 0,
  activityTypeId: "type-mcq",
  activityType: { id: "type-mcq", key: "mcq", name: "MCQ", description: "" }
};

const testRecord = {
  id: "test-1",
  courseId: "course-1",
  activityId: "test-activity-1",
  settings: { timeLimitMinutes: null, navigationMode: "free", randomizeItems: false, allowResume: true },
  activity: {
    id: "test-activity-1",
    title: "Midterm",
    description: "Read carefully.",
    lifecycle: "published",
    config: {},
    metadata: {},
    activityType: { id: "type-test", key: "test", name: "Test", description: "" }
  },
  items: [{
    id: "item-1",
    testId: "test-1",
    activityId: "mcq-1",
    position: 0,
    pointsPossible: 10,
    isRequired: true,
    metadata: {},
    createdAt: new Date("2026-08-07T10:00:00.000Z"),
    updatedAt: new Date("2026-08-07T10:00:00.000Z"),
    activity: childActivity
  }]
};

function parentAttempt(overrides: Record<string, unknown> = {}) {
  return {
    gradebookItem: { gradesReleased: false },
    id: "parent-attempt-1",
    courseId: "course-1",
    groupId: "group-1",
    activityId: "test-activity-1",
    participantId: "participant-1",
    attemptNumber: 1,
    lifecycle: "started",
    pluginKey: "core:test",
    pluginVersion: "0.1.0",
    pluginAttemptRef: null,
    activityConfigFingerprint: "fingerprint",
    metadata: {
      manifest: {
        items: [{
          testItemId: "item-1",
          activityId: "mcq-1",
          activityTypeKey: "mcq",
          title: "Knowledge check",
          position: 0,
          pointsPossible: 10,
          isRequired: true
        }]
      }
    },
    startedAt: new Date("2026-08-07T10:00:00.000Z"),
    submittedAt: null,
    gradedAt: null,
    createdAt: new Date("2026-08-07T10:00:00.000Z"),
    updatedAt: new Date("2026-08-07T10:00:00.000Z"),
    ...overrides
  };
}

describe("compound Test execution", () => {
  afterEach(() => vi.useRealTimers());
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-08-07T10:00:00.000Z"));
    vi.clearAllMocks();
    db.$transaction.mockImplementation((run) => run(db));
    db.activityAttempt.findUniqueOrThrow.mockResolvedValue(parentAttempt());
    db.testSubmissionClaim.findUnique.mockResolvedValue(null);
    groups.getGroupAssignedActivity.mockResolvedValue({
      id: "assignment-1",
      activityType: { key: "test" },
      assignment: { id: "assignment-1", metadata: { timeLimitMinutes: 25 } }
    });
    db.courseGroupParticipant.findFirst.mockResolvedValue({ id: "participant-1" });
    db.test.findFirst.mockResolvedValue(testRecord);
    sdk.getActivityDefinition.mockReturnValue({ grading: { supportsCompositeExecution: true } });
    gradebook.getActivityAttemptAvailability.mockResolvedValue({
      canStart: true,
      reason: null,
      attemptsRemaining: 1
    });
    db.testItemAttempt.findUnique.mockResolvedValue(null);
    db.testRevision.findUnique.mockResolvedValue(null);
    db.testRevision.findFirst.mockResolvedValue(null);
    db.testRevision.create.mockResolvedValue({
      id: "revision-1",
      revisionNumber: 1,
      settings: testRecord.settings,
      items: [{
        sourceTestItemId: "item-1",
        sourceActivityId: "mcq-1",
        activityTypeKey: "mcq",
        title: "Knowledge check",
        position: 0,
        pointsPossible: 10,
        isRequired: true,
        activityFingerprint: "child-fingerprint"
      }]
    });
    gradebook.recordActivityAttemptGradingResult.mockResolvedValue({
      attempt: parentAttempt({ lifecycle: "graded" }),
      grade: { normalizedScore: 5, normalizedMaxScore: 10 }
    });
    gradebook.getActivityAttemptRegradeContext.mockResolvedValue({ activityTypeKey: "test" });
  });

  it("starts one generic parent attempt with a stable child manifest", async () => {
    db.activityAttempt.findFirst.mockResolvedValue(null);
    db.activityAttempt.findMany.mockResolvedValue([parentAttempt({ testItemAttempts: [] })]);

    const runtime = await startOrResumeTestAttempt(student, "course-1", "group-1", "test-activity-1");

    expect(gradebook.startActivityAttempt).toHaveBeenCalledWith(student, expect.objectContaining({
      activityId: "test-activity-1",
      pluginKey: "core:test",
      testRevisionId: "revision-1",
      metadata: expect.objectContaining({
        runtimeHandlerKey: "core:test",
        manifest: expect.objectContaining({
          settings: expect.objectContaining({ timeLimitMinutes: 25 }),
          items: [expect.objectContaining({ testItemId: "item-1", activityTypeKey: "mcq" })]
        })
      })
    }));
    expect(runtime.test.items).toHaveLength(1);
    expect(runtime.attempt?.id).toBe("parent-attempt-1");
  });

  it("withholds materials before start and across a blocked resume, and uses the frozen layout for history", async () => {
    const material = { kind: "material", id: "passage", title: "Current passage", contentTypeKey: "inactive", metadata: { privateKey: "never-send" } };
    db.test.findFirst.mockResolvedValue({ ...testRecord, settings: { ...testRecord.settings, allowResume: false, layout: [material] } });
    db.contentTypePluginInstallation.findMany.mockResolvedValue([]);
    db.activityAttempt.findMany.mockResolvedValueOnce([]).mockResolvedValueOnce([parentAttempt({
      metadata: { manifest: { sessionId: "original" } }
    })]);
    const before = await getTestRuntime(student, "course-1", "group-1", "test-activity-1");
    const blocked = await getTestRuntime(student, "course-1", "group-1", "test-activity-1", "attempt", "another");
    for (const runtime of [before, blocked]) expect(JSON.stringify(runtime)).not.toContain("passage");
    expect(blocked.resume.blocked).toBe(true);
    db.activityAttempt.findMany.mockResolvedValue([parentAttempt({ lifecycle: "submitted",
      testRevision: { title: "Frozen Test", description: "", items: [], settings: {
        layout: [{ ...material, title: "Frozen passage" }]
      } },
      metadata: { submissionManifest: { settings: {}, layoutOrder: ["m:passage", "q:item-1"], items: [{ testItemId: "item-1" }] } }
    })]);
    const previous = await getTestRuntime(student, "course-1", "group-1", "test-activity-1", "previous");
    expect(previous.test.settings.layout[0]).toEqual({ ...material, contentTypeKey: "unavailable", title: "Frozen passage", metadata: {} });
    expect(JSON.stringify(previous)).not.toContain("never-send");
  });

  it("updates a started Test time limit while preserving its authored settings", async () => {
    groups.getGroupAssignedActivity.mockResolvedValue({
      id: "assignment-1",
      activityType: { key: "test" },
      assignment: { id: "assignment-1", metadata: { timeLimitMinutes: 5 } }
    });
    db.activityAttempt.findMany.mockResolvedValue([parentAttempt({
      metadata: {
        manifest: {
          settings: { timeLimitMinutes: 20, navigationMode: "free", randomizeItems: false, allowResume: true },
          items: [{ testItemId: "item-1", activityId: "mcq-1", activityTypeKey: "mcq", pointsPossible: 10, isRequired: true }]
        }
      },
      testItemAttempts: []
    })]);

    await expect(getTestRuntime(student, "course-1", "group-1", "test-activity-1"))
      .resolves.toMatchObject({ test: { settings: { timeLimitMinutes: 5, navigationMode: "free" } } });
  });

  it("saves plugin-neutral item state and stores a weighted grading result", async () => {
    db.activityAttempt.findFirst.mockResolvedValue(parentAttempt());
    db.testItemAttempt.upsert
      .mockResolvedValueOnce({ id: "item-attempt-1", lifecycle: "started" })
      .mockResolvedValueOnce({ id: "item-attempt-1", lifecycle: "graded", normalizedScore: 5 });

    await saveTestItemAttemptState(
      student,
      "course-1",
      "group-1",
      "test-activity-1",
      "parent-attempt-1",
      "item-1",
      { answers: { "question-1": ["choice-1"] } }
    );
    await submitTestItemAttemptResult(
      student,
      "course-1",
      "group-1",
      "test-activity-1",
      "parent-attempt-1",
      "item-1",
      {
        state: { answers: { "question-1": ["choice-1"] } },
        gradingResult: { rawScore: 1, rawMaxScore: 2 }
      }
    );

    expect(db.testItemAttempt.upsert).toHaveBeenLastCalledWith(expect.objectContaining({
      create: expect.objectContaining({
        activityId: "mcq-1",
        lifecycle: "graded",
        rawScore: 1,
        rawMaxScore: 2,
        normalizedScore: 5,
        normalizedMaxScore: 10
      })
    }));
  });

  it("records an ungraded child as submitted without inventing a score", async () => {
    await submitTestItemAttemptResult(student, "course-1", "group-1", "test-activity-1", "parent-attempt-1", "item-1", {
      state: { sourceCode: "print(1)" }, gradingResult: null
    });
    expect(db.testItemAttempt.upsert).toHaveBeenLastCalledWith(expect.objectContaining({
      create: expect.objectContaining({ lifecycle: "submitted", rawScore: null, rawMaxScore: null, normalizedScore: null, gradedAt: null })
    }));
  });

  it("treats a trailing autosave after Test submission as an idempotent read", async () => {
    const gradedItemAttempt = {
      id: "item-attempt-1",
      lifecycle: "graded",
      result: { state: { answers: { "question-1": ["choice-1"] } } }
    };
    db.activityAttempt.findFirst.mockResolvedValue(parentAttempt({ lifecycle: "graded" }));
    db.testItemAttempt.findUnique.mockResolvedValue(gradedItemAttempt);

    await expect(saveTestItemAttemptState(
      student,
      "course-1",
      "group-1",
      "test-activity-1",
      "parent-attempt-1",
      "item-1",
      { answers: { "question-1": ["late-change"] } }
    )).resolves.toBe(gradedItemAttempt);

    expect(db.testItemAttempt.upsert).not.toHaveBeenCalled();
  });

  it("does not write an autosave queued before recovery or a submission claim", async () => {
    const saved = { id: "item-attempt-1", lifecycle: "started", result: { state: { sourceCode: "saved" } } };
    db.activityAttempt.findFirst.mockResolvedValue(parentAttempt());
    db.testItemAttempt.findUnique.mockResolvedValue(saved);
    db.activityAttempt.findUniqueOrThrow.mockResolvedValue(parentAttempt({ lifecycle: "submitted" }));
    await expect(saveTestItemAttemptState(student, "course-1", "group-1", "test-activity-1", "parent-attempt-1", "item-1", { sourceCode: "late" })).resolves.toEqual(saved);
    db.activityAttempt.findUniqueOrThrow.mockResolvedValue(parentAttempt());
    db.testSubmissionClaim.findUnique.mockResolvedValue({ status: "processing" });
    await expect(saveTestItemAttemptState(student, "course-1", "group-1", "test-activity-1", "parent-attempt-1", "item-1", { sourceCode: "late" })).resolves.toEqual(saved);
    expect(db.testItemAttempt.upsert).not.toHaveBeenCalled();
  });

  it("does not overwrite an item already graded by concurrent final submission", async () => {
    const gradedItemAttempt = { id: "item-attempt-1", lifecycle: "graded", result: { state: {} } };
    db.activityAttempt.findFirst.mockResolvedValue(parentAttempt());
    db.testItemAttempt.findUnique.mockResolvedValue(gradedItemAttempt);

    await expect(saveTestItemAttemptState(
      student,
      "course-1",
      "group-1",
      "test-activity-1",
      "parent-attempt-1",
      "item-1",
      { answers: {} }
    )).resolves.toBe(gradedItemAttempt);

    expect(db.testItemAttempt.upsert).not.toHaveBeenCalled();
  });

  it("permits read-only child loading from a submitted parent attempt", async () => {
    db.activityAttempt.findFirst.mockResolvedValue(parentAttempt({ lifecycle: "submitted" }));
    db.testItemAttempt.findUnique.mockResolvedValue({ id: "item-attempt-1", lifecycle: "graded" });

    await expect(getTestItemExecutionContext(
      student,
      "course-1",
      "group-1",
      "test-activity-1",
      "parent-attempt-1",
      "item-1",
      { allowCompletedParent: true }
    )).resolves.toMatchObject({ parentAttempt: { lifecycle: "submitted" } });

    expect(db.activityAttempt.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ lifecycle: { in: ["started", "submitted", "graded"] } })
    }));
  });

  it("rejects autosaves after the live time limit while allowing final submission grading", async () => {
    groups.getGroupAssignedActivity.mockResolvedValue({
      activityType: { key: "test" }, assignment: { id: "assignment-1", metadata: { timeLimitMinutes: 1 } }
    });
    const expiredAttempt = parentAttempt({
      startedAt: new Date(Date.now() - 120_000),
      metadata: {
        manifest: {
          settings: { timeLimitMinutes: 1 },
          items: [{ testItemId: "item-1", activityId: "mcq-1", isRequired: true }]
        }
      }
    });
    db.activityAttempt.findFirst.mockResolvedValue(expiredAttempt);

    await expect(getTestItemExecutionContext(
      student,
      "course-1",
      "group-1",
      "test-activity-1",
      "parent-attempt-1",
      "item-1"
    )).rejects.toMatchObject({ code: "TEST_TIME_LIMIT_EXPIRED" });

    await expect(getTestItemExecutionContext(
      student,
      "course-1",
      "group-1",
      "test-activity-1",
      "parent-attempt-1",
      "item-1",
      { allowExpiredParent: true }
    )).resolves.toMatchObject({ parentAttempt: { id: "parent-attempt-1" } });
  });

  it("allows child writes again after extending an expired initial limit", async () => {
    db.activityAttempt.findFirst.mockResolvedValue(parentAttempt({
      startedAt: new Date(Date.now() - 120_000),
      metadata: { manifest: { settings: { timeLimitMinutes: 1 }, items: [{ testItemId: "item-1", activityId: "mcq-1" }] } }
    }));
    await expect(getTestItemExecutionContext(student, "course-1", "group-1", "test-activity-1", "parent-attempt-1", "item-1"))
      .resolves.toMatchObject({ parentAttempt: { lifecycle: "started" } });
  });

  it.each(["section", "team", "student"])("caps the Test deadline and child writes at the effective %s Until", async (level) => {
    const until = "2026-08-07T10:05:00.000Z";
    const overrides = level === "section" ? {} : resolveAssignmentExceptions([{
      groupActivityId: "assignment-1", teamId: level === "team" ? "team-1" : null,
      participantId: level === "student" ? "participant-1" : null, priority: 0,
      settings: { overrideFields: ["availableUntil"], availableUntil: until }
    }]);
    groups.getGroupAssignedActivity.mockResolvedValue({ activityType: { key: "test" }, assignment: applyAssignmentExceptions({
      id: "assignment-1", metadata: { timeLimitMinutes: 25 }, availableUntil: level === "section" ? new Date(until) : null
    }, overrides) });
    db.activityAttempt.findMany.mockResolvedValue([parentAttempt({ testItemAttempts: [] })]);
    db.activityAttempt.findFirst.mockResolvedValue(parentAttempt());
    await expect(getTestRuntime(student, "course-1", "group-1", "test-activity-1")).resolves.toMatchObject({
      timing: { expiresAt: until, remainingSeconds: 300, isExpired: false }
    });
    vi.setSystemTime(new Date(until));
    await expect(getTestRuntime(student, "course-1", "group-1", "test-activity-1")).resolves.toMatchObject({ timing: { remainingSeconds: 0, isExpired: true } });
    await expect(getTestItemExecutionContext(student, "course-1", "group-1", "test-activity-1", "parent-attempt-1", "item-1"))
      .rejects.toMatchObject({ code: "TEST_TIME_LIMIT_EXPIRED" });
    await expect(getTestItemExecutionContext(student, "course-1", "group-1", "test-activity-1", "parent-attempt-1", "item-1", { allowExpiredParent: true }))
      .resolves.toMatchObject({ parentAttempt: { id: "parent-attempt-1" } });
  });

  it("applies a later or cleared Until to a reopened Test without extending past its duration", async () => {
    const attempt = parentAttempt({ testItemAttempts: [], metadata: { continuation: { reopenedAt: "2026-08-07T10:01:00.000Z" } } });
    db.activityAttempt.findMany.mockResolvedValue([attempt]);
    db.activityAttempt.findFirst.mockResolvedValue(attempt);
    vi.setSystemTime(new Date("2026-08-07T10:10:00.000Z"));
    groups.getGroupAssignedActivity.mockResolvedValue({ activityType: { key: "test" }, assignment: {
      id: "assignment-1", metadata: { timeLimitMinutes: 25 }, availableUntil: new Date("2026-08-07T10:05:00.000Z")
    } });
    await expect(getTestRuntime(student, "course-1", "group-1", "test-activity-1")).resolves.toMatchObject({ timing: { isExpired: true } });
    await expect(getTestItemExecutionContext(student, "course-1", "group-1", "test-activity-1", "parent-attempt-1", "item-1"))
      .rejects.toMatchObject({ code: "TEST_TIME_LIMIT_EXPIRED" });
    for (const [until, expiresAt] of [
      ["2026-08-07T10:15:00.000Z", "2026-08-07T10:15:00.000Z"],
      ["2026-08-07T11:00:00.000Z", "2026-08-07T10:25:00.000Z"],
      [null, "2026-08-07T10:25:00.000Z"]
    ]) {
      groups.getGroupAssignedActivity.mockResolvedValue({ activityType: { key: "test" }, assignment: {
        id: "assignment-1", metadata: { timeLimitMinutes: 25 }, availableUntil: until ? new Date(until) : null
      } });
      await expect(getTestRuntime(student, "course-1", "group-1", "test-activity-1")).resolves.toMatchObject({ timing: { expiresAt, isExpired: false } });
      await expect(getTestItemExecutionContext(student, "course-1", "group-1", "test-activity-1", "parent-attempt-1", "item-1"))
        .resolves.toMatchObject({ parentAttempt: { startedAt: attempt.startedAt } });
    }
  });

  it.each(["2026-08-07T10:03:00.000Z", null, undefined])("keeps submitted Until timing fixed (%s), including legacy history", async (submittedUntil) => {
    groups.getGroupAssignedActivity.mockResolvedValue({ activityType: { key: "test" }, assignment: {
      id: "assignment-1", metadata: { timeLimitMinutes: 60 }, availableUntil: new Date("2026-08-07T10:01:00.000Z")
    } });
    db.activityAttempt.findMany.mockResolvedValue([parentAttempt({
      lifecycle: "submitted",
      metadata: { ...(submittedUntil !== undefined ? { submittedAvailableUntil: submittedUntil } : {}), submittedTimeLimitMinutes: 10, manifest: { settings: { timeLimitMinutes: 5 }, items: [{ testItemId: "item-1", activityId: "mcq-1" }] } },
      testItemAttempts: []
    })]);
    await expect(getTestRuntime(student, "course-1", "group-1", "test-activity-1", "previous"))
      .resolves.toMatchObject({ timing: { timeLimitMinutes: 10, expiresAt: submittedUntil ?? "2026-08-07T10:10:00.000Z", isExpired: false } });
  });

  it("blocks child access from a new browser session when resume is disabled", async () => {
    db.test.findFirst.mockResolvedValue({ ...testRecord, settings: { ...testRecord.settings, allowResume: false } });
    db.activityAttempt.findFirst.mockResolvedValue(parentAttempt({
      metadata: {
        manifest: {
          sessionId: "session-original",
          settings: { allowResume: false },
          items: [{ testItemId: "item-1", activityId: "mcq-1", activityTypeKey: "mcq", pointsPossible: 10, isRequired: true }]
        }
      }
    }));

    await expect(getTestItemExecutionContext(
      student,
      "course-1",
      "group-1",
      "test-activity-1",
      "parent-attempt-1",
      "item-1",
      { sessionId: "session-new" }
    )).rejects.toMatchObject({ code: "TEST_RESUME_DISABLED" });

    await expect(getTestItemExecutionContext(
      student,
      "course-1",
      "group-1",
      "test-activity-1",
      "parent-attempt-1",
      "item-1",
      { sessionId: "session-original" }
    )).resolves.toMatchObject({ item: { id: "item-1" } });
  });

  it("requires all required child activities before submitting the parent attempt", async () => {
    db.activityAttempt.findFirst
      .mockResolvedValueOnce(parentAttempt({ testItemAttempts: [] }))
      .mockResolvedValueOnce(parentAttempt({
        testItemAttempts: [{
          testItemId: "item-1",
          activityId: "mcq-1",
          lifecycle: "graded",
          rawScore: 1,
          rawMaxScore: 2,
          normalizedScore: 5,
          normalizedMaxScore: 10,
          feedback: {}
        }]
      }))
      .mockResolvedValueOnce(parentAttempt({
        lifecycle: "submitted",
        testItemAttempts: [{
          testItemId: "item-1",
          activityId: "mcq-1",
          lifecycle: "graded",
          rawScore: 1,
          rawMaxScore: 2,
          normalizedScore: 5,
          normalizedMaxScore: 10,
          feedback: {}
        }]
      }));

    await expect(
      submitTestAttempt(student, "course-1", "group-1", "test-activity-1", "parent-attempt-1")
    ).rejects.toMatchObject({ code: "TEST_REQUIRED_ITEMS_INCOMPLETE" });

    db.activityAttempt.findMany.mockResolvedValue([
      parentAttempt({ lifecycle: "submitted", submittedAt: new Date(), testItemAttempts: [] })
    ]);
    await submitTestAttempt(student, "course-1", "group-1", "test-activity-1", "parent-attempt-1");

    expect(gradebook.submitActivityAttempt).toHaveBeenCalledWith(student, expect.objectContaining({
      attemptId: "parent-attempt-1",
      pluginAttemptRef: "parent-attempt-1"
    }), expect.anything());
    expect(gradebook.recordActivityAttemptGradingResult).toHaveBeenCalledWith(student, expect.objectContaining({
      attemptId: "parent-attempt-1",
      rawScore: 5,
      rawMaxScore: 10,
      source: "auto",
      normalizedResult: {
        studentFeedback: {
          kind: "test",
          details: {
            items: [expect.objectContaining({
              testItemId: "item-1",
              activityTypeKey: "mcq",
              title: "Knowledge check",
              pointsEarned: 5,
              pointsPossible: 10
            })]
          }
        }
      }
    }));
  });

  it("manually grades one child and recomputes the parent Test grade", async () => {
    const gradedItemAttempt = {
      id: "item-attempt-1",
      testItemId: "item-1",
      activityId: "mcq-1",
      lifecycle: "graded",
      rawScore: 1,
      rawMaxScore: 2,
      normalizedScore: 5,
      normalizedMaxScore: 10,
      feedback: {},
      result: { state: { answers: {} } }
    };
    db.activityAttempt.findFirst
      .mockResolvedValueOnce(parentAttempt({ lifecycle: "graded", testItemAttempts: [gradedItemAttempt] }))
      .mockResolvedValueOnce(parentAttempt({
        lifecycle: "graded",
        testItemAttempts: [{ ...gradedItemAttempt, rawScore: 8, rawMaxScore: 10, normalizedScore: 8 }]
      }));
    db.testItemAttempt.update.mockResolvedValue({ ...gradedItemAttempt, normalizedScore: 8 });

    await gradeTestItemManually(student, "course-1", "parent-attempt-1", "item-1", {
      score: 8,
      reason: "Accepted alternate answer"
    });

    expect(db.testItemAttempt.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: "item-attempt-1" },
      data: expect.objectContaining({ rawScore: 8, rawMaxScore: 10, normalizedScore: 8, normalizedMaxScore: 10 })
    }));
    expect(gradebook.recordActivityAttemptGradingResult).toHaveBeenCalledWith(student, expect.objectContaining({
      attemptId: "parent-attempt-1",
      rawScore: 8,
      rawMaxScore: 10,
      source: "manual",
      reason: "Accepted alternate answer"
    }), expect.anything());
  });

  it("returns submitted child state for teacher review without requiring a parent grade", async () => {
    db.activityAttempt.findFirst.mockResolvedValue(parentAttempt({
      lifecycle: "submitted",
      submittedAt: new Date("2026-08-07T11:00:00.000Z"),
      testItemAttempts: [{
        id: "item-attempt-1",
        updatedAt: new Date("2026-08-07T11:00:00.000Z"),
        testItemId: "item-1",
        activityId: "mcq-1",
        lifecycle: "graded",
        rawScore: 1,
        rawMaxScore: 2,
        normalizedScore: 5,
        normalizedMaxScore: 10,
        result: { state: { answers: { question1: ["choice1"] } } },
        feedback: {},
        activity: childActivity
      }]
    }));

    await expect(getTestAttemptReview(student, "course-1", "parent-attempt-1")).resolves.toMatchObject({
      id: "parent-attempt-1",
      lifecycle: "submitted",
      items: [{
        testItemId: "item-1",
        activityTypeKey: "mcq",
        title: "Knowledge check",
        itemAttempt: {
          normalizedScore: 5,
          state: { answers: { question1: ["choice1"] } }
        }
      }]
    });
  });

  it("rejects delayed AI feedback after a teacher edit and clears a replaced manual-grade marker", async () => {
    const gradedItemAttempt = { id: "item-attempt-1", testItemId: "item-1", normalizedMaxScore: 10, feedback: {} };
    db.activityAttempt.findFirst.mockResolvedValue(parentAttempt({ lifecycle: "submitted", testItemAttempts: [{
      ...gradedItemAttempt, updatedAt: new Date("2026-08-07T11:00:00.000Z"), result: { state: {}, manualGrading: { score: 5 } }
    }] }));
    const feedback = { feedback: { summary: "Generated" }, feedbackRef: "evaluation", feedbackVersion: 1, feedbackHash: "hash",
      gradingResult: { rawScore: 1, rawMaxScore: 1 } };
    await expect(recordTestItemAiFeedback(student, "course-1", "parent-attempt-1", "item-1", {
      ...feedback, expectedUpdatedAt: "2026-08-07T10:00:00.000Z"
    })).rejects.toMatchObject({ code: "TEST_REVIEW_CONFLICT" });
    expect(db.testItemAttempt.update).not.toHaveBeenCalled();
    db.testItemAttempt.update.mockResolvedValue({});
    await recordTestItemAiFeedback(student, "course-1", "parent-attempt-1", "item-1", {
      ...feedback, expectedUpdatedAt: "2026-08-07T11:00:00.000Z"
    });
    expect(db.testItemAttempt.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: gradedItemAttempt.id, updatedAt: new Date("2026-08-07T11:00:00.000Z") },
      data: expect.objectContaining({ result: expect.objectContaining({ manualGrading: null }) })
    }));
  });
});
