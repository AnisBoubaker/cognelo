vi.mock("./activity-ip", async importOriginal => ({
  ...await importOriginal<typeof import("./activity-ip")>(),
  getActivityIpFlags: async () => new Map()
}));
import { registerActivityPlugin } from "@cognelo/activity-sdk";
import { recoverExpiredTestAttempts } from "./test-timeout-recovery";
vi.mock("./test-timeout-recovery", () => ({ recoverExpiredTestAttempts: vi.fn().mockResolvedValue(0) }));
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CurrentUser } from "@cognelo/contracts";

const tx = vi.hoisted(() => ({
  $queryRaw: vi.fn(),
  activityAttempt: {
    count: vi.fn(),
    findMany: vi.fn(),
    create: vi.fn(),
    findFirst: vi.fn(),
    update: vi.fn()
  },
  grade: {
    delete: vi.fn(),
    findUnique: vi.fn(),
    update: vi.fn(),
    upsert: vi.fn()
  },
  gradeEvent: {
    create: vi.fn(),
    findMany: vi.fn()
  },
  gradebookItem: {
    update: vi.fn()
  }
}));

const mockPrisma = vi.hoisted(() => ({
  $queryRaw: vi.fn().mockResolvedValue([]),
  activityEvaluationFlagDecision: { findMany: vi.fn().mockResolvedValue([]) },
  activityAssignmentException: { findMany: vi.fn() },
  $transaction: vi.fn(async (handler: (transaction: typeof tx) => unknown) => handler(tx)),
  activityAttempt: {
    count: vi.fn(),
    findFirst: vi.fn(),
    findMany: vi.fn(),
    findUnique: vi.fn(),
    update: vi.fn()
  },
  courseGroupActivity: {
    findFirst: vi.fn(),
    findMany: vi.fn()
  },
  courseGroupParticipant: {
    findFirst: vi.fn()
  },
  courseGroup: {
    findFirst: vi.fn(),
    findMany: vi.fn()
  },
  courseContentItem: {
    findMany: vi.fn()
  },
  gradebookItem: {
    createMany: vi.fn(),
    findFirst: vi.fn(),
    findMany: vi.fn(),
    upsert: vi.fn()
  }
}));

const authMocks = vi.hoisted(() => ({
  assertCanGradeGroup: vi.fn(),
  assertCanReleaseCourseGrades: vi.fn(),
  assertCanViewCourse: vi.fn(),
  assertCanViewCourseGradebook: vi.fn().mockResolvedValue({ gradingGroupIds: null }),
  canManageCourse: vi.fn(),
  isAdmin: vi.fn()
}));

vi.mock("@cognelo/db", () => ({
  prisma: mockPrisma,
  Prisma: {
    TransactionIsolationLevel: { Serializable: "Serializable" },
    PrismaClientKnownRequestError: class PrismaClientKnownRequestError extends Error {}
  }
}));

vi.mock("./authorization", () => authMocks);

const {
  assignmentAssessmentMode,
  getActivityAttemptRegradeContext,
  getActivityAttemptRegradeContexts,
  getActivityAttemptAvailability,
  getCourseGradebook,
  getCourseGradebookCsv,
  getStudentReleasedGrades,
  getStudentActivitySubmissionAudit,
  listCourseActivityInProgressAttempts,
  deleteActivitySubmission,
  overrideGradebookGrade,
  recordActivityAttemptGradingResult,
  setGradebookItemRelease,
  startActivityAttempt,
  submitActivityAttempt
} = await import("./gradebook");

describe("assignment assessment mode", () => {
  it("maps formative AI policy to formative attempts while preserving the legacy summative default", () => {
    expect(assignmentAssessmentMode({ assessmentMode: "formative_ai" })).toBe("formative");
    expect(assignmentAssessmentMode({ assessmentMode: "formative" })).toBe("formative");
    expect(assignmentAssessmentMode({ assessmentMode: "summative" })).toBe("summative");
    expect(assignmentAssessmentMode(undefined)).toBe("summative");
  });
});

const studentUser: CurrentUser = {
  id: "student-1",
  email: "student@example.test",
  name: "Student One",
  firstName: "Student",
  lastName: "One",
  roles: ["student"]
};

const teacherUser: CurrentUser = {
  id: "teacher-1",
  email: "teacher@example.test",
  name: "Ada Teacher",
  firstName: "Ada",
  lastName: "Teacher",
  roles: ["teacher"]
};

const groupActivity = {
  id: "assignment-1",
  groupId: "group-1",
  activityId: "activity-1",
  availableUntil: null,
  group: { courseId: "course-1" },
  activity: {
    id: "activity-1",
    activityVersionId: "version-1"
  },
  gradebookItem: {
    id: "gradebook-item-1",
    pointsPossible: 100,
    gradingMode: "points",
    passThresholdPoints: null,
    passThresholdOutOf: null,
    gradesReleased: false,
    attemptLimitMode: "unlimited",
    maxAttempts: null,
    gradeStrategy: "latest",
    dropLowestAttempt: false,
    lateSubmissionsAllowed: false,
    latePenaltyPercent: null,
    latePenaltyIntervalMinutes: null,
    latePenaltyMaxPercent: null,
    lateGracePeriodMinutes: null
  }
};

const participant = {
  id: "participant-1",
  userId: "student-1"
};
const testNow = new Date("2026-05-18T15:00:00.000Z");

describe("gradebook attempt services", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPrisma.activityAssignmentException.findMany.mockResolvedValue([]);
    mockPrisma.$transaction.mockImplementation(async (handler: (transaction: typeof tx) => unknown) => handler(tx));
    mockPrisma.courseGroupActivity.findFirst.mockResolvedValue(groupActivity);
    mockPrisma.courseGroupParticipant.findFirst.mockResolvedValue(participant);
    tx.activityAttempt.count.mockImplementation((input) => mockPrisma.activityAttempt.count(input));
    tx.activityAttempt.findMany.mockImplementation((input) => mockPrisma.activityAttempt.findMany(input));
    mockPrisma.activityAttempt.count.mockResolvedValue(0);
    mockPrisma.activityAttempt.findMany.mockResolvedValue([]);
    mockPrisma.activityAttempt.update.mockImplementation(async ({ data }) => ({ id: "attempt-1", ...data }));
    mockPrisma.courseGroup.findMany.mockResolvedValue([]);
    mockPrisma.courseContentItem.findMany.mockResolvedValue([]);
    mockPrisma.gradebookItem.findMany.mockResolvedValue([]);
    mockPrisma.gradebookItem.upsert.mockResolvedValue({ id: "gradebook-item-1" });
    mockPrisma.courseGroupActivity.findMany.mockResolvedValue([]);
    tx.activityAttempt.findFirst.mockResolvedValue({ attemptNumber: 2 });
    tx.activityAttempt.create.mockImplementation(async ({ data }) => ({ id: "attempt-3", ...data }));
    tx.activityAttempt.update.mockImplementation(async ({ data }) => ({ id: "attempt-1", ...data }));
    tx.grade.findUnique.mockResolvedValue(null);
    tx.grade.update.mockImplementation(async ({ data }) => ({ id: "grade-1", ...data }));
    tx.grade.delete.mockResolvedValue({ id: "grade-1" });
    tx.grade.upsert.mockImplementation(async ({ create, update }) => ({ id: "grade-1", ...create, ...update }));
    tx.gradeEvent.create.mockResolvedValue({ id: "event-1" });
    tx.gradeEvent.findMany.mockResolvedValue([]);
    tx.gradebookItem.update.mockImplementation(async ({ data }) => ({ id: "gradebook-item-1", ...data }));
    authMocks.canManageCourse.mockResolvedValue(false);
    authMocks.assertCanViewCourse.mockResolvedValue(undefined);
    authMocks.isAdmin.mockReturnValue(false);
  });

  it("starts a numbered core attempt for the current group participant", async () => {
    const now = new Date("2026-05-18T14:00:00.000Z");

    await expect(
      startActivityAttempt(studentUser, {
        courseId: "course-1",
        groupId: "group-1",
        activityId: "activity-1",
        pluginKey: "parsons",
        pluginVersion: "0.1.0",
        pluginAttemptRef: "plugin-attempt-1",
        activityConfigFingerprint: "fingerprint-1",
        metadata: { replacementAllowed: true, replacementOfAttemptId: "untrusted-grant", safeMarker: "retained" },
        now
      })
    ).resolves.toMatchObject({
      id: "attempt-3",
      attemptNumber: 3,
      participantId: "participant-1",
      pluginKey: "parsons",
      pluginAttemptRef: "plugin-attempt-1"
    });

    expect(mockPrisma.courseGroupParticipant.findFirst).toHaveBeenCalledWith({
      where: { groupId: "group-1", userId: "student-1" }
    });
    expect(tx.activityAttempt.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        courseId: "course-1",
        groupId: "group-1",
        groupActivityId: "assignment-1",
        activityId: "activity-1",
        gradebookItemId: "gradebook-item-1",
        participantId: "participant-1",
        userId: "student-1",
        attemptNumber: 3,
        startedAt: now,
        activityVersionId: "version-1"
      })
    });
    const metadata = tx.activityAttempt.create.mock.calls[0][0].data.metadata;
    expect(metadata.safeMarker).toBe("retained");
    expect(metadata).not.toHaveProperty("replacementAllowed");
    expect(metadata).not.toHaveProperty("replacementOfAttemptId");
  });

  it("uses the student's due date and attempt allowance ahead of a matching team exception", async () => {
    mockPrisma.courseGroupActivity.findFirst.mockResolvedValue({ ...groupActivity, availableUntil: new Date("2026-05-17T12:00:00.000Z"), gradebookItem: { ...groupActivity.gradebookItem, attemptLimitMode: "max_attempts", maxAttempts: 1 } });
    const teamException = { groupActivityId: "assignment-1", teamId: "team", participantId: null, priority: 0, team: { members: [{ participantId: participant.id }] }, settings: { overrideFields: ["attempts", "availableUntil"], availableUntil: null, gradebookSettings: { attemptLimitMode: "max_attempts", maxAttempts: 2 } } };
    mockPrisma.activityAssignmentException.findMany.mockResolvedValue([
      teamException,
      { groupActivityId: "assignment-1", teamId: null, participantId: participant.id, priority: 1, settings: { overrideFields: ["attempts"], gradebookSettings: { attemptLimitMode: "max_attempts", maxAttempts: 3 } } }
    ]);
    mockPrisma.activityAttempt.count.mockResolvedValue(2);
    const input = { courseId: "course-1", groupId: "group-1", activityId: "activity-1", now: testNow };
    await expect(getActivityAttemptAvailability(studentUser, input)).resolves.toMatchObject({ canStart: true, maxAttempts: 3, attemptsRemaining: 1 });
    mockPrisma.activityAssignmentException.findMany.mockResolvedValue([teamException]);
    await expect(getActivityAttemptAvailability(studentUser, input)).resolves.toMatchObject({ canStart: false, reason: "ATTEMPT_LIMIT_REACHED", maxAttempts: 2 });
  });

  it("reuses an untimed reopened attempt without rewriting its original authored snapshot", async () => {
    mockPrisma.activityAttempt.findMany.mockResolvedValue([{
      id: "reopened-attempt", pluginAttemptRef: "old-artifact", activityConfigFingerprint: "original-config", testRevisionId: "original-revision",
      metadata: { continuation: { reopenedAt: "2026-10-12T10:00:00Z" } }
    }]);
    await startActivityAttempt(studentUser, {
      courseId: "course-1", groupId: "group-1", activityId: "activity-1", pluginKey: "mcq", pluginVersion: "0.1.0",
      pluginAttemptRef: "new-artifact", activityConfigFingerprint: "later-config", testRevisionId: "later-revision"
    });
    expect(tx.activityAttempt.update).toHaveBeenCalledWith({
      where: { id: "reopened-attempt" },
      data: expect.objectContaining({ pluginAttemptRef: "new-artifact", activityConfigFingerprint: "original-config", testRevisionId: "original-revision" })
    });
    expect(tx.activityAttempt.create).not.toHaveBeenCalled();
    expect(mockPrisma.activityAttempt.count).not.toHaveBeenCalled();
  });

  it("keeps an active Test reachable from history even when its last attempt is in progress", async () => {
    mockPrisma.courseGroupActivity.findFirst.mockResolvedValue({ ...groupActivity, metadata: { assessmentMode: "summative" }, gradebookItem: { ...groupActivity.gradebookItem, attemptLimitMode: "max_attempts", maxAttempts: 2 } });
    mockPrisma.activityAttempt.count.mockResolvedValue(2);
    mockPrisma.activityAttempt.findMany.mockResolvedValue([{ id: "active-test", pluginKey: "core:test", metadata: {} }]);
    await expect(getActivityAttemptAvailability(studentUser, { courseId: "course-1", groupId: "group-1", activityId: "activity-1" })).resolves.toMatchObject({
      canStart: true, activeAttemptId: "active-test", attemptsRemaining: 0
    });
    expect(tx.activityAttempt.create).not.toHaveBeenCalled();
  });

  it("reuses the active timed attempt when the activity plugin creates its submission", async () => {
    mockPrisma.activityAttempt.findMany.mockResolvedValue([{
      id: "timed-attempt-1",
      attemptNumber: 1,
      pluginAttemptRef: null,
      activityConfigFingerprint: null,
      testRevisionId: null,
      metadata: { timedAttempt: true, timeLimitSnapshotMinutes: 45 }
    }]);

    await expect(startActivityAttempt(studentUser, {
      courseId: "course-1",
      groupId: "group-1",
      activityId: "activity-1",
      pluginKey: "mcq",
      pluginVersion: "0.1.0",
      pluginAttemptRef: "mcq-submission-1",
      metadata: { responseStored: true }
    })).resolves.toMatchObject({ id: "attempt-1", pluginKey: "mcq" });

    expect(tx.activityAttempt.update).toHaveBeenCalledWith({
      where: { id: "timed-attempt-1" },
      data: expect.objectContaining({
        pluginKey: "mcq",
        pluginAttemptRef: "mcq-submission-1",
        metadata: {
          timedAttempt: true,
          timeLimitSnapshotMinutes: 45,
          responseStored: true
        }
      })
    });
    expect(tx.activityAttempt.create).not.toHaveBeenCalled();
  });

  it("stores formative mode on core attempts without applying summative release or attempt limits", async () => {
    mockPrisma.courseGroupActivity.findFirst.mockResolvedValue({
      ...groupActivity,
      metadata: { assessmentMode: "formative" },
      gradebookItem: {
        ...groupActivity.gradebookItem,
        gradesReleased: true,
        attemptLimitMode: "max_attempts",
        maxAttempts: 1
      }
    });
    mockPrisma.activityAttempt.count.mockResolvedValue(5);

    await expect(startActivityAttempt(studentUser, {
      courseId: "course-1",
      groupId: "group-1",
      activityId: "activity-1",
      pluginKey: "mcq",
      pluginVersion: "0.1.0",
      assessmentMode: "formative"
    })).resolves.toMatchObject({ assessmentMode: "formative" });

    expect(mockPrisma.activityAttempt.count).not.toHaveBeenCalled();
  });

  it("still enforces assignment availability for formative attempts", async () => {
    mockPrisma.courseGroupActivity.findFirst.mockResolvedValue({
      ...groupActivity,
      availableUntil: new Date("2025-01-01T09:00:00.000Z"),
      metadata: { assessmentMode: "formative" }
    });

    await expect(startActivityAttempt(studentUser, {
      courseId: "course-1",
      groupId: "group-1",
      activityId: "activity-1",
      pluginKey: "mcq",
      pluginVersion: "0.1.0",
      assessmentMode: "formative",
      now: new Date("2025-01-01T10:00:00.000Z")
    })).rejects.toMatchObject({ status: 400, code: "ATTEMPT_DUE_DATE_PASSED" });
  });

  it("rejects grading a formative attempt", async () => {
    authMocks.canManageCourse.mockResolvedValueOnce(true);
    mockPrisma.activityAttempt.findUnique.mockResolvedValue({
      id: "attempt-1",
      courseId: "course-1",
      participant,
      assessmentMode: "formative"
    });

    await expect(recordActivityAttemptGradingResult(teacherUser, {
      attemptId: "attempt-1",
      rawScore: 1,
      rawMaxScore: 1,
      source: "manual"
    })).rejects.toMatchObject({ status: 409, code: "FORMATIVE_ATTEMPT_NOT_GRADEABLE" });
  });

  it("rejects a new attempt when the gradebook item max attempt limit is reached", async () => {
    mockPrisma.courseGroupActivity.findFirst.mockResolvedValue({
      ...groupActivity,
      gradebookItem: {
        ...groupActivity.gradebookItem,
        attemptLimitMode: "max_attempts",
        maxAttempts: 2
      }
    });
    mockPrisma.activityAttempt.count.mockResolvedValue(2);

    await expect(
      startActivityAttempt(studentUser, {
        courseId: "course-1",
        groupId: "group-1",
        activityId: "activity-1",
        pluginKey: "parsons",
        pluginVersion: "0.1.0"
      })
    ).rejects.toMatchObject({ code: "ATTEMPT_LIMIT_REACHED" });
    expect(tx.activityAttempt.create).not.toHaveBeenCalled();
  });

  it("rejects a new attempt when grades have been released", async () => {
    mockPrisma.courseGroupActivity.findFirst.mockResolvedValue({
      ...groupActivity,
      gradebookItem: {
        ...groupActivity.gradebookItem,
        gradesReleased: true
      }
    });

    await expect(
      startActivityAttempt(studentUser, {
        courseId: "course-1",
        groupId: "group-1",
        activityId: "activity-1",
        pluginKey: "mcq",
        pluginVersion: "0.1.0"
      })
    ).rejects.toMatchObject({ code: "GRADES_RELEASED" });
    expect(tx.activityAttempt.create).not.toHaveBeenCalled();
  });

  it("reports attempts unavailable when grades have been released", async () => {
    mockPrisma.courseGroupActivity.findFirst.mockResolvedValue({
      ...groupActivity,
      gradebookItem: {
        ...groupActivity.gradebookItem,
        gradesReleased: true
      }
    });

    await expect(
      getActivityAttemptAvailability(studentUser, {
        courseId: "course-1",
        groupId: "group-1",
        activityId: "activity-1"
      })
    ).resolves.toMatchObject({
      canStart: false,
      reason: "GRADES_RELEASED",
      gradesReleased: true
    });
  });

  it("snapshots a stage cutoff and measures lateness from the stage due date", async () => {
    const names = { en: "Submission", fr: "Remise", zh: "提交", ar: "التسليم" };
    registerActivityPlugin({ key: "gradebook-stage-fixture", name: "Stages", packageName: "test", db: { namespace: "gradebook_stage_test", tables: [] }, activities: [{ key: "gradebook-stage-fixture", name: "Stages", description: "Stages", studentView: { mode: "read_only" }, submissionStages: [{ id: "submission", names, assessment: true, allowsLateSubmissions: true }] }] });
    mockPrisma.activityAttempt.findUnique.mockResolvedValue({ id: "attempt-1", courseId: "course-1", participant, participantId: "participant-1", userId: "student-1", lifecycle: "started", startedAt: new Date("2030-01-01T09:00:00Z"), metadata: {},
      groupActivity: { ...groupActivity, availableUntil: new Date("2030-01-01T12:00:00Z"), activity: { id: "activity-1", activityType: { key: "gradebook-stage-fixture" } }, metadata: { submissionStages: { submission: { deadline: "2030-01-01T10:00:00Z", allowLate: true, lateLimitMinutes: 60 } } } }, gradebookItem: { lateGracePeriodMinutes: 0 } });
    expect(await submitActivityAttempt(studentUser, { attemptId: "attempt-1", now: new Date("2030-01-01T10:30:00Z") })).toMatchObject({ isLate: true, lateBySeconds: 1800,
      metadata: { submittedAvailableUntil: "2030-01-01T11:00:00.000Z", submittedStageDeadline: "2030-01-01T10:00:00.000Z", submittedStageId: "submission" } });
  });
  it("computes lateness when submitting an attempt after available until and grace", async () => {
    mockPrisma.activityAttempt.findUnique.mockResolvedValue({
      id: "attempt-1",
      courseId: "course-1",
      participant,
      participantId: "participant-1",
      userId: "student-1",
      lifecycle: "started",
      startedAt: new Date("2026-05-18T14:00:00.000Z"),
      pluginAttemptRef: null,
      metadata: { timedAttempt: true, timeLimitSnapshotMinutes: 45 },
      groupActivity: {
        availableUntil: new Date("2026-05-18T15:00:00.000Z")
      },
      gradebookItem: {
        lateGracePeriodMinutes: 10
      }
    });
    mockPrisma.activityAttempt.update.mockImplementation(async ({ data }) => ({ id: "attempt-1", ...data }));

    await expect(
      submitActivityAttempt(studentUser, {
        attemptId: "attempt-1",
        metadata: { submittedAnswers: { "question-1": ["choice-1"] } },
        now: new Date("2026-05-18T15:15:30.000Z")
      })
    ).resolves.toMatchObject({
      lifecycle: "submitted",
      durationSeconds: 4530,
      isLate: true,
      lateBySeconds: 330,
      metadata: {
        timedAttempt: true,
        timeLimitSnapshotMinutes: 45,
        submittedTimeLimitMinutes: null,
        submittedAvailableUntil: "2026-05-18T15:00:00.000Z",
        submittedAnswers: { "question-1": ["choice-1"] }
      }
    });
  });

  it("preserves submitted timing and lateness when a submission is retried after policy changes", async () => {
    const submitted = {
      id: "attempt-1", courseId: "course-1", participant, participantId: "participant-1",
      lifecycle: "submitted", submittedAt: new Date("2026-05-18T15:00:00.000Z"),
      isLate: false, metadata: { submittedTimeLimitMinutes: 30, submittedAvailableUntil: "2026-05-18T15:30:00.000Z" },
      groupActivity: { metadata: { timeLimitMinutes: 60 }, availableUntil: new Date("2026-05-18T14:00:00.000Z") },
      gradebookItem: { lateGracePeriodMinutes: 0 }
    };
    mockPrisma.activityAttempt.findUnique.mockResolvedValue(submitted);
    const result = await submitActivityAttempt(studentUser, { attemptId: "attempt-1" });
    expect(result).toMatchObject({ lifecycle: "submitted", submittedAt: submitted.submittedAt, isLate: false, metadata: submitted.metadata });
    expect(result).not.toHaveProperty("gradebookItem");
    expect(mockPrisma.activityAttempt.update).not.toHaveBeenCalled();
  });

  it("rejects submitting an already-started attempt when grades have been released", async () => {
    mockPrisma.activityAttempt.findUnique.mockResolvedValue({
      id: "attempt-1",
      courseId: "course-1",
      participant,
      participantId: "participant-1",
      userId: "student-1",
      lifecycle: "started",
      startedAt: new Date("2026-05-18T14:00:00.000Z"),
      pluginAttemptRef: null,
      groupActivity: {
        availableUntil: null
      },
      gradebookItem: {
        ...groupActivity.gradebookItem,
        gradesReleased: true
      }
    });

    await expect(
      submitActivityAttempt(studentUser, {
        attemptId: "attempt-1"
      })
    ).rejects.toMatchObject({ code: "GRADES_RELEASED" });
    expect(mockPrisma.activityAttempt.update).not.toHaveBeenCalled();
  });

  it("records a grading result, grades the attempt, and writes an audit event", async () => {
    authMocks.canManageCourse.mockResolvedValueOnce(true);
    mockPrisma.activityAttempt.findUnique.mockResolvedValue({
      id: "attempt-1",
      courseId: "course-1",
      gradebookItemId: "gradebook-item-1",
      participantId: "participant-1",
      userId: "student-1",
      attemptNumber: 1,
      isLate: false,
      lateBySeconds: null,
      submittedAt: new Date("2026-05-18T15:00:00.000Z"),
      participant,
      gradebookItem: {
        ...groupActivity.gradebookItem,
        id: "gradebook-item-1"
      }
    });

    const now = new Date("2026-05-18T15:01:00.000Z");
    await expect(
      recordActivityAttemptGradingResult(teacherUser, {
        attemptId: "attempt-1",
        rawScore: 8,
        rawMaxScore: 10,
        normalizedScore: 80,
        normalizedMaxScore: 100,
        source: "auto",
        rawResult: { passed: 8 },
        normalizedResult: { percent: 80 },
        now
      })
    ).resolves.toMatchObject({
      attempt: { lifecycle: "graded", gradedAt: now },
      grade: { rawScore: 8, normalizedScore: 80 }
    });

    expect(authMocks.canManageCourse).toHaveBeenCalledWith(teacherUser, "course-1");
    expect(tx.grade.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { gradebookItemId_participantId: { gradebookItemId: "gradebook-item-1", participantId: "participant-1" } },
        create: expect.objectContaining({
          selectedAttemptId: "attempt-1",
          rawScore: 8,
          normalizedScore: 80,
          normalizedMaxScore: 100,
          source: "auto"
        })
      })
    );
    expect(tx.gradeEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        gradeId: "grade-1",
        eventType: "auto_graded",
        actorUserId: "teacher-1",
        attemptId: "attempt-1",
        createdAt: now
      })
    });
  });

  it("carries teacher-authored submission feedback into a later grade", async () => {
    authMocks.canManageCourse.mockResolvedValueOnce(true);
    mockPrisma.activityAttempt.findUnique.mockResolvedValue({
      id: "attempt-1",
      courseId: "course-1",
      gradebookItemId: "gradebook-item-1",
      participantId: "participant-1",
      userId: "student-1",
      attemptNumber: 1,
      isLate: false,
      lateBySeconds: null,
      submittedAt: new Date("2026-05-18T15:00:00.000Z"),
      metadata: {
        teacherFeedback: {
          kind: "assessment_feedback",
          summary: "Review the output format.",
          feedbackRef: "teacher-feedback:attempt-1",
          feedbackVersion: 1,
          challengeAllowed: true
        }
      },
      participant,
      gradebookItem: {
        ...groupActivity.gradebookItem,
        id: "gradebook-item-1"
      }
    });

    await recordActivityAttemptGradingResult(teacherUser, {
      attemptId: "attempt-1",
      rawScore: 7,
      rawMaxScore: 10,
      source: "manual",
      normalizedResult: { percent: 70 }
    });

    expect(tx.grade.upsert).toHaveBeenCalledWith(expect.objectContaining({
      create: expect.objectContaining({
        normalizedResult: expect.objectContaining({
          percent: 70,
          studentFeedback: expect.objectContaining({
            feedbackRef: "teacher-feedback:attempt-1",
            summary: "Review the output format."
          })
        })
      })
    }));
  });

  it("normalizes raw scores, computes pass/fail, and applies late penalties", async () => {
    authMocks.canManageCourse.mockResolvedValueOnce(true);
    mockPrisma.activityAttempt.findUnique.mockResolvedValue({
      id: "attempt-1",
      courseId: "course-1",
      gradebookItemId: "gradebook-item-1",
      participantId: "participant-1",
      userId: "student-1",
      attemptNumber: 1,
      isLate: true,
      lateBySeconds: 7200,
      submittedAt: new Date("2026-05-18T15:00:00.000Z"),
      participant,
      gradebookItem: {
        ...groupActivity.gradebookItem,
        gradingMode: "pass_fail",
        passThresholdPoints: 60,
        passThresholdOutOf: 100,
        latePenaltyPercent: 10,
        latePenaltyIntervalMinutes: 60,
        latePenaltyMaxPercent: 15
      }
    });

    await expect(
      recordActivityAttemptGradingResult(teacherUser, {
        attemptId: "attempt-1",
        rawScore: 8,
        rawMaxScore: 10,
        source: "auto"
      })
    ).resolves.toMatchObject({
      grade: {
        rawScore: 8,
        rawMaxScore: 10,
        normalizedScore: 68,
        normalizedMaxScore: 100,
        isPass: true,
        latePenaltyApplied: true,
        latePenaltyPercent: 15
      }
    });
  });

  it("selects the best graded attempt from grade events", async () => {
    authMocks.canManageCourse.mockResolvedValueOnce(true);
    tx.gradeEvent.findMany.mockResolvedValue([
      {
        attemptId: "attempt-1",
        nextValue: {
          attemptId: "attempt-1",
          attemptNumber: 1,
          rawScore: 5,
          rawMaxScore: 10,
          normalizedScore: 50,
          normalizedMaxScore: 100,
          isPass: null
        }
      }
    ]);
    mockPrisma.activityAttempt.findUnique.mockResolvedValue({
      id: "attempt-2",
      courseId: "course-1",
      gradebookItemId: "gradebook-item-1",
      participantId: "participant-1",
      userId: "student-1",
      attemptNumber: 2,
      isLate: false,
      lateBySeconds: null,
      submittedAt: new Date("2026-05-18T15:00:00.000Z"),
      participant,
      gradebookItem: {
        ...groupActivity.gradebookItem,
        gradeStrategy: "best"
      }
    });

    await recordActivityAttemptGradingResult(teacherUser, {
      attemptId: "attempt-2",
      rawScore: 4,
      rawMaxScore: 10,
      source: "auto"
    });

    expect(tx.grade.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({
          selectedAttemptId: "attempt-1",
          normalizedScore: 50
        })
      })
    );
  });

  it("keeps the first graded attempt when the grade strategy is first", async () => {
    authMocks.canManageCourse.mockResolvedValueOnce(true);
    tx.gradeEvent.findMany.mockResolvedValue([
      {
        attemptId: "attempt-1",
        nextValue: {
          attemptId: "attempt-1",
          attemptNumber: 1,
          rawScore: 7,
          rawMaxScore: 10,
          normalizedScore: 70,
          normalizedMaxScore: 100,
          isPass: null
        }
      }
    ]);
    mockPrisma.activityAttempt.findUnique.mockResolvedValue({
      id: "attempt-2",
      courseId: "course-1",
      gradebookItemId: "gradebook-item-1",
      participantId: "participant-1",
      userId: "student-1",
      attemptNumber: 2,
      isLate: false,
      lateBySeconds: null,
      submittedAt: new Date("2026-05-18T15:00:00.000Z"),
      participant,
      gradebookItem: {
        ...groupActivity.gradebookItem,
        gradeStrategy: "first"
      }
    });

    await recordActivityAttemptGradingResult(teacherUser, {
      attemptId: "attempt-2",
      rawScore: 9,
      rawMaxScore: 10,
      source: "auto"
    });

    expect(tx.grade.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({
          selectedAttemptId: "attempt-1",
          normalizedScore: 70
        })
      })
    );
  });

  it("selects a weighted average grade and can drop the lowest attempt", async () => {
    authMocks.canManageCourse.mockResolvedValueOnce(true);
    tx.gradeEvent.findMany.mockResolvedValue([
      {
        attemptId: "attempt-1",
        nextValue: {
          attemptId: "attempt-1",
          attemptNumber: 1,
          rawScore: 4,
          rawMaxScore: 10,
          normalizedScore: 40,
          normalizedMaxScore: 100,
          isPass: null
        }
      },
      {
        attemptId: "attempt-2",
        nextValue: {
          attemptId: "attempt-2",
          attemptNumber: 2,
          rawScore: 7,
          rawMaxScore: 10,
          normalizedScore: 70,
          normalizedMaxScore: 100,
          isPass: null
        }
      }
    ]);
    mockPrisma.activityAttempt.findUnique.mockResolvedValue({
      id: "attempt-3",
      courseId: "course-1",
      gradebookItemId: "gradebook-item-1",
      participantId: "participant-1",
      userId: "student-1",
      attemptNumber: 3,
      isLate: false,
      lateBySeconds: null,
      submittedAt: new Date("2026-05-18T15:00:00.000Z"),
      participant,
      gradebookItem: {
        ...groupActivity.gradebookItem,
        gradeStrategy: "weighted_average",
        dropLowestAttempt: true
      }
    });

    await recordActivityAttemptGradingResult(teacherUser, {
      attemptId: "attempt-3",
      rawScore: 10,
      rawMaxScore: 10,
      source: "auto"
    });

    expect(tx.grade.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({
          selectedAttemptId: "attempt-3",
          rawScore: 85,
          rawMaxScore: 100,
          normalizedScore: 85,
          normalizedMaxScore: 100
        })
      })
    );
  });

  it("lists course gradebook rows for student participants and filters missing work", async () => {
    authMocks.canManageCourse.mockResolvedValue(true);
    mockPrisma.gradebookItem.findMany.mockResolvedValue([
      {
        id: "gradebook-item-1",
        titleSnapshot: "Loops",
        pointsPossible: 100,
        group: {
          id: "group-1",
          title: "Section A",
          participants: [
            {
              id: "participant-1",
              firstName: "Student",
              lastName: "One",
              email: "student@example.test",
              externalId: "S001",
              user: null
            }
          ]
        },
        activity: {
          id: "activity-1",
          title: "Loops",
          activityType: { key: "parsons-problem", name: "Parsons problem" }
        },
        groupActivity: {
          id: "assignment-1",
          availableFrom: null,
          availableUntil: null
        },
        grades: [],
        attempts: []
      },
      {
        id: "gradebook-item-2",
        titleSnapshot: "Branches",
        pointsPossible: 100,
        group: {
          id: "group-1",
          title: "Section A",
          participants: [
            {
              id: "participant-1",
              firstName: "Student",
              lastName: "One",
              email: "student@example.test",
              externalId: "S001",
              user: null
            }
          ]
        },
        activity: {
          id: "activity-2",
          title: "Branches",
          activityType: { key: "parsons-problem", name: "Parsons problem" }
        },
        groupActivity: {
          id: "assignment-2",
          availableFrom: null,
          availableUntil: null,
          metadata: { assessmentMode: "summative" }
        },
        grades: [
          {
            participantId: "participant-1",
            normalizedScore: 92,
            normalizedMaxScore: 100,
            isPass: null,
            latePenaltyApplied: false,
            latePenaltyPercent: null,
            source: "override",
            selectedAttempt: { attemptNumber: 2, isLate: false }
          }
        ],
        attempts: [
          {
            id: "attempt-1",
            participantId: "participant-1",
            attemptNumber: 1,
            assessmentMode: "formative",
            lifecycle: "submitted",
            startedAt: testNow,
            submittedAt: testNow,
            gradedAt: null,
            isLate: false,
            lateBySeconds: null,
            durationSeconds: 60
          },
          {
            id: "attempt-2",
            participantId: "participant-1",
            attemptNumber: 2,
            assessmentMode: "summative",
            lifecycle: "graded",
            startedAt: testNow,
            submittedAt: testNow,
            gradedAt: testNow,
            isLate: false,
            lateBySeconds: null,
            durationSeconds: 60
          }
        ]
      }
    ]);

    await expect(getCourseGradebook(teacherUser, "course-1", { status: "missing" })).resolves.toMatchObject({
      rows: [
        {
          gradebookItemId: "gradebook-item-1",
          groupTitle: "Section A",
          activityTitle: "Loops",
          participantName: "Student One",
          status: "missing",
          score: null,
          maxScore: 100
        }
      ]
    });
    await expect(getCourseGradebook(teacherUser, "course-1", { status: "graded" })).resolves.toMatchObject({
      rows: [{
        gradebookItemId: "gradebook-item-2",
        score: 92,
        gradeSource: "override",
        attemptCount: 1,
        submittedAttemptCount: 1,
        attempts: [
          expect.objectContaining({ id: "attempt-1", assessmentMode: "formative" }),
          expect.objectContaining({ id: "attempt-2", assessmentMode: "summative" })
        ]
      }]
    });
  });

  it.each([
    { account: { firstName: "Current", lastName: "Learner", name: "Current Learner" }, firstName: "Current", lastName: "Learner" },
    { account: { firstName: null, lastName: null, name: "Legacy Family Name" }, firstName: "Legacy", lastName: "Family Name" },
    { account: { firstName: "Onlyname", lastName: null, name: null }, firstName: "Onlyname", lastName: "" },
    { account: null, firstName: "Imported", lastName: "Placeholder" },
    { account: { firstName: "", lastName: null, name: "  " }, firstName: "Imported", lastName: "Placeholder" }
  ])("resolves current gradebook and export names with enrollment fallback: $firstName $lastName", async ({ account, firstName, lastName }) => {
    const enrollment = { id: "participant-1", firstName: "Imported", lastName: "Placeholder", email: "student@example.test", externalId: "S001", user: account };
    mockPrisma.gradebookItem.findMany.mockResolvedValue([{
      id: "gradebook-item-1", activityId: "activity-1", groupId: "group-1", pointsPossible: 100, titleSnapshot: "Homework",
      group: { id: "group-1", title: "Section A", participants: [enrollment] },
      activity: { id: "activity-1", title: "Homework", activityType: { key: "coding-homework-grader", name: "Programming Homework" } },
      groupActivity: { id: "assignment-1", metadata: { assessmentMode: "summative" } }, grades: [], attempts: [], events: []
    }]);
    const name = `${firstName} ${lastName}`.trim();
    await expect(getCourseGradebook(teacherUser, "course-1")).resolves.toMatchObject({ rows: [{
      participantId: enrollment.id, participantName: name, participantFirstName: firstName, participantLastName: lastName,
      participantEmail: enrollment.email, externalId: "S001", status: "missing"
    }] });
    expect(await getCourseGradebookCsv(teacherUser, "course-1")).toContain(name);
    // Display changes neither enrollment evidence nor academic state.
    expect(enrollment).toMatchObject({ firstName: "Imported", lastName: "Placeholder" });
    expect(mockPrisma.$transaction).not.toHaveBeenCalled();
    expect(mockPrisma.gradebookItem.findMany).toHaveBeenCalledWith(expect.objectContaining({
      include: expect.objectContaining({ group: { select: expect.objectContaining({ participants: expect.objectContaining({
        include: { user: { select: { id: true, email: true, name: true, firstName: true, lastName: true } } }
      }) }) } })
    }));
  });

  it("orders gradebook activities by their depth-first course content placement", async () => {
    authMocks.canManageCourse.mockResolvedValue(true);
    const makeItem = (input: { id: string; activityId: string; assignmentId: string; title: string }) => ({
      id: input.id,
      activityId: input.activityId,
      groupId: "group-1",
      titleSnapshot: input.title,
      pointsPossible: 100,
      gradesReleased: false,
      group: { id: "group-1", title: "Section A", participants: [] },
      activity: {
        id: input.activityId,
        title: input.title,
        activityType: { key: "mcq", name: "Multiple choice" }
      },
      groupActivity: {
        id: input.assignmentId,
        availableFrom: null,
        availableUntil: null,
        metadata: { assessmentMode: "summative" }
      },
      grades: [],
      attempts: [],
      events: []
    });
    mockPrisma.gradebookItem.findMany.mockResolvedValue([
      makeItem({ id: "item-unplaced", activityId: "activity-alpha", assignmentId: "assignment-alpha", title: "Alpha unplaced" }),
      makeItem({ id: "item-last", activityId: "activity-beta", assignmentId: "assignment-beta", title: "Beta last" }),
      makeItem({ id: "item-first", activityId: "activity-zebra", assignmentId: "assignment-zebra", title: "Zebra first" })
    ]);
    const createdAt = new Date("2026-10-07T12:00:00.000Z");
    mockPrisma.courseContentItem.findMany.mockResolvedValue([
      {
        id: "folder-1",
        parentId: null,
        groupId: null,
        kind: "folder",
        titleSnapshot: "Unit one",
        position: 0,
        activityId: null,
        courseGroupActivityId: null,
        createdAt
      },
      {
        id: "material-1",
        parentId: "folder-1",
        groupId: null,
        kind: "content",
        titleSnapshot: "Read first",
        position: 0,
        activityId: null,
        courseGroupActivityId: null,
        createdAt
      },
      {
        id: "placement-first",
        parentId: "folder-1",
        groupId: null,
        kind: "activity",
        titleSnapshot: "Zebra first",
        position: 1,
        activityId: "activity-zebra",
        courseGroupActivityId: null,
        createdAt
      },
      {
        id: "duplicate-group-placement",
        parentId: null,
        groupId: "group-1",
        kind: "activity",
        titleSnapshot: "Zebra first",
        position: 99,
        activityId: "activity-zebra",
        courseGroupActivityId: "assignment-zebra",
        createdAt
      },
      {
        id: "placement-last",
        parentId: null,
        groupId: null,
        kind: "activity",
        titleSnapshot: "Beta last",
        position: 1,
        activityId: "activity-beta",
        courseGroupActivityId: null,
        createdAt
      }
    ]);

    const gradebook = await getCourseGradebook(teacherUser, "course-1");

    expect(gradebook.activities.map((activity) => activity.id)).toEqual([
      "activity-zebra",
      "activity-beta",
      "activity-alpha"
    ]);
    expect(gradebook.items.map((item) => item.activityId)).toEqual([
      "activity-zebra",
      "activity-beta",
      "activity-alpha"
    ]);
  });

  it("treats stale attempt-derived grades as missing when every submission was deleted", async () => {
    authMocks.canManageCourse.mockResolvedValueOnce(true);
    mockPrisma.gradebookItem.findMany.mockResolvedValue([
      {
        id: "gradebook-item-1",
        titleSnapshot: "Loops",
        pointsPossible: 100,
        group: {
          id: "group-1",
          title: "Section A",
          participants: [
            {
              id: "participant-1",
              firstName: "Student",
              lastName: "One",
              email: "student@example.test",
              externalId: "S001",
              user: null
            }
          ]
        },
        activity: {
          id: "activity-1",
          title: "Loops",
          activityType: { key: "parsons-problem", name: "Parsons problem" }
        },
        groupActivity: {
          id: "assignment-1",
          availableFrom: null,
          availableUntil: null
        },
        grades: [
          {
            participantId: "participant-1",
            normalizedScore: 100,
            normalizedMaxScore: 100,
            isPass: null,
            latePenaltyApplied: false,
            latePenaltyPercent: null,
            source: "auto",
            normalizedResult: {},
            selectedAttempt: null
          }
        ],
        attempts: [
          {
            id: "attempt-1",
            participantId: "participant-1",
            attemptNumber: 1,
            lifecycle: "deleted",
            startedAt: testNow,
            submittedAt: testNow,
            gradedAt: testNow,
            isLate: false,
            lateBySeconds: null,
            durationSeconds: 60,
            pluginAttemptRef: "plugin-attempt-1"
          },
          {
            id: "attempt-2",
            participantId: "participant-1",
            attemptNumber: 2,
            lifecycle: "started",
            startedAt: testNow,
            submittedAt: null,
            gradedAt: null,
            isLate: false,
            lateBySeconds: null,
            durationSeconds: null,
            pluginAttemptRef: "plugin-attempt-2"
          }
        ],
        events: []
      }
    ]);

    await expect(getCourseGradebook(teacherUser, "course-1")).resolves.toMatchObject({
      rows: [
        {
          gradebookItemId: "gradebook-item-1",
          status: "missing",
          score: null,
          submittedAttemptCount: 0,
          attempts: [
            {
              id: "attempt-2",
              lifecycle: "started"
            }
          ]
        }
      ]
    });
  });

  it("filters summative assignments by title/description and targeted concept while retaining filter choices", async () => {
    const item = (id: string, title: string, description: string, assessmentMode: string, conceptId?: string) => ({
      id: `item-${id}`, activityId: id, groupId: "group-1", titleSnapshot: title, pointsPossible: 100, gradesReleased: false,
      group: { id: "group-1", title: "Section A", participants: [{ id: "participant-1", firstName: "A", lastName: "Student", email: "student@example.test", user: null }] },
      activity: { id, title, description, activityType: { key: "mcq", name: "Multiple choice" },
        knowledgeConcepts: conceptId ? [{ conceptId, concept: { id: conceptId, title: conceptId } }] : [] },
      groupActivity: { id: `assignment-${id}`, metadata: { assessmentMode }, availableFrom: null, availableUntil: null },
      grades: [], attempts: [], events: []
    });
    mockPrisma.gradebookItem.findMany.mockResolvedValue([
      item("sum-loops", "Loops quiz", "Count repetitions", "summative", "loops"),
      item("sum-branches", "Decision quiz", "LOOPS with conditions", "summative", "branches"),
      item("practice", "Loops practice", "LOOPS", "formative", "practice-only"),
      item("practice-ai", "Guided loops", "LOOPS", "formative_ai", "practice-only")
    ]);
    const filters = { assessmentMode: "summative" as const, query: "  LoOpS  " };
    const result = await getCourseGradebook(teacherUser, "course-1", filters);
    expect(result.items.map(item => item.activityId).sort()).toEqual(["sum-branches", "sum-loops"]);
    expect(result.rows.map(row => row.activityId).sort()).toEqual(["sum-branches", "sum-loops"]);
    expect(result.activities.map(activity => activity.id).sort()).toEqual(["sum-branches", "sum-loops"]);
    expect(result.concepts.map(concept => concept.id).sort()).toEqual(["branches", "loops"]);
    const intersection = await getCourseGradebook(teacherUser, "course-1", { ...filters, conceptId: "branches" });
    expect(intersection.items.map(item => item.activityId)).toEqual(["sum-branches"]);
    expect(intersection.concepts).toEqual(result.concepts);
    const csv = await getCourseGradebookCsv(teacherUser, "course-1", { ...filters, conceptId: "branches" });
    expect(csv).toContain("Decision quiz");
    expect(csv).not.toContain("Loops quiz");
    expect(csv).not.toContain("Loops practice");
    const empty = await getCourseGradebook(teacherUser, "course-1", { ...filters, conceptId: "foreign-concept" });
    expect(empty.items).toEqual([]);
    expect(empty.rows).toEqual([]);
    expect(empty.concepts).toEqual(result.concepts);
    // The detailed activity report continues to inspect ordinary formative work.
    expect((await getCourseGradebook(teacherUser, "course-1")).items).toHaveLength(4);
  });

  it("keeps all authorized section choices when a group/activity/status filter has no results", async () => {
    authMocks.assertCanViewCourseGradebook.mockResolvedValueOnce({ gradingGroupIds: ["group-1", "group-2", "group-3"] });
    const groups = [{ id: "group-1", title: "Section A" }, { id: "group-2", title: "Section B" }, { id: "group-3", title: "Section C" }];
    mockPrisma.courseGroup.findMany.mockResolvedValue(groups.map((group, index) => ({ ...group, activities: index < 2 ? [{ id: `assignment-${index}` }] : [] })));
    const result = await getCourseGradebook(teacherUser, "course-1", { groupId: "group-1", activityId: "activity-1", status: "graded" });
    expect(result.groups).toEqual(groups); expect(result.rows).toEqual([]);
    expect(result.activityGroups).toEqual(groups.slice(0, 2));
    expect(mockPrisma.courseGroup.findMany).toHaveBeenCalledWith({
      where: { courseId: "course-1", id: { in: ["group-1", "group-2", "group-3"] } },
      select: { id: true, title: true, activities: { where: { activityId: "activity-1" }, select: { id: true }, take: 1 } },
      orderBy: [{ title: "asc" }, { id: "asc" }]
    });
    expect(mockPrisma.gradebookItem.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { courseId: "course-1", groupId: "group-1", activityId: "activity-1" } }));
  });

  it("does not offer or query another section when a grader selects it without permission", async () => {
    authMocks.assertCanViewCourseGradebook.mockResolvedValueOnce({ gradingGroupIds: ["group-1"] });
    await expect(getCourseGradebook(teacherUser, "course-1", { groupId: "foreign" })).rejects.toMatchObject({ status: 403 });
    expect(mockPrisma.courseGroup.findMany).not.toHaveBeenCalled();
    expect(mockPrisma.gradebookItem.findMany).not.toHaveBeenCalled();
  });

  it("lists the latest current-mode in-progress attempt within the grader's group scope", async () => {
    authMocks.assertCanViewCourseGradebook.mockResolvedValueOnce({ gradingGroupIds: ["group-1"] });
    mockPrisma.activityAttempt.findMany.mockResolvedValue([
      {
        id: "attempt-new",
        participantId: "participant-1",
        groupId: "group-1",
        attemptNumber: 3,
        assessmentMode: "summative",
        startedAt: new Date("2026-10-09T18:30:00.000Z"),
        groupActivity: { metadata: { assessmentMode: "summative" } }
      },
      {
        id: "attempt-old",
        participantId: "participant-1",
        groupId: "group-1",
        attemptNumber: 2,
        assessmentMode: "summative",
        startedAt: new Date("2026-10-09T18:00:00.000Z"),
        groupActivity: { metadata: { assessmentMode: "summative" } }
      },
      {
        id: "attempt-formative",
        participantId: "participant-2",
        groupId: "group-1",
        attemptNumber: 1,
        assessmentMode: "formative",
        startedAt: new Date("2026-10-09T18:15:00.000Z"),
        groupActivity: { metadata: { assessmentMode: "summative" } }
      }
    ]);

    await expect(listCourseActivityInProgressAttempts(
      teacherUser,
      "course-1",
      "activity-1"
    )).resolves.toEqual([{
      participantId: "participant-1",
      groupId: "group-1",
      attemptNumber: 3,
      startedAt: "2026-10-09T18:30:00.000Z"
    }]);

    expect(mockPrisma.activityAttempt.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        courseId: "course-1",
        activityId: "activity-1",
        lifecycle: "started",
        groupId: { in: ["group-1"] }
      })
    }));
    expect(recoverExpiredTestAttempts).toHaveBeenCalledWith({ courseId: "course-1", activityId: "activity-1", groupId: { in: ["group-1"] } }, teacherUser.id);
  });

  it("never recovers attempts when gradebook authorization fails", async () => {
    authMocks.assertCanViewCourseGradebook.mockRejectedValueOnce(new Error("Forbidden"));
    await expect(listCourseActivityInProgressAttempts(teacherUser, "course-1", "activity-1")).rejects.toThrow("Forbidden");
    authMocks.assertCanViewCourseGradebook.mockRejectedValueOnce(new Error("Forbidden"));
    await expect(getCourseGradebook(teacherUser, "course-1")).rejects.toThrow("Forbidden");
    expect(recoverExpiredTestAttempts).not.toHaveBeenCalled();
  });

  it("backfills missing gradebook items from existing group activity assignments before listing", async () => {
    authMocks.canManageCourse.mockResolvedValueOnce(true);
    mockPrisma.courseGroupActivity.findMany.mockResolvedValue([
      {
        id: "assignment-1",
        groupId: "group-1",
        activityId: "activity-1",
        group: { courseId: "course-1" },
        activity: { id: "activity-1", title: "Existing activity" }
      }
    ]);

    await getCourseGradebook(teacherUser, "course-1");

    expect(mockPrisma.courseGroupActivity.findMany).toHaveBeenCalledWith({
      where: {
        group: { courseId: "course-1" },
        gradebookItem: null
      },
      include: {
        group: { select: { courseId: true } },
        activity: { select: { id: true, title: true } }
      }
    });
    expect(mockPrisma.gradebookItem.createMany).toHaveBeenCalledWith({
      data: [
        {
          courseId: "course-1",
          groupId: "group-1",
          groupActivityId: "assignment-1",
          activityId: "activity-1",
          titleSnapshot: "Existing activity"
        }
      ],
      skipDuplicates: true
    });
  });

  it("backfills gradebook items with duplicate skipping to tolerate concurrent listing requests", async () => {
    authMocks.canManageCourse.mockResolvedValueOnce(true);
    mockPrisma.courseGroupActivity.findMany.mockResolvedValue([
      {
        id: "assignment-1",
        groupId: "group-1",
        activityId: "activity-1",
        group: { courseId: "course-1" },
        activity: { id: "activity-1", title: "Existing activity" }
      },
      {
        id: "assignment-2",
        groupId: "group-1",
        activityId: "activity-2",
        group: { courseId: "course-1" },
        activity: { id: "activity-2", title: "Second activity" }
      }
    ]);

    await getCourseGradebook(teacherUser, "course-1");

    expect(mockPrisma.gradebookItem.createMany).toHaveBeenCalledWith({
      data: [
        {
          courseId: "course-1",
          groupId: "group-1",
          groupActivityId: "assignment-1",
          activityId: "activity-1",
          titleSnapshot: "Existing activity"
        },
        {
          courseId: "course-1",
          groupId: "group-1",
          groupActivityId: "assignment-2",
          activityId: "activity-2",
          titleSnapshot: "Second activity"
        }
      ],
      skipDuplicates: true
    });
    expect(mockPrisma.gradebookItem.upsert).not.toHaveBeenCalledWith({
      where: { groupActivityId: "assignment-1" },
      update: {},
      create: {
        courseId: "course-1",
        groupId: "group-1",
        groupActivityId: "assignment-1",
        activityId: "activity-1",
        titleSnapshot: "Existing activity"
      }
    });
  });

  it("rejects deletion of an ongoing attempt without changing it", async () => {
    mockPrisma.activityAttempt.findFirst.mockResolvedValueOnce({ id: "attempt-open", groupId: "group-1", lifecycle: "started" });
    await expect(deleteActivitySubmission(teacherUser, "course-1", { attemptId: "attempt-open", reason: "Wrong file" }))
      .rejects.toMatchObject({ code: "SUBMISSION_NOT_SUBMITTED" });
    expect(tx.activityAttempt.update).not.toHaveBeenCalled();
    expect(tx.gradeEvent.create).not.toHaveBeenCalled();
  });

  it("requires a nonblank deletion reason", async () => {
    await expect(deleteActivitySubmission(teacherUser, "course-1", { attemptId: "attempt-1", reason: "   " }))
      .rejects.toMatchObject({ code: "SUBMISSION_DELETE_REASON_REQUIRED" });
    expect(mockPrisma.activityAttempt.findFirst).not.toHaveBeenCalled();
  });

  it("keeps the student's deleted-submission history and reason without exposing the raw grade", async () => {
    mockPrisma.courseGroup.findFirst.mockResolvedValueOnce({ id: "group-1", status: "published", availableFrom: null, availableUntil: null });
    mockPrisma.courseGroupParticipant.findFirst.mockResolvedValueOnce({ id: "participant-1" }).mockResolvedValueOnce({ id: "participant-1" });
    const submittedState = { blocks: [{ id: "line-1", displayText: "student answer", currentIndent: 0 }] };
    mockPrisma.gradebookItem.findFirst.mockResolvedValueOnce({
      attempts: [{ lifecycle: "deleted" }],
      events: [{
        id: "deletion-event", participantId: "participant-1", attemptId: "attempt-1", eventType: "submission_deleted",
        reason: "Incorrect upload", createdAt: testNow, actor: { id: "teacher-1", name: "Teacher", email: "teacher@example.test" },
        previousValue: { grade: { normalizedScore: 75, normalizedResult: { hiddenEvidence: true } } },
        nextValue: { attempt: { attemptNumber: 1, lifecycle: "deleted", submittedAt: testNow.toISOString(), metadata: { submittedState } } }
      }]
    });
    const audit = await getStudentActivitySubmissionAudit(studentUser, "course-1", "group-1", "activity-1");
    expect(audit.submittedAttemptCount).toBe(0);
    expect(audit.deletedSubmissions).toEqual([expect.objectContaining({
      attemptId: "attempt-1", reason: "Incorrect upload", lifecycle: "deleted", gradeSnapshot: null, metadata: { submittedState: {} }
    })]);
  });

  it("soft-deletes a submission with an audit event and removes the selected grade", async () => {
    authMocks.canManageCourse.mockResolvedValueOnce(true);
    const submittedAttempt = {
      id: "attempt-1",
      courseId: "course-1",
      groupId: "group-1",
      groupActivityId: "assignment-1",
      activityId: "activity-1",
      gradebookItemId: "gradebook-item-1",
      participantId: "participant-1",
      userId: "student-1",
      attemptNumber: 1,
      lifecycle: "graded",
      startedAt: testNow,
      submittedAt: testNow,
      gradedAt: testNow,
      durationSeconds: 60,
      isLate: false,
      lateBySeconds: null,
      pluginKey: "parsons",
      pluginVersion: "0.1.0",
      pluginAttemptRef: "plugin-attempt-1",
      metadata: { answer: "submitted state" },
      participant,
      gradebookItem: groupActivity.gradebookItem
    };
    mockPrisma.activityAttempt.findFirst.mockResolvedValueOnce(submittedAttempt);
    tx.grade.findUnique.mockResolvedValueOnce({
      id: "grade-1",
      selectedAttemptId: "attempt-1",
      rawScore: 80,
      rawMaxScore: 100,
      normalizedScore: 80,
      normalizedMaxScore: 100,
      isPass: true,
      latePenaltyApplied: false,
      latePenaltyPercent: null,
      source: "auto",
      metadata: {}
    });
    tx.gradeEvent.findMany.mockResolvedValueOnce([
      {
        attemptId: "attempt-1",
        nextValue: {
          attemptId: "attempt-1",
          attemptNumber: 1,
          rawScore: 80,
          rawMaxScore: 100,
          normalizedScore: 80,
          normalizedMaxScore: 100
        }
      }
    ]);
    tx.activityAttempt.update.mockResolvedValueOnce({ ...submittedAttempt, lifecycle: "deleted" });

    await deleteActivitySubmission(teacherUser, "course-1", {
      attemptId: "attempt-1",
      reason: "Submitted wrong file",
      now: testNow
    });

    expect(tx.activityAttempt.update).toHaveBeenCalledWith({
      where: { id: "attempt-1" },
      data: {
        lifecycle: "deleted",
        metadata: {
          answer: "submitted state",
          deletion: {
            deletedAt: testNow.toISOString(),
            deletedByUserId: "teacher-1",
            reason: "Submitted wrong file"
          }
        }
      }
    });
    expect(tx.grade.delete).toHaveBeenCalledWith({ where: { id: "grade-1" } });
    expect(tx.gradeEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          eventType: "submission_deleted",
          reason: "Submitted wrong file",
          previousValue: expect.objectContaining({
            attempt: expect.objectContaining({
              id: "attempt-1",
              pluginAttemptRef: "plugin-attempt-1",
              metadata: { answer: "submitted state" }
            })
          })
        })
      })
    );
  });

  it("replaces a stale attempt-derived grade with the next remaining submission when selected attempt is missing", async () => {
    authMocks.canManageCourse.mockResolvedValueOnce(true);
    const submittedAttempt = {
      id: "attempt-1",
      courseId: "course-1",
      groupId: "group-1",
      groupActivityId: "assignment-1",
      activityId: "activity-1",
      gradebookItemId: "gradebook-item-1",
      participantId: "participant-1",
      userId: "student-1",
      attemptNumber: 1,
      lifecycle: "graded",
      startedAt: testNow,
      submittedAt: testNow,
      gradedAt: testNow,
      durationSeconds: 60,
      isLate: false,
      lateBySeconds: null,
      pluginKey: "parsons",
      pluginVersion: "0.1.0",
      pluginAttemptRef: "plugin-attempt-1",
      metadata: {},
      participant,
      gradebookItem: groupActivity.gradebookItem
    };
    mockPrisma.activityAttempt.findFirst.mockResolvedValueOnce(submittedAttempt);
    tx.grade.findUnique.mockResolvedValueOnce({
      id: "grade-1",
      selectedAttemptId: null,
      rawScore: 100,
      rawMaxScore: 100,
      normalizedScore: 100,
      normalizedMaxScore: 100,
      isPass: true,
      latePenaltyApplied: false,
      latePenaltyPercent: null,
      source: "auto",
      metadata: {}
    });
    tx.gradeEvent.findMany.mockResolvedValueOnce([
      {
        attemptId: "attempt-1",
        nextValue: {
          attemptId: "attempt-1",
          attemptNumber: 1,
          rawScore: 100,
          rawMaxScore: 100,
          normalizedScore: 100,
          normalizedMaxScore: 100
        }
      },
      {
        attemptId: "attempt-2",
        nextValue: {
          attemptId: "attempt-2",
          attemptNumber: 2,
          rawScore: 90,
          rawMaxScore: 100,
          normalizedScore: 90,
          normalizedMaxScore: 100
        }
      }
    ]);
    tx.activityAttempt.update.mockResolvedValueOnce({ ...submittedAttempt, lifecycle: "deleted" });

    await deleteActivitySubmission(teacherUser, "course-1", {
      attemptId: "attempt-1",
      reason: "Submitted wrong file",
      now: testNow
    });

    expect(tx.grade.update).toHaveBeenCalledWith({
      where: { id: "grade-1" },
      data: expect.objectContaining({
        selectedAttemptId: "attempt-2",
        normalizedScore: 90,
        normalizedMaxScore: 100,
        source: "manual",
        metadata: { selectedAfterSubmissionDeletion: true }
      })
    });
    expect(tx.grade.delete).not.toHaveBeenCalled();
  });

  it("releases a gradebook item and writes a visibility audit event", async () => {
    authMocks.canManageCourse.mockResolvedValueOnce(true);
    mockPrisma.gradebookItem.findFirst.mockResolvedValue({
      id: "gradebook-item-1",
      gradesReleased: false,
      courseId: "course-1",
      groupId: "group-1",
      activityId: "activity-1",
      titleSnapshot: "Loops",
      group: {
        participants: [{ id: "participant-1" }]
      },
      attempts: [{ participantId: "participant-1", lifecycle: "graded" }],
      grades: [{ participantId: "participant-1", source: "auto", normalizedResult: {}, selectedAttempt: null }]
    });
    const now = new Date("2026-05-19T12:00:00.000Z");

    await expect(
      setGradebookItemRelease(teacherUser, "course-1", "gradebook-item-1", {
        released: true,
        now
      })
    ).resolves.toMatchObject({ gradesReleased: true });

    expect(tx.gradebookItem.update).toHaveBeenCalledWith({
      where: { id: "gradebook-item-1" },
      data: { gradesReleased: true }
    });
    expect(tx.gradeEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        gradebookItemId: "gradebook-item-1",
        participantId: "participant-1",
        actorUserId: "teacher-1",
        eventType: "released",
        previousValue: { gradesReleased: false },
        nextValue: { gradesReleased: true },
        createdAt: now
      })
    });
  });

  it("refuses to release a gradebook item with a submitted ungraded attempt", async () => {
    authMocks.canManageCourse.mockResolvedValueOnce(true);
    mockPrisma.gradebookItem.findFirst.mockResolvedValue({
      id: "gradebook-item-1",
      gradesReleased: false,
      courseId: "course-1",
      groupId: "group-1",
      activityId: "activity-1",
      titleSnapshot: "Loops",
      group: { participants: [{ id: "participant-1" }, { id: "participant-2" }] },
      attempts: [{ participantId: "participant-1", lifecycle: "submitted" }],
      grades: []
    });

    await expect(setGradebookItemRelease(teacherUser, "course-1", "gradebook-item-1", {
      released: true,
      now: testNow
    })).rejects.toMatchObject({
      status: 409,
      code: "GRADEBOOK_ITEM_INCOMPLETE",
      details: { incompleteGradeCount: 1 }
    });
    expect(tx.gradebookItem.update).not.toHaveBeenCalled();
  });

  it("allows release when the only student without a grade did not submit", async () => {
    authMocks.canManageCourse.mockResolvedValueOnce(true);
    mockPrisma.gradebookItem.findFirst.mockResolvedValue({
      id: "gradebook-item-1",
      gradesReleased: false,
      courseId: "course-1",
      groupId: "group-1",
      activityId: "activity-1",
      titleSnapshot: "Loops",
      group: { participants: [{ id: "participant-1" }, { id: "participant-2" }] },
      attempts: [{ participantId: "participant-1", lifecycle: "graded" }],
      grades: [{ participantId: "participant-1", source: "auto", normalizedResult: {}, selectedAttempt: null }]
    });

    await expect(setGradebookItemRelease(teacherUser, "course-1", "gradebook-item-1", {
      released: true,
      now: testNow
    })).resolves.toMatchObject({ gradesReleased: true });
  });

  it("overrides a participant grade and writes an override audit event", async () => {
    authMocks.canManageCourse.mockResolvedValueOnce(true);
    mockPrisma.gradebookItem.findFirst.mockResolvedValue({
      id: "gradebook-item-1",
      courseId: "course-1",
      pointsPossible: 100,
      gradingMode: "points",
      passThresholdPoints: null,
      passThresholdOutOf: null,
      gradeStrategy: "latest",
      dropLowestAttempt: false,
      latePenaltyPercent: null,
      latePenaltyIntervalMinutes: null,
      latePenaltyMaxPercent: null,
      group: {
        participants: [{ id: "participant-1", userId: "student-1" }]
      }
    });
    tx.grade.findUnique.mockResolvedValue({
      selectedAttemptId: "attempt-1",
      rawScore: 80,
      rawMaxScore: 100,
      normalizedScore: 80,
      normalizedMaxScore: 100,
      isPass: null,
      latePenaltyApplied: false,
      latePenaltyPercent: null,
      source: "auto",
      normalizedResult: {
        studentFeedback: {
          kind: "test",
          details: { items: [{ testItemId: "item-1", pointsEarned: 8, pointsPossible: 10 }] }
        }
      }
    });
    const now = new Date("2026-05-19T13:00:00.000Z");

    await expect(
      overrideGradebookGrade(teacherUser, "course-1", {
        gradebookItemId: "gradebook-item-1",
        participantId: "participant-1",
        score: 93,
        reason: "Manual review",
        feedbackText: "Good recovery after the ordering issue.",
        now
      })
    ).resolves.toMatchObject({
      source: "override",
      normalizedScore: 93,
      normalizedMaxScore: 100
    });

    expect(tx.grade.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { gradebookItemId_participantId: { gradebookItemId: "gradebook-item-1", participantId: "participant-1" } },
        update: expect.objectContaining({
          selectedAttemptId: null,
          normalizedScore: 93,
          source: "override",
          normalizedResult: expect.objectContaining({
            studentFeedback: expect.objectContaining({
              kind: "test",
              feedbackText: "Good recovery after the ordering issue.",
              details: { items: [{ testItemId: "item-1", pointsEarned: 8, pointsPossible: 10 }] }
            })
          })
        })
      })
    );
    expect(tx.gradeEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        gradebookItemId: "gradebook-item-1",
        participantId: "participant-1",
        actorUserId: "teacher-1",
        eventType: "overridden",
        reason: "Manual review",
        previousValue: expect.objectContaining({ normalizedScore: 80 }),
        nextValue: expect.objectContaining({ normalizedScore: 93 }),
        createdAt: now
      })
    });
  });

  it("returns plugin grading context for an existing activity attempt", async () => {
    authMocks.canManageCourse.mockResolvedValueOnce(true);
    mockPrisma.activityAttempt.findFirst.mockResolvedValue({
      id: "attempt-1",
      courseId: "course-1",
      groupId: "group-1",
      activityId: "activity-1",
      pluginAttemptRef: "plugin-attempt-1",
      activity: {
        id: "activity-1",
        bankActivityId: null,
        activityVersionId: "version-1",
        title: "Loops",
        description: "Reorder the loop.",
        lifecycle: "published",
        config: { prompt: "Build it" },
        metadata: {},
        activityType: {
          key: "parsons-problem",
          name: "Parsons problem",
          description: "Reorder code"
        }
      },
      groupActivity: {
        id: "assignment-1",
        availableFrom: null,
        availableUntil: null,
        config: {},
        metadata: { assessmentMode: "summative" },
        position: 0
      }
    });

    await expect(getActivityAttemptRegradeContext(teacherUser, "course-1", "attempt-1")).resolves.toMatchObject({
      attemptId: "attempt-1",
      pluginAttemptRef: "plugin-attempt-1",
      activityTypeKey: "parsons-problem",
      activity: {
        id: "activity-1",
        assignment: { id: "assignment-1" }
      }
    });
  });

  it("loads batch grading contexts in one query and preserves requested order", async () => {
    authMocks.canManageCourse.mockResolvedValueOnce(true);
    const attempt = (id: string) => ({
      id,
      lifecycle: "graded",
      assessmentMode: "summative",
      courseId: "course-1",
      groupId: "group-1",
      activityId: "activity-1",
      pluginAttemptRef: `plugin-${id}`,
      activity: {
        id: "activity-1",
        bankActivityId: null,
        activityVersionId: "version-1",
        title: "Loops",
        description: "Reorder the loop.",
        lifecycle: "published",
        config: { prompt: "Build it" },
        metadata: {},
        activityType: { key: "parsons-problem", name: "Parsons problem", description: "Reorder code" }
      },
      groupActivity: {
        id: "assignment-1",
        availableFrom: null,
        availableUntil: null,
        config: {},
        metadata: { assessmentMode: "summative" },
        position: 0
      }
    });
    mockPrisma.activityAttempt.findMany.mockResolvedValue([attempt("attempt-2"), attempt("attempt-1")]);

    await expect(getActivityAttemptRegradeContexts(teacherUser, "course-1", ["attempt-1", "attempt-2"])).resolves.toMatchObject([
      { attemptId: "attempt-1", pluginAttemptRef: "plugin-attempt-1" },
      { attemptId: "attempt-2", pluginAttemptRef: "plugin-attempt-2" }
    ]);
    expect(mockPrisma.activityAttempt.findMany).toHaveBeenCalledTimes(1);
  });

  it("returns only released student grade summaries without attempt history details", async () => {
    mockPrisma.courseGroup.findFirst.mockResolvedValue({
      id: "group-1",
      courseId: "course-1",
      status: "published",
      availableFrom: null,
      availableUntil: null
    });
    mockPrisma.courseGroupParticipant.findFirst
      .mockResolvedValueOnce({ id: "participant-1", userId: "student-1", role: "student" })
      .mockResolvedValueOnce({ id: "participant-1", userId: "student-1", role: "student" });
    mockPrisma.gradebookItem.findMany.mockResolvedValue([
      {
        id: "gradebook-item-1",
        titleSnapshot: "Loops",
        pointsPossible: 100,
        gradesReleased: true,
        attemptLimitMode: "max_attempts",
        maxAttempts: 1,
        activity: {
          id: "activity-1",
          title: "Loops",
          activityType: { key: "parsons-problem", name: "Parsons problem" }
        },
        groupActivity: {
          availableFrom: null,
          availableUntil: null,
          metadata: { assessmentMode: "summative", gradeChallengesEnabled: true }
        },
        grades: [
          {
            id: "grade-1",
            rawScore: 88,
            rawMaxScore: 100,
            normalizedScore: 88,
            normalizedMaxScore: 100,
            isPass: null,
            latePenaltyApplied: false,
            latePenaltyPercent: null,
            gradedAt: testNow,
            source: "override",
            selectedAttemptId: null,
            normalizedResult: {
              studentFeedback: {
                kind: "parsons",
                details: {
                  messages: [{ type: "order", count: 2 }],
                  grading: [
                    { type: "order", awardedRaw: 0, possibleRaw: 0.7 },
                    { type: "indentation", awardedRaw: 0.3, possibleRaw: 0.3 }
                  ]
                }
              }
            },
            selectedAttempt: { attemptNumber: 2, isLate: false }
          }
        ],
        events: [
          {
            id: "event-1",
            participantId: "participant-1",
            attemptId: "attempt-1",
            eventType: "auto_graded",
            nextValue: {
              attemptId: "attempt-1",
              attemptNumber: 1,
              rawScore: 1,
              rawMaxScore: 1,
              normalizedScore: 100,
              normalizedMaxScore: 100,
              isPass: true,
              latePenaltyApplied: false,
              latePenaltyPercent: null,
              normalizedResult: {}
            },
            previousValue: null,
            reason: null,
            createdAt: testNow
          }
        ],
        attempts: [
          {
            id: "attempt-1",
            participantId: "participant-1",
            attemptNumber: 1,
            lifecycle: "graded",
            isLate: false
          },
          {
            id: "attempt-2",
            participantId: "participant-1",
            attemptNumber: 2,
            lifecycle: "graded",
            isLate: false
          }
        ]
      }
    ]);

    await expect(getStudentReleasedGrades(studentUser, "course-1", "group-1")).resolves.toEqual({
      rows: [
        {
          gradebookItemId: "gradebook-item-1",
          activityId: "activity-1",
          activityTitle: "Loops",
          activityTypeKey: "parsons-problem",
          activityTypeName: "Parsons problem",
          gradeKind: "final",
          status: "graded",
          score: 88,
          maxScore: 100,
          isPass: null,
          latePenaltyApplied: false,
          latePenaltyPercent: null,
          contentClosed: false,
          feedback: {
            kind: "parsons",
            feedbackText: null,
            details: {
              messages: [{ type: "order", count: 2 }],
              grading: [
                { type: "order", awardedRaw: 0, possibleRaw: 0.7 },
                { type: "indentation", awardedRaw: 0.3, possibleRaw: 0.3 }
              ]
            }
          },
          selectedAttemptId: null,
          challengeAttemptId: "attempt-2",
          gradeChallengeTarget: {
            feedbackRef: expect.stringMatching(/^grade:grade-1:/),
            feedbackVersion: 1
          },
          gradeChallengesEnabled: true,
          selectedAttemptNumber: 2,
          attemptCount: 2,
          submittedAttemptCount: 2,
          deletedSubmissions: [],
          availableFrom: null,
          availableUntil: null,
          gradedAt: testNow.toISOString()
        }
      ]
    });
    expect(mockPrisma.gradebookItem.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          courseId: "course-1",
          groupId: "group-1",
          gradesReleased: true
        }
      })
    );
  });

  it.each(["unlimited", "until_due", "max_attempts"])("hides unreleased grades and feedback even for repeatable %s assignments", async (attemptLimitMode) => {
    mockPrisma.courseGroup.findFirst.mockResolvedValue({ id: "group-1", courseId: "course-1", status: "published", availableFrom: null, availableUntil: null });
    mockPrisma.courseGroupParticipant.findFirst.mockResolvedValue({ id: "participant-1", userId: "student-1", role: "student" });
    mockPrisma.gradebookItem.findMany.mockResolvedValue([{
      id: "item", groupActivityId: "assignment", gradesReleased: false, attemptLimitMode, maxAttempts: 3,
      activity: { id: "activity-1", title: "Hidden", activityType: { key: "mcq" } },
      groupActivity: { metadata: { assessmentMode: "summative" } },
      grades: [{ source: "auto", normalizedScore: 100, normalizedMaxScore: 100 }],
      attempts: [{ id: "attempt", attemptNumber: 1, lifecycle: "graded" }],
      events: [{ eventType: "auto_graded", attemptId: "attempt", nextValue: {
        attemptId: "attempt", attemptNumber: 1, rawScore: 1, rawMaxScore: 1, normalizedScore: 100, normalizedMaxScore: 100,
        normalizedResult: { studentFeedback: { feedbackText: "Private feedback" } }
      } }]
    }]);
    expect(await getStudentReleasedGrades(studentUser, "course-1", "group-1")).toEqual({ rows: [] });
  });

  it("does not return a released automatic grade when all submitted attempts were deleted", async () => {
    mockPrisma.courseGroup.findFirst.mockResolvedValue({
      id: "group-1",
      courseId: "course-1",
      status: "published",
      availableFrom: null,
      availableUntil: null
    });
    mockPrisma.courseGroupParticipant.findFirst
      .mockResolvedValueOnce({ id: "participant-1", userId: "student-1", role: "student" })
      .mockResolvedValueOnce({ id: "participant-1", userId: "student-1", role: "student" });
    mockPrisma.gradebookItem.findMany.mockResolvedValue([
      {
        id: "gradebook-item-1",
        titleSnapshot: "Loops",
        pointsPossible: 100,
        gradesReleased: true,
        attemptLimitMode: "max_attempts",
        maxAttempts: 3,
        activity: {
          id: "activity-1",
          title: "Loops",
          activityType: { key: "parsons-problem", name: "Parsons problem" }
        },
        groupActivity: {
          availableFrom: null,
          availableUntil: null,
          metadata: { assessmentMode: "summative" }
        },
        grades: [
          {
            normalizedScore: 100,
            normalizedMaxScore: 100,
            isPass: null,
            latePenaltyApplied: false,
            latePenaltyPercent: null,
            gradedAt: testNow,
            source: "auto",
            normalizedResult: {},
            selectedAttempt: { attemptNumber: 1, isLate: false }
          }
        ],
        events: [],
        attempts: [
          {
            participantId: "participant-1",
            attemptNumber: 1,
            lifecycle: "deleted",
            isLate: false
          },
          {
            participantId: "participant-1",
            attemptNumber: 2,
            lifecycle: "started",
            isLate: false
          }
        ]
      }
    ]);

    await expect(getStudentReleasedGrades(studentUser, "course-1", "group-1")).resolves.toEqual({
      rows: []
    });
  });
});
