import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CurrentUser } from "@cognelo/contracts";
import { registerActivityPlugin } from "@cognelo/activity-sdk";

registerActivityPlugin({
  key: "group-service-test-capabilities",
  packageName: "@cognelo/test-group-service-capabilities",
  name: "Group service test capabilities",
  db: { namespace: "test_group_service_capabilities", tables: [] },
  activities: [{
    key: "mcq",
    name: "Test-capable activity",
    description: "Generic test fixture for assignment capability checks.",
    studentView: { mode: "interactive", execution: "plugin" },
    grading: { supportsCompositeExecution: true, supportsAiFeedback: true }
  }, { key: "no-seb-fixture", name: "No SEB fixture", description: "Activity contract without SEB support", studentView: { mode: "read_only" }, supportsSafeExamBrowser: false }]
});

const bcryptMocks = vi.hoisted(() => ({ compare: vi.fn(), hash: vi.fn() }));

const tx = vi.hoisted(() => ({
  courseAuditEvent: {
    create: vi.fn()
  },
  activity: {
    findMany: vi.fn(),
    findFirst: vi.fn(),
    update: vi.fn()
  },
  courseGroup: {
    create: vi.fn(),
    delete: vi.fn(),
    findFirst: vi.fn(),
    findMany: vi.fn()
  },
  courseGroupActivity: {
    create: vi.fn(),
    createMany: vi.fn(),
    delete: vi.fn(),
    findMany: vi.fn(),
    update: vi.fn(),
    upsert: vi.fn()
  },
  courseContentItem: {
    count: vi.fn(),
    create: vi.fn(),
    findFirst: vi.fn(),
    findMany: vi.fn(),
    update: vi.fn()
  },
  courseGroupContentVisibilityOverride: {
    deleteMany: vi.fn(),
    upsert: vi.fn()
  },
  gradebookItem: {
    findUnique: vi.fn(),
    update: vi.fn(),
    upsert: vi.fn()
  },
  activityAttempt: {
    updateMany: vi.fn()
  },
  grade: {
    updateMany: vi.fn()
  },
  gradeEvent: {
    createMany: vi.fn()
  },
  studentGrouping: { findMany: vi.fn().mockResolvedValue([]) },
  courseGroupParticipant: {
    create: vi.fn(),
    createMany: vi.fn(),
    delete: vi.fn(),
    findFirst: vi.fn(),
    findMany: vi.fn(),
    updateMany: vi.fn()
  },
  courseMembership: {
    deleteMany: vi.fn(),
    upsert: vi.fn()
  },
  role: {
    findUnique: vi.fn()
  },
  userRole: {
    upsert: vi.fn()
  },
  user: {
    create: vi.fn()
  }
}));

const mockPrisma = vi.hoisted(() => ({
  activityAssignmentException: { findMany: vi.fn() },
  $transaction: vi.fn(async (handler: (transaction: typeof tx) => unknown) => handler(tx)),
  activity: {
    findFirst: vi.fn(),
    update: vi.fn()
  },
  courseGroup: {
    create: vi.fn(),
    delete: vi.fn(),
    findFirst: vi.fn(),
    findMany: vi.fn(),
    update: vi.fn()
  },
  courseGroupActivity: {
    create: vi.fn(),
    createMany: vi.fn(),
    delete: vi.fn(),
    findFirst: vi.fn(),
    findMany: vi.fn(),
    update: vi.fn(),
    upsert: vi.fn()
  },
  courseContentItem: {
    findFirst: vi.fn(),
    findMany: vi.fn()
  },
  courseGroupContentVisibilityOverride: {
    findMany: vi.fn()
  },
  courseGroupHiddenCourseMaterial: {
    deleteMany: vi.fn(),
    findMany: vi.fn(),
    upsert: vi.fn()
  },
  gradebookItem: {
    upsert: vi.fn()
  },
  courseGroupMaterial: {
    create: vi.fn(),
    delete: vi.fn(),
    findFirst: vi.fn(),
    findMany: vi.fn(),
    update: vi.fn()
  },
  courseGroupParticipant: {
    delete: vi.fn(),
    findFirst: vi.fn()
  },
  courseMaterial: {
    findFirst: vi.fn(),
    findMany: vi.fn()
  },
  user: {
    findUnique: vi.fn()
  },
  test: {
    findFirst: vi.fn()
  }
}));

const authMocks = vi.hoisted(() => ({
  assertCanManageGroupRoster: vi.fn(),
  assertCanManageCourse: vi.fn(),
  assertCanPreviewGroupAsStudent: vi.fn(),
  assertCanViewCourse: vi.fn(),
  canGradeGroup: vi.fn(),
  canManageCourse: vi.fn(),
  isAdmin: vi.fn()
}));

vi.mock("@cognelo/db", () => ({
  prisma: mockPrisma,
  Prisma: {
    PrismaClientKnownRequestError: class PrismaClientKnownRequestError extends Error {}
  }
}));

vi.mock("bcryptjs", () => ({
  default: { compare: bcryptMocks.compare, hash: bcryptMocks.hash }
}));

vi.mock("./authorization", () => authMocks);
vi.mock("./activity-settings-live", () => ({ confirmLiveActivitySettings: vi.fn() }));

const {
  addGroupParticipant,
  assignActivityToAllCourseGroups,
  assignActivityToGroup,
  createCourseGroup,
  deleteCourseGroup,
  createGroupMaterial,
  getCourseGroup,
  getCourseActivityAssignmentSettings,
  getCourseMaterialForGroupDownload,
  getGroupAssignedActivity,
  getGroupAssignedActivityForStudentPreview,
  hideCourseMaterialForGroup,
  listGroupActivityAssignments,
  listCourseGroups,
  removeActivityFromAllCourseGroupsPolicy,
  updateGroupActivityAssignment
} = await import("./groups");

const teacherUser: CurrentUser = {
  id: "teacher-1",
  email: "teacher@example.test",
  name: "Ada Teacher",
  firstName: "Ada",
  lastName: "Teacher",
  roles: ["teacher"]
};

const studentUser: CurrentUser = {
  id: "student-1",
  email: "student@example.test",
  name: "Student One",
  firstName: "Student",
  lastName: "One",
  roles: ["student"]
};

describe("group services", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPrisma.activityAssignmentException.findMany.mockResolvedValue([]);
    mockPrisma.courseGroupHiddenCourseMaterial.findMany.mockResolvedValue([]);
    mockPrisma.courseGroup.findFirst.mockResolvedValue({ id: "group-1", courseId: "course-1", status: "published", availableFrom: null, availableUntil: null });
    bcryptMocks.compare.mockResolvedValue(true);
    bcryptMocks.hash.mockResolvedValue("assigned-password-hash");
    mockPrisma.$transaction.mockImplementation(async (handler: (transaction: typeof tx) => unknown) => handler(tx));
    tx.courseGroupActivity.create.mockImplementation(async (input: { data: { groupId: string; activityId: string } }) => ({
      id: "assignment-created",
      groupId: input.data.groupId,
      activityId: input.data.activityId,
      activity: { id: input.data.activityId }
    }));
    tx.courseGroupActivity.upsert.mockImplementation(
      async (input: { where: { groupId_activityId: { groupId: string; activityId: string } } }) => ({
        id: `assignment-${input.where.groupId_activityId.groupId}`,
        groupId: input.where.groupId_activityId.groupId,
        activityId: input.where.groupId_activityId.activityId
      })
    );
    tx.courseContentItem.count.mockResolvedValue(0);
    tx.courseContentItem.findFirst.mockResolvedValue(null);
    mockPrisma.courseGroupContentVisibilityOverride.findMany.mockResolvedValue([]);
    tx.gradebookItem.upsert.mockResolvedValue({ id: "gradebook-item-1" });
    tx.gradebookItem.findUnique.mockResolvedValue(null);
    tx.courseGroupActivity.update.mockImplementation((input) => mockPrisma.courseGroupActivity.update(input));
    authMocks.canManageCourse.mockResolvedValue(true);
    authMocks.canGradeGroup.mockResolvedValue(false);
    authMocks.isAdmin.mockReturnValue(false);
    mockPrisma.test.findFirst.mockResolvedValue({
      items: [{ activity: { title: "Knowledge check", activityType: { key: "mcq" } } }]
    });
  });

  it("keeps the full group assignment listing manager-only", async () => {
    authMocks.assertCanManageCourse.mockRejectedValueOnce({ status: 403 });

    await expect(listGroupActivityAssignments(studentUser, "course-1", "group-1"))
      .rejects.toMatchObject({ status: 403 });
    expect(mockPrisma.courseGroupActivity.findMany).not.toHaveBeenCalled();
  });

  it("treats every current group as unassigned when a new activity has no assignment rows", async () => {
    mockPrisma.activity.findFirst.mockResolvedValue({
      id: "activity-1",
      courseId: "course-1",
      title: "New activity",
      metadata: {},
      activityType: { key: "mcq" }
    });
    mockPrisma.courseGroup.findMany.mockResolvedValue([
      { id: "group-1", title: "Group 1", activities: [] },
      { id: "group-2", title: "Group 2", activities: [] }
    ]);
    mockPrisma.courseContentItem.findFirst.mockResolvedValue({
      parentId: "folder-1",
      titleSnapshot: "New activity",
      isVisible: true,
      metadata: {}
    });

    await expect(getCourseActivityAssignmentSettings(teacherUser, "course-1", "activity-1")).resolves.toMatchObject({
      general: {
        assessmentMode: "formative",
        messagingEnabled: false,
        twoWayMessagingEnabled: false,
        contentPlacement: { parentId: "folder-1", isVisible: true }
      },
      groups: [
        { groupId: "group-1", assigned: false, overrideFields: [] },
        { groupId: "group-2", assigned: false, overrideFields: [] }
      ]
    });
  });

  it("uses materialized group assignment rows instead of stale course-wide metadata", async () => {
    mockPrisma.activity.findFirst.mockResolvedValue({
      id: "activity-1",
      courseId: "course-1",
      title: "Partially assigned activity",
      metadata: {
        allGroupsAssignment: {
          enabled: true,
          assignedGroupIds: ["group-1", "group-2"]
        }
      },
      activityType: { key: "mcq" }
    });
    mockPrisma.courseGroup.findMany.mockResolvedValue([
      {
        id: "group-1",
        title: "Group 1",
        activities: [{
          id: "assignment-1",
          availableFrom: null,
          availableUntil: null,
          metadata: {},
          gradebookItem: null,
          contentItems: []
        }]
      },
      { id: "group-2", title: "Group 2", activities: [] }
    ]);
    mockPrisma.courseContentItem.findFirst.mockResolvedValue({
      parentId: null,
      titleSnapshot: "Partially assigned activity",
      isVisible: true,
      metadata: {}
    });

    await expect(getCourseActivityAssignmentSettings(teacherUser, "course-1", "activity-1")).resolves.toMatchObject({
      groups: [
        { groupId: "group-1", assigned: true },
        { groupId: "group-2", assigned: false }
      ]
    });
  });

  it("loads grade challenge policy from General with a per-group override", async () => {
    mockPrisma.activity.findFirst.mockResolvedValue({
      id: "activity-1",
      courseId: "course-1",
      title: "Final quiz",
      metadata: {
        allGroupsAssignment: {
          assessmentMode: "summative",
          gradeChallengesEnabled: true
        }
      },
      activityType: { key: "mcq" }
    });
    mockPrisma.courseGroup.findMany.mockResolvedValue([
      {
        id: "group-1",
        title: "Group 1",
        activities: [{
          id: "assignment-1",
          availableFrom: null,
          availableUntil: null,
          metadata: { assessmentMode: "summative", overrideFields: ["gradeChallenges"] },
          gradebookItem: null,
          contentItems: []
        }]
      },
      {
        id: "group-2",
        title: "Group 2",
        activities: [{
          id: "assignment-2",
          availableFrom: null,
          availableUntil: null,
          metadata: { assessmentMode: "summative", overrideFields: [], gradeChallengesEnabled: true },
          gradebookItem: null,
          contentItems: []
        }]
      }
    ]);
    mockPrisma.courseContentItem.findFirst.mockResolvedValue({
      id: "content-1",
      parentId: null,
      titleSnapshot: "Final quiz",
      isVisible: true,
      metadata: {}
    });

    await expect(getCourseActivityAssignmentSettings(teacherUser, "course-1", "activity-1")).resolves.toMatchObject({
      general: { assessmentMode: "summative", gradeChallengesEnabled: true },
      groups: [
        { groupId: "group-1", gradeChallengesEnabled: false, overrideFields: ["gradeChallenges"] },
        { groupId: "group-2", gradeChallengesEnabled: true, overrideFields: [] }
      ]
    });
  });

  it("loads a General time limit and lets a group explicitly disable it", async () => {
    mockPrisma.activity.findFirst.mockResolvedValue({
      id: "activity-1",
      courseId: "course-1",
      title: "Timed practice",
      metadata: { allGroupsAssignment: { assessmentMode: "formative", timeLimitMinutes: 40 } },
      activityType: { key: "mcq" }
    });
    mockPrisma.courseGroup.findMany.mockResolvedValue([
      {
        id: "group-1",
        title: "Group 1",
        activities: [{
          id: "assignment-1",
          availableFrom: null,
          availableUntil: null,
          metadata: { assessmentMode: "formative", overrideFields: ["timeLimit"], timeLimitMinutes: null },
          gradebookItem: null,
          contentItems: []
        }]
      },
      {
        id: "group-2",
        title: "Group 2",
        activities: [{
          id: "assignment-2",
          availableFrom: null,
          availableUntil: null,
          metadata: { assessmentMode: "formative", overrideFields: [], timeLimitMinutes: 40 },
          gradebookItem: null,
          contentItems: []
        }]
      }
    ]);
    mockPrisma.courseContentItem.findFirst.mockResolvedValue({
      id: "content-1",
      parentId: null,
      titleSnapshot: "Timed practice",
      isVisible: true,
      metadata: {}
    });

    await expect(getCourseActivityAssignmentSettings(teacherUser, "course-1", "activity-1")).resolves.toMatchObject({
      general: { assessmentMode: "formative", timeLimitMinutes: 40 },
      groups: [
        { groupId: "group-1", timeLimitMinutes: null, overrideFields: ["timeLimit"] },
        { groupId: "group-2", timeLimitMinutes: 40, overrideFields: [] }
      ]
    });
  });

  it("creates groups as drafts with the creator as a teacher participant", async () => {
    tx.courseGroup.create.mockResolvedValue({ id: "group-1" });
    tx.activity.findMany.mockResolvedValue([]);

    await expect(createCourseGroup(teacherUser, "course-1", { title: "Team A" })).resolves.toEqual({ id: "group-1" });

    expect(tx.courseGroup.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        title: "Team A",
        status: "draft",
        courseId: "course-1",
        createdById: "teacher-1",
        participants: {
          create: expect.objectContaining({
            userId: "teacher-1",
            role: "teacher",
            firstName: "Ada",
            lastName: "Teacher",
            email: "teacher@example.test"
          })
        }
      })
    });
  });

  it("blocks deletion of the last course group", async () => {
    tx.courseGroup.findMany.mockResolvedValue([{ id: "group-1" }]);

    await expect(deleteCourseGroup(teacherUser, "course-1", "group-1", { action: "delete" })).rejects.toMatchObject({
      code: "COURSE_LAST_GROUP_DELETE_FORBIDDEN"
    });
    expect(tx.courseGroup.delete).not.toHaveBeenCalled();
  });

  it("deletes a group without learner participants after one confirmation", async () => {
    tx.courseGroup.findMany.mockResolvedValue([{ id: "group-1" }, { id: "group-2" }]);
    tx.courseGroupParticipant.findMany.mockResolvedValueOnce([{ id: "teacher-participant", groupId: "group-1", userId: "teacher-1", role: "teacher", firstName: "Ada", lastName: "Teacher", email: "teacher@example.test", externalId: null }]);

    await expect(deleteCourseGroup(teacherUser, "course-1", "group-1", { action: "delete" })).resolves.toMatchObject({ ok: true });
    expect(tx.courseGroup.delete).toHaveBeenCalledWith({ where: { id: "group-1" } });
  });

  it("requires explicit permanent confirmation when deleting learner participants", async () => {
    tx.courseGroup.findMany.mockResolvedValue([{ id: "group-1" }, { id: "group-2" }]);
    tx.courseGroupParticipant.findMany.mockResolvedValueOnce([{ id: "student-participant", groupId: "group-1", userId: "student-1", role: "student", firstName: "Student", lastName: "One", email: "student@example.test", externalId: null }]);

    await expect(deleteCourseGroup(teacherUser, "course-1", "group-1", { action: "delete" })).rejects.toMatchObject({
      code: "GROUP_PARTICIPANT_DELETE_CONFIRMATION_REQUIRED"
    });
    expect(tx.courseGroup.delete).not.toHaveBeenCalled();
  });

  it("moves participants without duplicating people already in the destination group", async () => {
    tx.courseGroup.findMany.mockResolvedValue([{ id: "group-1" }, { id: "group-2" }]);
    tx.courseGroupParticipant.findMany
      .mockResolvedValueOnce([
        { id: "teacher-source", groupId: "group-1", userId: "teacher-1", role: "teacher", firstName: "Ada", lastName: "Teacher", email: "teacher@example.test", externalId: null },
        { id: "student-source", groupId: "group-1", userId: "student-1", role: "student", firstName: "Student", lastName: "One", email: "student@example.test", externalId: "S-1" }
      ])
      .mockResolvedValueOnce([
        { id: "teacher-target", groupId: "group-2", userId: "teacher-1", role: "teacher", firstName: "Ada", lastName: "Teacher", email: "teacher@example.test", externalId: null }
      ]);

    await expect(deleteCourseGroup(teacherUser, "course-1", "group-1", { action: "move", targetGroupId: "group-2" })).resolves.toEqual({
      ok: true,
      movedParticipantCount: 1,
      skippedDuplicateCount: 1
    });
    expect(tx.courseGroupParticipant.createMany).toHaveBeenCalledWith({
      data: [{ groupId: "group-2", userId: "student-1", role: "student", firstName: "Student", lastName: "One", email: "student@example.test", externalId: "S-1" }]
    });
    expect(tx.courseGroup.delete).toHaveBeenCalledWith({ where: { id: "group-1" } });
  });

  it("does not assign existing activities when a new group is created", async () => {
    tx.courseGroup.create.mockResolvedValue({ id: "group-1" });
    tx.activity.findMany.mockResolvedValue([
      {
        id: "activity-1",
        title: "Parsons warmup",
        metadata: {
          allGroupsAssignment: {
            enabled: true,
            availableFrom: "2026-05-18T13:00:00.000Z",
            availableUntil: null,
            enablePerGroupSettings: true
          }
        }
      }
    ]);

    await createCourseGroup(teacherUser, "course-1", { title: "Team A" });

    expect(tx.courseGroupActivity.upsert).not.toHaveBeenCalled();
    expect(tx.gradebookItem.upsert).not.toHaveBeenCalled();
  });

  it("assigns a course activity to all current groups without assigning future groups", async () => {
    mockPrisma.activity.findFirst.mockResolvedValue({
      id: "activity-1",
      courseId: "course-1",
      title: "Loop practice",
      metadata: { researchTags: [] }
    });
    tx.courseGroup.findMany.mockResolvedValue([
      { id: "group-1", activities: [] },
      { id: "group-2", activities: [{ id: "assignment-2", activityId: "activity-1", position: 3 }] }
    ]);
    tx.activity.update.mockResolvedValue({ id: "activity-1" });
    tx.activity.findFirst = vi.fn().mockResolvedValue({ id: "activity-1" });

    await expect(
      assignActivityToAllCourseGroups(teacherUser, "course-1", "activity-1", {
        availableFrom: "2026-05-18T13:00:00.000Z",
        availableUntil: "2026-05-25T13:00:00.000Z"
      })
    ).resolves.toEqual({ id: "activity-1" });

    expect(tx.activity.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "activity-1" },
        data: expect.objectContaining({
          metadata: expect.objectContaining({
            allGroupsAssignment: {
              enabled: true,
              availableFrom: "2026-05-18T13:00:00.000Z",
              availableUntil: "2026-05-25T13:00:00.000Z",
              enablePerGroupSettings: true,
              futureGroupsAssigned: false,
            ipPolicy: { signalChanges: false, restrictAccess: false, allowedRanges: [] },
              assessmentMode: "formative",
              messagingEnabled: false,
              twoWayMessagingEnabled: false,
              releaseSolution: false,
              hideAfterAttempts: false,
              timeLimitMinutes: null,
              assignedGroupIds: ["group-1", "group-2"]
            }
          })
        })
      })
    );
    expect(tx.courseGroupActivity.upsert).toHaveBeenCalledTimes(2);
    expect(tx.courseGroupActivity.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { groupId_activityId: { groupId: "group-1", activityId: "activity-1" } },
        create: expect.objectContaining({
          groupId: "group-1",
          activityId: "activity-1",
          availableFrom: new Date("2026-05-18T13:00:00.000Z"),
          availableUntil: new Date("2026-05-25T13:00:00.000Z"),
          metadata: { assignmentScope: "course_activity_settings", overrideFields: [], assessmentMode: "formative", timeLimitMinutes: null }
        })
      })
    );
    expect(tx.courseGroupActivity.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { groupId_activityId: { groupId: "group-2", activityId: "activity-1" } },
        update: expect.objectContaining({
          availableFrom: new Date("2026-05-18T13:00:00.000Z"),
          availableUntil: new Date("2026-05-25T13:00:00.000Z"),
          metadata: { assignmentScope: "course_activity_settings", overrideFields: [], assessmentMode: "formative", timeLimitMinutes: null }
        })
      })
    );
    expect(tx.gradebookItem.upsert).toHaveBeenCalledTimes(2);
  });

  it("assigns a Test summatively to all groups with one gradebook item per assignment", async () => {
    mockPrisma.activity.findFirst.mockResolvedValue({
      id: "test-activity-1",
      courseId: "course-1",
      title: "Final test",
      metadata: {},
      activityType: { key: "test" }
    });
    tx.courseGroup.findMany.mockResolvedValue([
      { id: "group-1", activities: [] },
      { id: "group-2", activities: [] }
    ]);
    tx.activity.update.mockResolvedValue({ id: "test-activity-1" });
    tx.activity.findFirst = vi.fn().mockResolvedValue({ id: "test-activity-1" });

    await assignActivityToAllCourseGroups(teacherUser, "course-1", "test-activity-1", {
      assessmentMode: "summative",
      gradebookSettings: { pointsPossible: 60 },
      contentPlacement: { isVisible: true }
    });

    expect(tx.courseGroupActivity.upsert).toHaveBeenCalledTimes(2);
    expect(tx.courseGroupActivity.upsert).toHaveBeenCalledWith(expect.objectContaining({
      create: expect.objectContaining({
        activityId: "test-activity-1",
        metadata: expect.objectContaining({ assessmentMode: "summative" })
      })
    }));
    expect(tx.gradebookItem.upsert).toHaveBeenCalledTimes(2);
    expect(tx.courseContentItem.create).toHaveBeenCalledTimes(2);
    expect(tx.activity.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        metadata: expect.objectContaining({
          allGroupsAssignment: expect.objectContaining({ assessmentMode: "summative" })
        })
      })
    }));
  });

  it("saves explicit group overrides and removes unchecked group assignments", async () => {
    mockPrisma.activity.findFirst.mockResolvedValue({
      id: "activity-1",
      courseId: "course-1",
      title: "Final quiz",
      metadata: {},
      activityType: { key: "mcq" }
    });
    tx.courseGroup.findMany.mockResolvedValue([
      {
        id: "group-1",
        activities: [{ id: "assignment-1", activityId: "activity-1", position: 0, metadata: { note: "keep" } }]
      },
      {
        id: "group-2",
        activities: [{ id: "assignment-2", activityId: "activity-1", position: 0, metadata: {} }]
      }
    ]);
    tx.activity.findFirst.mockResolvedValue({ id: "activity-1" });

    await assignActivityToAllCourseGroups(teacherUser, "course-1", "activity-1", {
      assessmentMode: "summative",
      gradeChallengesEnabled: true,
      availableFrom: "2026-05-18T13:00:00.000Z",
      gradebookSettings: { pointsPossible: 100, gradeStrategy: "latest" },
      contentPlacement: { parentId: null, isVisible: true },
      groupAssignments: [
        {
          groupId: "group-1",
          assigned: true,
          overrideFields: ["availableFrom", "pointsPossible", "gradeChallenges"],
          availableFrom: "2026-05-19T13:00:00.000Z",
          gradeChallengesEnabled: false,
          gradebookSettings: { pointsPossible: 25 },
          contentPlacement: { parentId: null, isVisible: true }
        },
        { groupId: "group-2", assigned: false }
      ]
    });

    expect(tx.courseGroupActivity.delete).toHaveBeenCalledWith({ where: { id: "assignment-2" } });
    expect(tx.courseGroupActivity.upsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { groupId_activityId: { groupId: "group-1", activityId: "activity-1" } },
      update: expect.objectContaining({
        availableFrom: new Date("2026-05-19T13:00:00.000Z"),
        metadata: {
          note: "keep",
          assignmentScope: "course_activity_settings",
          overrideFields: ["availableFrom", "pointsPossible", "gradeChallenges"],
          assessmentMode: "summative",
          timeLimitMinutes: null
        }
      })
    }));
    expect(tx.gradebookItem.upsert).toHaveBeenCalledWith(expect.objectContaining({
      update: expect.objectContaining({ pointsPossible: 25, gradeStrategy: "latest" })
    }));
    expect(tx.activity.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        metadata: expect.objectContaining({
          allGroupsAssignment: expect.objectContaining({ assignedGroupIds: ["group-1"], enabled: false })
        })
      })
    }));
  });

  it("persists formative time limits with changed and disabled group overrides", async () => {
    mockPrisma.activity.findFirst.mockResolvedValue({
      id: "activity-1",
      courseId: "course-1",
      title: "Timed practice",
      metadata: {},
      activityType: { key: "mcq" }
    });
    tx.courseGroup.findMany.mockResolvedValue([
      { id: "group-1", activities: [] },
      { id: "group-2", activities: [] }
    ]);
    tx.activity.findFirst.mockResolvedValue({ id: "activity-1" });

    await assignActivityToAllCourseGroups(teacherUser, "course-1", "activity-1", {
      assessmentMode: "formative",
      timeLimitMinutes: 30,
      groupAssignments: [
        { groupId: "group-1", assigned: true, overrideFields: ["timeLimit"], timeLimitMinutes: 15 },
        { groupId: "group-2", assigned: true, overrideFields: ["timeLimit"], timeLimitMinutes: null }
      ]
    });

    expect(tx.activity.update).toHaveBeenCalledWith(expect.objectContaining({
      data: {
        metadata: {
          allGroupsAssignment: expect.objectContaining({ timeLimitMinutes: 30 })
        }
      }
    }));
    expect(tx.courseGroupActivity.upsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { groupId_activityId: { groupId: "group-1", activityId: "activity-1" } },
      create: expect.objectContaining({
        metadata: expect.objectContaining({ overrideFields: ["timeLimit"], timeLimitMinutes: 15 })
      })
    }));
    expect(tx.courseGroupActivity.upsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { groupId_activityId: { groupId: "group-2", activityId: "activity-1" } },
      create: expect.objectContaining({
        metadata: expect.objectContaining({ overrideFields: ["timeLimit"], timeLimitMinutes: null })
      })
    }));
  });

  it("clears summative-only overrides when General is formative", async () => {
    mockPrisma.activity.findFirst.mockResolvedValue({
      id: "activity-1",
      courseId: "course-1",
      title: "Practice",
      metadata: {},
      activityType: { key: "mcq" }
    });
    tx.courseGroup.findMany.mockResolvedValue([{ id: "group-1", activities: [] }]);
    tx.activity.findFirst.mockResolvedValue({ id: "activity-1" });

    await assignActivityToAllCourseGroups(teacherUser, "course-1", "activity-1", {
      assessmentMode: "formative",
      requireSafeExamBrowser: false,
      groupAssignments: [{
        groupId: "group-1",
        assigned: true,
        overrideFields: ["pointsPossible", "grading", "attempts", "gradeStrategy", "requireSafeExamBrowser", "gradeChallenges"],
        requireSafeExamBrowser: true,
        gradeChallengesEnabled: true,
        gradebookSettings: {
          pointsPossible: 25,
          gradingMode: "pass_fail",
          attemptLimitMode: "max_attempts",
          maxAttempts: 2,
          gradeStrategy: "best"
        }
      }]
    });

    expect(tx.courseGroupActivity.upsert).toHaveBeenCalledWith(expect.objectContaining({
      create: expect.objectContaining({
        metadata: {
          assignmentScope: "course_activity_settings",
          overrideFields: [],
          assessmentMode: "formative",
          timeLimitMinutes: null
        }
      })
    }));
    expect(tx.activity.update).toHaveBeenCalledWith(expect.objectContaining({
      data: {
        metadata: {
          allGroupsAssignment: expect.not.objectContaining({
            gradebookSettings: expect.anything(),
            requireSafeExamBrowser: expect.anything(),
            gradeChallengesEnabled: expect.anything()
          })
        }
      }
    }));
  });

  it("rejects assigning a Test formatively to all groups", async () => {
    mockPrisma.activity.findFirst.mockResolvedValue({
      id: "test-activity-1",
      courseId: "course-1",
      activityType: { key: "test" }
    });

    await expect(
      assignActivityToAllCourseGroups(teacherUser, "course-1", "test-activity-1", {
        assessmentMode: "formative"
      })
    ).rejects.toMatchObject({ status: 400, code: "TEST_SUMMATIVE_ONLY" });

    expect(tx.courseGroupActivity.upsert).not.toHaveBeenCalled();
    expect(tx.gradebookItem.upsert).not.toHaveBeenCalled();
  });

  it("rejects requiring Safe Exam Browser for a formative course-wide assignment", async () => {
    mockPrisma.activity.findFirst.mockResolvedValue({
      id: "activity-1",
      courseId: "course-1",
      activityType: { key: "mcq" }
    });

    await expect(
      assignActivityToAllCourseGroups(teacherUser, "course-1", "activity-1", {
        assessmentMode: "formative",
        requireSafeExamBrowser: true
      })
    ).rejects.toMatchObject({ status: 400, code: "SAFE_EXAM_BROWSER_SUMMATIVE_ONLY" });

    expect(tx.courseGroupActivity.upsert).not.toHaveBeenCalled();
  });

  it("rejects course-wide and section SEB requirements when the activity opts out", async () => {
    mockPrisma.activity.findFirst.mockResolvedValue({ id: "activity-1", courseId: "course-1", activityType: { key: "no-seb-fixture" } });
    mockPrisma.courseGroup.findFirst.mockResolvedValue({ id: "group-1", courseId: "course-1" });
    await expect(assignActivityToAllCourseGroups(teacherUser, "course-1", "activity-1", { assessmentMode: "summative", requireSafeExamBrowser: true })).rejects.toMatchObject({ code: "SAFE_EXAM_BROWSER_UNSUPPORTED" });
    await expect(assignActivityToGroup(teacherUser, "course-1", "group-1", { activityId: "activity-1", metadata: { assessmentMode: "summative", requireSafeExamBrowser: true } })).rejects.toMatchObject({ code: "SAFE_EXAM_BROWSER_UNSUPPORTED" });
    expect(tx.courseGroupActivity.upsert).not.toHaveBeenCalled();
    expect(mockPrisma.courseGroupActivity.create).not.toHaveBeenCalled();
  });

  it("rejects enabling grade challenges for a formative course-wide assignment", async () => {
    mockPrisma.activity.findFirst.mockResolvedValue({
      id: "activity-1",
      courseId: "course-1",
      activityType: { key: "mcq" }
    });

    await expect(
      assignActivityToAllCourseGroups(teacherUser, "course-1", "activity-1", {
        assessmentMode: "formative",
        gradeChallengesEnabled: true
      })
    ).rejects.toMatchObject({ status: 400, code: "GRADE_CHALLENGES_SUMMATIVE_ONLY" });

    expect(tx.courseGroupActivity.upsert).not.toHaveBeenCalled();
  });

  it("rejects assigning a Test whose child plugin has not opted into composite execution", async () => {
    mockPrisma.activity.findFirst.mockResolvedValue({
      id: "test-activity-1",
      courseId: "course-1",
      activityType: { key: "test" }
    });
    mockPrisma.test.findFirst.mockResolvedValue({
      items: [{ activity: { title: "Unsupported activity", activityType: { key: "placeholder" } } }]
    });

    await expect(
      assignActivityToAllCourseGroups(teacherUser, "course-1", "test-activity-1", {
        assessmentMode: "summative"
      })
    ).rejects.toMatchObject({ status: 409, code: "TEST_ITEM_COMPOSITE_UNSUPPORTED" });

    expect(tx.courseGroupActivity.upsert).not.toHaveBeenCalled();
  });

  it("applies inherited General dates to existing group assignments", async () => {
    mockPrisma.activity.findFirst.mockResolvedValue({
      id: "activity-1",
      courseId: "course-1",
      metadata: {}
    });
    tx.courseGroup.findMany.mockResolvedValue([
      { id: "group-1", activities: [{ id: "assignment-1", activityId: "activity-1", position: 0 }] }
    ]);
    tx.activity.update.mockResolvedValue({ id: "activity-1" });
    tx.activity.findFirst.mockResolvedValue({ id: "activity-1" });

    await assignActivityToAllCourseGroups(teacherUser, "course-1", "activity-1", {
      availableFrom: "2026-05-18T13:00:00.000Z",
      availableUntil: "2026-05-25T13:00:00.000Z",
      enablePerGroupSettings: false
    });

    expect(tx.courseGroupActivity.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { groupId_activityId: { groupId: "group-1", activityId: "activity-1" } },
        update: {
          availableFrom: new Date("2026-05-18T13:00:00.000Z"),
          availableUntil: new Date("2026-05-25T13:00:00.000Z"),
          metadata: { assignmentScope: "course_activity_settings", overrideFields: [], assessmentMode: "formative", timeLimitMinutes: null }
        }
      })
    );
  });

  it("materializes root content items for course-wide all-groups placement", async () => {
    mockPrisma.activity.findFirst.mockResolvedValue({
      id: "activity-1",
      courseId: "course-1",
      title: "Loop practice",
      metadata: {}
    });
    tx.courseGroup.findMany.mockResolvedValue([{ id: "group-1", activities: [] }]);
    tx.activity.update.mockResolvedValue({ id: "activity-1" });
    tx.activity.findFirst.mockResolvedValue({ id: "activity-1" });

    await assignActivityToAllCourseGroups(teacherUser, "course-1", "activity-1", {
      contentPlacement: {
        titleSnapshot: "Week activity",
        isVisible: false
      }
    });

    expect(tx.activity.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          metadata: {
            allGroupsAssignment: expect.objectContaining({
              contentPlacement: expect.objectContaining({
                titleSnapshot: "Week activity",
                isVisible: false
              })
            })
          }
        }
      })
    );
    expect(tx.courseContentItem.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        courseId: "course-1",
        groupId: "group-1",
        parentId: null,
        kind: "activity",
        titleSnapshot: "Week activity",
        isVisible: false,
        activityId: "activity-1",
        courseGroupActivityId: "assignment-group-1"
      })
    });
  });

  it("keeps drag-and-drop course placement canonical when assignment settings are saved", async () => {
    mockPrisma.activity.findFirst.mockResolvedValue({
      id: "activity-1",
      courseId: "course-1",
      title: "Loop practice",
      metadata: {}
    });
    tx.courseGroup.findMany.mockResolvedValue([{ id: "group-1", activities: [] }]);
    tx.courseContentItem.findFirst
      .mockResolvedValueOnce({ id: "course-content-1", parentId: "current-folder", isVisible: true })
      .mockResolvedValueOnce({ id: "current-folder" })
      .mockResolvedValueOnce(null);
    tx.activity.findFirst.mockResolvedValue({ id: "activity-1" });

    await assignActivityToAllCourseGroups(teacherUser, "course-1", "activity-1", {
      contentPlacement: {
        parentId: "stale-folder",
        titleSnapshot: "Loop practice",
        isVisible: true
      }
    });

    expect(tx.activity.update).toHaveBeenCalledWith(expect.objectContaining({
      data: {
        metadata: {
          allGroupsAssignment: expect.objectContaining({
            contentPlacement: expect.objectContaining({ parentId: "current-folder" })
          })
        }
      }
    }));
    expect(tx.courseContentItem.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        parentId: "current-folder",
        courseGroupActivityId: "assignment-group-1"
      })
    });
  });

  it("persists General and group visibility through the canonical course content item", async () => {
    mockPrisma.activity.findFirst.mockResolvedValue({
      id: "activity-1",
      courseId: "course-1",
      title: "Loop practice",
      metadata: {},
      activityType: { key: "mcq" }
    });
    tx.courseGroup.findMany.mockResolvedValue([{ id: "group-1", activities: [] }]);
    tx.courseContentItem.findFirst
      .mockResolvedValueOnce({ id: "course-content-1", parentId: null, isVisible: true })
      .mockResolvedValueOnce(null);
    tx.activity.findFirst.mockResolvedValue({ id: "activity-1" });

    await assignActivityToAllCourseGroups(teacherUser, "course-1", "activity-1", {
      assessmentMode: "formative",
      contentPlacement: { parentId: null, isVisible: false },
      groupAssignments: [{
        groupId: "group-1",
        assigned: true,
        overrideFields: ["visibility"],
        contentPlacement: { parentId: null, isVisible: true }
      }]
    });

    expect(tx.courseContentItem.update).toHaveBeenCalledWith({
      where: { id: "course-content-1" },
      data: { isVisible: false }
    });
    expect(tx.courseGroupContentVisibilityOverride.upsert).toHaveBeenCalledWith({
      where: { groupId_contentItemId: { groupId: "group-1", contentItemId: "course-content-1" } },
      create: { groupId: "group-1", contentItemId: "course-content-1", isVisible: true },
      update: { isVisible: true }
    });
  });

  it("does not create activity content placement for a new group", async () => {
    tx.courseGroup.create.mockResolvedValue({ id: "group-1" });
    tx.activity.findMany.mockResolvedValue([
      {
        id: "activity-1",
        title: "Parsons warmup",
        metadata: {
          allGroupsAssignment: {
            enabled: true,
            assessmentMode: "formative",
            contentPlacement: {
              titleSnapshot: "Inherited warmup",
              isVisible: true,
              metadata: {}
            }
          }
        }
      }
    ]);

    await createCourseGroup(teacherUser, "course-1", { title: "Team A" });

    expect(tx.courseContentItem.create).not.toHaveBeenCalled();
  });

  it("removes the course-wide policy while leaving group assignments group-managed", async () => {
    mockPrisma.activity.findFirst.mockResolvedValue({
      id: "activity-1",
      courseId: "course-1",
      metadata: {
        allGroupsAssignment: { enabled: true },
        researchTags: []
      }
    });
    tx.activity.update.mockResolvedValue({ id: "activity-1" });
    tx.courseGroupActivity.findMany.mockResolvedValue([
      { id: "assignment-1", metadata: { assignmentScope: "course_all_groups", enablePerGroupSettings: false, note: "keep me" } },
      { id: "assignment-2", metadata: { note: "already local" } }
    ]);
    tx.courseGroupActivity.update.mockResolvedValue({ id: "assignment-1" });
    tx.activity.findFirst.mockResolvedValue({ id: "activity-1" });

    await expect(removeActivityFromAllCourseGroupsPolicy(teacherUser, "course-1", "activity-1")).resolves.toEqual({
      id: "activity-1"
    });

    expect(tx.activity.update).toHaveBeenCalledWith({
      where: { id: "activity-1" },
      data: {
        metadata: { researchTags: [] }
      }
    });
    expect(tx.courseGroupActivity.update).toHaveBeenCalledTimes(1);
    expect(tx.courseGroupActivity.update).toHaveBeenCalledWith({
      where: { id: "assignment-1" },
      data: {
        metadata: { note: "keep me" }
      }
    });
  });

  it("filters non-manager group lists to published groups where the user participates", async () => {
    authMocks.canManageCourse.mockResolvedValue(false);
    mockPrisma.courseGroup.findMany.mockResolvedValue([]);

    await listCourseGroups(studentUser, "course-1");

    expect(mockPrisma.courseGroup.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          courseId: "course-1",
          status: "published",
          participants: { some: { userId: "student-1" } }
        })
      })
    );
  });

  it("adds an existing student participant and ensures student role and course membership", async () => {
    mockPrisma.courseGroup.findFirst.mockResolvedValue({ id: "group-1", courseId: "course-1" });
    mockPrisma.user.findUnique.mockResolvedValue({ id: "student-1", email: "student@example.test", name: "Student One" });
    tx.courseGroupParticipant.create.mockResolvedValue({ id: "participant-1" });
    tx.role.findUnique.mockResolvedValue({ id: "role-student", key: "student" });

    await addGroupParticipant(teacherUser, "course-1", "group-1", {
      email: "Student@Example.Test",
      role: "student"
    });

    expect(tx.courseGroupParticipant.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          groupId: "group-1",
          userId: "student-1",
          role: "student",
          firstName: "Student",
          lastName: "One",
          email: "student@example.test"
        })
      })
    );
    expect(tx.userRole.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId_roleId: { userId: "student-1", roleId: "role-student" } }
      })
    );
    expect(tx.courseMembership.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { courseId_userId_role: { courseId: "course-1", userId: "student-1", role: "student" } }
      })
    );
  });

  it("creates and immediately links a verified student account with an assigned password", async () => {
    mockPrisma.courseGroup.findFirst.mockResolvedValue({ id: "group-1", courseId: "course-1" });
    mockPrisma.user.findUnique.mockResolvedValue(null);
    tx.courseGroupParticipant.findMany.mockResolvedValue([
      { role: "student", group: { courseId: "course-2" } }
    ]);
    tx.user.create.mockResolvedValue({ id: "student-1" });
    tx.courseGroupParticipant.create.mockResolvedValue({ id: "participant-1", userId: "student-1" });
    tx.role.findUnique.mockResolvedValue({ id: "role-student", key: "student" });

    await expect(addGroupParticipant(teacherUser, "course-1", "group-1", {
      email: "Anonymous-1@Example.Invalid",
      firstName: "Anonymous",
      lastName: "One",
      role: "student",
      assignedPassword: "Password-001"
    })).resolves.toMatchObject({ id: "participant-1", userId: "student-1" });

    expect(bcryptMocks.hash).toHaveBeenCalledWith("Password-001", 12);
    expect(tx.user.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        email: "anonymous-1@example.invalid",
        firstName: "Anonymous",
        lastName: "One",
        passwordHash: "assigned-password-hash",
        mustChangePassword: false,
        isActive: true,
        emailVerifiedAt: expect.any(Date)
      }),
      select: { id: true }
    });
    expect(tx.courseGroupParticipant.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ userId: "student-1", role: "student" }) })
    );
    expect(tx.courseGroupParticipant.updateMany).toHaveBeenCalledWith({
      where: { email: "anonymous-1@example.invalid", userId: null },
      data: { userId: "student-1" }
    });
    expect(tx.courseMembership.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { courseId_userId_role: { courseId: "course-1", userId: "student-1", role: "student" } }
      })
    );
    expect(tx.courseMembership.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { courseId_userId_role: { courseId: "course-2", userId: "student-1", role: "student" } }
      })
    );
  });

  it("links an existing ready account when its assigned password matches", async () => {
    mockPrisma.courseGroup.findFirst.mockResolvedValue({ id: "group-1", courseId: "course-1" });
    mockPrisma.user.findUnique.mockResolvedValue({
      id: "student-1",
      email: "student@example.test",
      name: "Student One",
      passwordHash: "existing-hash",
      isActive: true,
      mustChangePassword: false,
      emailVerifiedAt: new Date("2026-01-01T00:00:00.000Z")
    });
    tx.courseGroupParticipant.create.mockResolvedValue({ id: "participant-1", userId: "student-1" });
    tx.role.findUnique.mockResolvedValue({ id: "role-student", key: "student" });

    await expect(addGroupParticipant(teacherUser, "course-1", "group-1", {
      email: "student@example.test",
      role: "student",
      assignedPassword: "Password-001"
    })).resolves.toMatchObject({ id: "participant-1", userId: "student-1" });

    expect(bcryptMocks.compare).toHaveBeenCalledWith("Password-001", "existing-hash");
    expect(bcryptMocks.hash).not.toHaveBeenCalled();
    expect(tx.user.create).not.toHaveBeenCalled();
    expect(tx.courseGroupParticipant.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ userId: "student-1" }) })
    );
  });

  it("never overwrites an existing account when its assigned password does not match", async () => {
    mockPrisma.courseGroup.findFirst.mockResolvedValue({ id: "group-1", courseId: "course-1" });
    mockPrisma.user.findUnique.mockResolvedValue({
      id: "student-1",
      email: "student@example.test",
      name: "Student One",
      passwordHash: "existing-hash",
      isActive: true,
      mustChangePassword: false,
      emailVerifiedAt: new Date("2026-01-01T00:00:00.000Z")
    });
    bcryptMocks.compare.mockResolvedValue(false);

    await expect(addGroupParticipant(teacherUser, "course-1", "group-1", {
      email: "student@example.test",
      firstName: "Student",
      lastName: "One",
      role: "student",
      assignedPassword: "Password-001"
    })).rejects.toMatchObject({ status: 409, code: "GROUP_PARTICIPANT_ASSIGNED_PASSWORD_ACCOUNT_CONFLICT" });

    expect(bcryptMocks.compare).toHaveBeenCalledWith("Password-001", "existing-hash");
    expect(bcryptMocks.hash).not.toHaveBeenCalled();
    expect(mockPrisma.$transaction).not.toHaveBeenCalled();
  });

  it("rejects unavailable assigned activities for students", async () => {
    authMocks.canManageCourse.mockResolvedValue(false);
    mockPrisma.courseGroup.findFirst.mockResolvedValue({
      id: "group-1",
      courseId: "course-1",
      status: "published",
      availableFrom: null,
      availableUntil: null
    });
    mockPrisma.courseGroupParticipant.findFirst.mockResolvedValue({ id: "participant-1", userId: "student-1" });
    mockPrisma.courseGroupActivity.findFirst.mockResolvedValue({
      id: "assignment-1",
      groupId: "group-1",
      activityId: "activity-1",
      availableFrom: new Date(Date.now() + 60_000),
      availableUntil: null,
      activity: { id: "activity-1" }
    });

    await expect(getGroupAssignedActivity(studentUser, "course-1", "group-1", "activity-1")).rejects.toMatchObject({
      status: 403,
      code: "GROUP_ACTIVITY_NOT_AVAILABLE"
    });
  });

  it("enforces learner availability and visibility even when a manager opens Student view", async () => {
    mockPrisma.courseGroup.findFirst.mockResolvedValue({
      id: "group-1",
      courseId: "course-1",
      status: "draft",
      availableFrom: null,
      availableUntil: null
    });
    mockPrisma.courseGroupActivity.findFirst.mockResolvedValue({
      id: "assignment-1",
      groupId: "group-1",
      activityId: "activity-1",
      availableFrom: null,
      availableUntil: null,
      activity: { id: "activity-1" }
    });

    await expect(getGroupAssignedActivityForStudentPreview(teacherUser, "course-1", "group-1", "activity-1"))
      .rejects.toMatchObject({ status: 403, code: "GROUP_ACTIVITY_NOT_AVAILABLE" });
    expect(authMocks.assertCanPreviewGroupAsStudent).toHaveBeenCalledWith(teacherUser, "course-1", "group-1");

    mockPrisma.courseGroup.findFirst.mockResolvedValue({
      id: "group-1",
      courseId: "course-1",
      status: "published",
      availableFrom: null,
      availableUntil: null
    });
    mockPrisma.courseContentItem.findMany.mockResolvedValue([{
      id: "hidden-item",
      parentId: null,
      isVisible: false,
      groupId: "group-1",
      kind: "activity",
      activityId: "activity-1",
      courseGroupActivityId: "assignment-1"
    }]);
    await expect(getGroupAssignedActivityForStudentPreview(teacherUser, "course-1", "group-1", "activity-1"))
      .rejects.toMatchObject({ status: 403, code: "GROUP_ACTIVITY_HIDDEN" });
  });

  it("omits hidden assignments from student group details", async () => {
    authMocks.canManageCourse.mockResolvedValue(false);
    mockPrisma.courseGroup.findFirst
      .mockResolvedValueOnce({
        id: "group-1",
        courseId: "course-1",
        status: "published",
        availableFrom: null,
        availableUntil: null
      })
      .mockResolvedValueOnce({
        id: "group-1",
        courseId: "course-1",
        activities: [{ id: "visible-assignment", activity: { activityType: { key: "mcq", name: "MCQ", description: "" }, metadata: {} } }, { id: "hidden-assignment", activity: { activityType: { key: "mcq", name: "MCQ", description: "" }, metadata: {} } }],
        participants: [{ id: "participant-1", userId: "student-1" }],
        hiddenCourseMaterials: []
      })
      .mockResolvedValueOnce({ id: "group-1", courseId: "course-1", status: "published", availableFrom: null, availableUntil: null });
    mockPrisma.courseGroupParticipant.findFirst.mockResolvedValue({ id: "participant-1", userId: "student-1" });
    mockPrisma.courseContentItem.findMany.mockResolvedValue([
      {
        id: "visible-item",
        parentId: null,
        isVisible: true,
        groupId: "group-1",
        kind: "activity",
        activityId: "activity-1",
        courseGroupActivityId: "visible-assignment"
      },
      {
        id: "hidden-item",
        parentId: null,
        isVisible: false,
        groupId: "group-1",
        kind: "activity",
        activityId: "activity-2",
        courseGroupActivityId: "hidden-assignment"
      }
    ]);

    await expect(getCourseGroup(studentUser, "course-1", "group-1")).resolves.toMatchObject({
      activities: [{ id: "visible-assignment" }]
    });
  });

  it("rejects assigned activities hidden by their own content placement", async () => {
    authMocks.canManageCourse.mockResolvedValue(false);
    mockPrisma.courseGroup.findFirst
      .mockResolvedValueOnce({
        id: "group-1",
        courseId: "course-1",
        status: "published",
        availableFrom: null,
        availableUntil: null
      })
      .mockResolvedValueOnce({ id: "group-1", courseId: "course-1", status: "published", availableFrom: null, availableUntil: null });
    mockPrisma.courseGroupParticipant.findFirst.mockResolvedValue({ id: "participant-1", userId: "student-1" });
    mockPrisma.courseGroupActivity.findFirst.mockResolvedValue({
      id: "assignment-1",
      groupId: "group-1",
      activityId: "activity-1",
      availableFrom: null,
      availableUntil: null,
      activity: { id: "activity-1" }
    });
    mockPrisma.courseContentItem.findMany.mockResolvedValue([
      {
        id: "group-activity-1",
        parentId: null,
        isVisible: false,
        groupId: "group-1",
        kind: "activity",
        activityId: "activity-1",
        courseGroupActivityId: "assignment-1"
      }
    ]);

    await expect(getGroupAssignedActivity(studentUser, "course-1", "group-1", "activity-1")).rejects.toMatchObject({
      status: 403,
      code: "GROUP_ACTIVITY_HIDDEN"
    });
  });

  it("rejects assigned activities inherited from a hidden course folder", async () => {
    authMocks.canManageCourse.mockResolvedValue(false);
    mockPrisma.courseGroup.findFirst
      .mockResolvedValueOnce({
        id: "group-1",
        courseId: "course-1",
        status: "published",
        availableFrom: null,
        availableUntil: null
      })
      .mockResolvedValueOnce({ id: "group-1", courseId: "course-1", status: "published", availableFrom: null, availableUntil: null });
    mockPrisma.courseGroupParticipant.findFirst.mockResolvedValue({ id: "participant-1", userId: "student-1" });
    mockPrisma.courseGroupActivity.findFirst.mockResolvedValue({
      id: "assignment-1",
      groupId: "group-1",
      activityId: "activity-1",
      availableFrom: null,
      availableUntil: null,
      activity: { id: "activity-1" }
    });
    mockPrisma.courseContentItem.findMany.mockResolvedValue([
      {
        id: "hidden-folder",
        parentId: null,
        isVisible: false,
        groupId: null,
        kind: "folder",
        activityId: null,
        courseGroupActivityId: null
      },
      {
        id: "course-activity-1",
        parentId: "hidden-folder",
        isVisible: true,
        groupId: null,
        kind: "activity",
        activityId: "activity-1",
        courseGroupActivityId: null
      },
      {
        id: "group-activity-1",
        parentId: null,
        isVisible: true,
        groupId: "group-1",
        kind: "activity",
        activityId: "activity-1",
        courseGroupActivityId: "assignment-1"
      }
    ]);

    await expect(getGroupAssignedActivity(studentUser, "course-1", "group-1", "activity-1")).rejects.toMatchObject({
      status: 403,
      code: "GROUP_ACTIVITY_HIDDEN"
    });
  });

  it("rejects duplicate group activity assignments", async () => {
    mockPrisma.courseGroup.findFirst.mockResolvedValue({ id: "group-1", courseId: "course-1" });
    mockPrisma.activity.findFirst.mockResolvedValue({ id: "activity-1", courseId: "course-1" });
    mockPrisma.courseGroupActivity.findFirst.mockResolvedValue({ id: "assignment-1" });

    await expect(
      assignActivityToGroup(teacherUser, "course-1", "group-1", {
        activityId: "activity-1"
      })
    ).rejects.toMatchObject({ status: 400, code: "GROUP_ACTIVITY_EXISTS" });

    expect(mockPrisma.courseGroupActivity.create).not.toHaveBeenCalled();
  });

  it("rejects assigning an activity contained by a Test", async () => {
    mockPrisma.courseGroup.findFirst.mockResolvedValue({ id: "group-1", courseId: "course-1" });
    mockPrisma.activity.findFirst.mockResolvedValue(null);

    await expect(
      assignActivityToGroup(teacherUser, "course-1", "group-1", { activityId: "test-child-1" })
    ).rejects.toMatchObject({ status: 404 });

    expect(mockPrisma.activity.findFirst).toHaveBeenCalledWith({
      where: { id: "test-child-1", courseId: "course-1", testItem: null },
      include: { activityType: true, sebQuitPolicy: { select: { revision: true, individualLength: true, includeSymbols: true } } }
    });
    expect(mockPrisma.courseGroupActivity.create).not.toHaveBeenCalled();
  });

  it("rejects formative Test assignment", async () => {
    mockPrisma.courseGroup.findFirst.mockResolvedValue({ id: "group-1", courseId: "course-1" });
    mockPrisma.activity.findFirst.mockResolvedValue({
      id: "test-activity-1",
      courseId: "course-1",
      activityType: { key: "test" }
    });

    await expect(
      assignActivityToGroup(teacherUser, "course-1", "group-1", {
        activityId: "test-activity-1",
        metadata: { assessmentMode: "formative" }
      })
    ).rejects.toMatchObject({ status: 400, code: "TEST_SUMMATIVE_ONLY" });
  });

  it("rejects requiring Safe Exam Browser for a formative group assignment", async () => {
    mockPrisma.courseGroup.findFirst.mockResolvedValue({ id: "group-1", courseId: "course-1" });
    mockPrisma.activity.findFirst.mockResolvedValue({
      id: "activity-1",
      courseId: "course-1",
      activityType: { key: "mcq" }
    });

    await expect(
      assignActivityToGroup(teacherUser, "course-1", "group-1", {
        activityId: "activity-1",
        metadata: { assessmentMode: "formative", requireSafeExamBrowser: true }
      })
    ).rejects.toMatchObject({ status: 400, code: "SAFE_EXAM_BROWSER_SUMMATIVE_ONLY" });
  });

  it("assigns a Test as one summative group activity with one gradebook item", async () => {
    mockPrisma.courseGroup.findFirst.mockResolvedValue({ id: "group-1", courseId: "course-1" });
    mockPrisma.activity.findFirst.mockResolvedValue({
      id: "test-activity-1",
      courseId: "course-1",
      title: "Midterm",
      metadata: { allGroupsAssignment: { timeLimitMinutes: 60 } },
      activityType: { key: "test" }
    });
    mockPrisma.courseGroupActivity.findFirst.mockResolvedValue(null);

    await assignActivityToGroup(teacherUser, "course-1", "group-1", {
      activityId: "test-activity-1",
      metadata: { assessmentMode: "summative" },
      gradebookSettings: { pointsPossible: 40 },
      contentPlacement: { isVisible: true }
    });

    expect(tx.courseGroupActivity.create).toHaveBeenCalledTimes(1);
    expect(tx.courseGroupActivity.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        activityId: "test-activity-1",
        groupId: "group-1",
        metadata: { assessmentMode: "summative", timeLimitMinutes: 60 }
      })
    }));
    expect(tx.gradebookItem.upsert).toHaveBeenCalledTimes(1);
    expect(tx.gradebookItem.upsert).toHaveBeenCalledWith(expect.objectContaining({
      create: expect.objectContaining({
        activityId: "test-activity-1",
        groupActivityId: "assignment-created",
        pointsPossible: 40
      })
    }));
    expect(tx.courseContentItem.create).toHaveBeenCalledTimes(1);
  });

  it("creates a gradebook item when assigning an activity to a group", async () => {
    mockPrisma.courseGroup.findFirst.mockResolvedValue({ id: "group-1", courseId: "course-1" });
    mockPrisma.activity.findFirst.mockResolvedValue({ id: "activity-1", courseId: "course-1", title: "Trace loops" });
    mockPrisma.courseGroupActivity.findFirst.mockResolvedValue(null);

    await assignActivityToGroup(teacherUser, "course-1", "group-1", {
      activityId: "activity-1"
    });

    expect(tx.courseGroupActivity.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          groupId: "group-1",
          activityId: "activity-1"
        })
      })
    );
    expect(tx.gradebookItem.upsert).toHaveBeenCalledWith({
      where: { groupActivityId: "assignment-created" },
      update: {},
      create: {
        courseId: "course-1",
        groupId: "group-1",
        groupActivityId: "assignment-created",
        activityId: "activity-1",
        titleSnapshot: "Trace loops"
      }
    });
    expect(tx.courseContentItem.create).toHaveBeenCalledWith({
      data: {
        courseId: "course-1",
        groupId: "group-1",
        parentId: null,
        kind: "activity",
        titleSnapshot: "Trace loops",
        position: 0,
        isVisible: true,
        activityId: "activity-1",
        courseGroupActivityId: "assignment-created",
        metadata: {}
      }
    });
  });

  it("creates group content placement when assigning an activity to a group", async () => {
    mockPrisma.courseGroup.findFirst.mockResolvedValue({ id: "group-1", courseId: "course-1" });
    mockPrisma.activity.findFirst.mockResolvedValue({ id: "activity-1", courseId: "course-1", title: "Trace loops" });
    mockPrisma.courseGroupActivity.findFirst.mockResolvedValue(null);
    tx.courseContentItem.findFirst.mockResolvedValueOnce({ id: "folder-1" }).mockResolvedValueOnce(null);

    await assignActivityToGroup(teacherUser, "course-1", "group-1", {
      activityId: "activity-1",
      contentPlacement: {
        parentId: "folder-1",
        isVisible: false
      }
    });

    expect(tx.courseContentItem.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        courseId: "course-1",
        groupId: "group-1",
        parentId: "folder-1",
        kind: "activity",
        titleSnapshot: "Trace loops",
        isVisible: false,
        activityId: "activity-1",
        courseGroupActivityId: "assignment-created"
      })
    });
  });

  it("applies gradebook policy settings when assigning a summative group activity", async () => {
    mockPrisma.courseGroup.findFirst.mockResolvedValue({ id: "group-1", courseId: "course-1" });
    mockPrisma.activity.findFirst.mockResolvedValue({ id: "activity-1", courseId: "course-1", title: "Trace loops" });
    mockPrisma.courseGroupActivity.findFirst.mockResolvedValue(null);

    await assignActivityToGroup(teacherUser, "course-1", "group-1", {
      activityId: "activity-1",
      metadata: { assessmentMode: "summative" },
      gradebookSettings: {
        pointsPossible: 25,
        gradingMode: "pass_fail",
        passThresholdPoints: 18,
        passThresholdOutOf: 25,
        attemptLimitMode: "max_attempts",
        maxAttempts: 3,
        gradeStrategy: "best"
      }
    });

    expect(tx.gradebookItem.upsert).toHaveBeenCalledWith({
      where: { groupActivityId: "assignment-created" },
      update: expect.objectContaining({
        pointsPossible: 25,
        gradingMode: "pass_fail",
        passThresholdPoints: 18,
        passThresholdOutOf: 25,
        attemptLimitMode: "max_attempts",
        maxAttempts: 3,
        gradeStrategy: "best"
      }),
      create: expect.objectContaining({
        courseId: "course-1",
        groupId: "group-1",
        groupActivityId: "assignment-created",
        activityId: "activity-1",
        titleSnapshot: "Trace loops",
        pointsPossible: 25,
        gradingMode: "pass_fail",
        maxAttempts: 3
      })
    });
  });

  it("rejects changing an assigned Test to formative", async () => {
    mockPrisma.courseGroup.findFirst.mockResolvedValue({ id: "group-1", courseId: "course-1" });
    mockPrisma.courseGroupActivity.findFirst.mockResolvedValue({
      id: "assignment-1",
      groupId: "group-1",
      metadata: { assessmentMode: "summative" },
      activity: { activityType: { key: "test" } }
    });

    await expect(
      updateGroupActivityAssignment(teacherUser, "course-1", "group-1", "assignment-1", {
        metadata: { assessmentMode: "formative" }
      })
    ).rejects.toMatchObject({ status: 400, code: "TEST_SUMMATIVE_ONLY" });

    expect(mockPrisma.courseGroupActivity.update).not.toHaveBeenCalled();
  });

  it("requires explicit confirmation before converting summative attempts and grades to formative AI", async () => {
    mockPrisma.courseGroup.findFirst.mockResolvedValue({ id: "group-1", courseId: "course-1" });
    mockPrisma.courseGroupActivity.findFirst.mockResolvedValue({
      id: "assignment-1",
      groupId: "group-1",
      metadata: { assessmentMode: "summative" },
      activity: { activityType: { key: "mcq" } }
    });

    await expect(
      updateGroupActivityAssignment(teacherUser, "course-1", "group-1", "assignment-1", {
        metadata: { assessmentMode: "formative_ai" }
      })
    ).rejects.toMatchObject({ status: 409, code: "ASSESSMENT_MODE_CONVERSION_CONFIRMATION_REQUIRED" });

    expect(tx.activityAttempt.updateMany).not.toHaveBeenCalled();
    expect(tx.grade.updateMany).not.toHaveBeenCalled();
    expect(mockPrisma.courseGroupActivity.update).not.toHaveBeenCalled();
  });

  it("converts summative attempts, withdraws grades, and records the confirmed mode change", async () => {
    mockPrisma.courseGroup.findFirst.mockResolvedValue({ id: "group-1", courseId: "course-1" });
    mockPrisma.courseGroupActivity.findFirst.mockResolvedValue({
      id: "assignment-1",
      groupId: "group-1",
      metadata: { assessmentMode: "summative" },
      activity: { activityType: { key: "mcq" } }
    });
    tx.gradebookItem.findUnique.mockResolvedValue({
      id: "gradebook-item-1",
      group: { participants: [{ id: "participant-1" }] },
      attempts: [{ id: "attempt-1", participantId: "participant-1", assessmentMode: "summative" }],
      grades: [{
        id: "grade-1",
        participantId: "participant-1",
        selectedAttemptId: "attempt-1",
        normalizedScore: 8,
        normalizedMaxScore: 10,
        isActive: true
      }]
    });
    mockPrisma.courseGroupActivity.update.mockResolvedValue({ id: "assignment-1" });

    await updateGroupActivityAssignment(teacherUser, "course-1", "group-1", "assignment-1", {
      metadata: { assessmentMode: "formative" },
      confirmSummativeToFormative: true
    });

    expect(tx.activityAttempt.updateMany).toHaveBeenCalledWith({
      where: { groupActivityId: "assignment-1", assessmentMode: "summative" },
      data: { assessmentMode: "formative" }
    });
    expect(tx.grade.updateMany).toHaveBeenCalledWith({
      where: { gradebookItemId: "gradebook-item-1", isActive: true },
      data: { isActive: false }
    });
    expect(tx.gradebookItem.update).toHaveBeenCalledWith({
      where: { id: "gradebook-item-1" },
      data: { gradesReleased: false }
    });
    expect(tx.gradeEvent.createMany).toHaveBeenCalledWith({
      data: [expect.objectContaining({
        eventType: "assessment_mode_changed",
        gradeId: "grade-1",
        participantId: "participant-1",
        previousValue: expect.objectContaining({ assessmentMode: "summative", activeGrade: true }),
        nextValue: expect.objectContaining({ assessmentMode: "formative", activeGrade: false, convertedAttemptCount: 1 })
      })]
    });
  });

  it("keeps formative attempts formative when an activity becomes summative", async () => {
    mockPrisma.courseGroup.findFirst.mockResolvedValue({ id: "group-1", courseId: "course-1" });
    mockPrisma.courseGroupActivity.findFirst.mockResolvedValue({
      id: "assignment-1",
      groupId: "group-1",
      metadata: { assessmentMode: "formative" },
      activity: { activityType: { key: "mcq" } }
    });
    tx.gradebookItem.findUnique.mockResolvedValue({
      id: "gradebook-item-1",
      group: { participants: [{ id: "participant-1" }] },
      attempts: [{ id: "attempt-1", participantId: "participant-1", assessmentMode: "formative" }],
      grades: []
    });
    mockPrisma.courseGroupActivity.update.mockResolvedValue({ id: "assignment-1" });

    await updateGroupActivityAssignment(teacherUser, "course-1", "group-1", "assignment-1", {
      metadata: { assessmentMode: "summative" }
    });

    expect(tx.activityAttempt.updateMany).not.toHaveBeenCalled();
    expect(tx.grade.updateMany).not.toHaveBeenCalled();
    expect(tx.gradeEvent.createMany).toHaveBeenCalledWith({
      data: [expect.objectContaining({
        eventType: "assessment_mode_changed",
        previousValue: expect.objectContaining({ assessmentMode: "formative" }),
        nextValue: expect.objectContaining({ assessmentMode: "summative", convertedAttemptCount: 0 })
      })]
    });
  });

  it("allows course-wide group assignments to be reordered inside a group", async () => {
    mockPrisma.courseGroup.findFirst.mockResolvedValue({ id: "group-1", courseId: "course-1" });
    mockPrisma.courseGroupActivity.findFirst.mockResolvedValue({
      id: "assignment-1",
      groupId: "group-1",
      metadata: { assignmentScope: "course_all_groups" }
    });
    mockPrisma.courseGroupActivity.update.mockResolvedValue({ id: "assignment-1", position: 2 });

    await expect(updateGroupActivityAssignment(teacherUser, "course-1", "group-1", "assignment-1", { position: 2 })).resolves.toEqual({
      id: "assignment-1",
      position: 2
    });
  });

  it("allows course-wide group assignment availability to be edited inside a group", async () => {
    mockPrisma.courseGroup.findFirst.mockResolvedValue({ id: "group-1", courseId: "course-1" });
    mockPrisma.courseGroupActivity.findFirst.mockResolvedValue({
      id: "assignment-1",
      groupId: "group-1",
      metadata: { assignmentScope: "course_all_groups" }
    });
    mockPrisma.courseGroupActivity.update.mockResolvedValue({ id: "assignment-1" });

    await expect(
      updateGroupActivityAssignment(teacherUser, "course-1", "group-1", "assignment-1", {
        availableFrom: "2026-05-18T13:00:00.000Z",
        availableUntil: "2026-05-19T13:00:00.000Z"
      })
    ).resolves.toEqual({ id: "assignment-1" });
  });

  it("blocks course-wide group assignment availability edits when per-group settings are disabled", async () => {
    mockPrisma.courseGroup.findFirst.mockResolvedValue({ id: "group-1", courseId: "course-1" });
    mockPrisma.courseGroupActivity.findFirst.mockResolvedValue({
      id: "assignment-1",
      groupId: "group-1",
      metadata: { assignmentScope: "course_all_groups", enablePerGroupSettings: false }
    });

    await expect(
      updateGroupActivityAssignment(teacherUser, "course-1", "group-1", "assignment-1", {
        availableFrom: "2026-05-18T13:00:00.000Z"
      })
    ).rejects.toMatchObject({ status: 400, code: "COURSE_WIDE_GROUP_ACTIVITY_LOCKED" });
  });

  it("blocks local metadata edits for course-wide group assignments", async () => {
    mockPrisma.courseGroup.findFirst.mockResolvedValue({ id: "group-1", courseId: "course-1" });
    mockPrisma.courseGroupActivity.findFirst.mockResolvedValue({
      id: "assignment-1",
      groupId: "group-1",
      metadata: { assignmentScope: "course_all_groups" }
    });

    await expect(
      updateGroupActivityAssignment(teacherUser, "course-1", "group-1", "assignment-1", {
        metadata: { assignmentScope: "local" }
      })
    ).rejects.toMatchObject({ status: 400, code: "COURSE_WIDE_GROUP_ACTIVITY_LOCKED" });
  });

  it("creates group material only when the parent is an existing folder in the group", async () => {
    mockPrisma.courseGroup.findFirst.mockResolvedValue({ id: "group-1", courseId: "course-1" });
    mockPrisma.courseGroupMaterial.findFirst.mockResolvedValueOnce({ id: "folder-1", groupId: "group-1", kind: "folder" });
    mockPrisma.courseGroupMaterial.create.mockResolvedValue({ id: "material-1" });

    await createGroupMaterial(teacherUser, "course-1", "group-1", {
      title: "Notes",
      kind: "file",
      parentId: "folder-1",
      fileName: "notes.pdf",
      mimeType: "application/pdf",
      sizeBytes: 123,
      storagePath: "course-1/groups/group-1/notes.pdf"
    });

    expect(mockPrisma.courseGroupMaterial.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          groupId: "group-1",
          parentId: "folder-1",
          createdById: "teacher-1"
        })
      })
    );
  });

  it("hides course materials for a group with a scoped upsert", async () => {
    mockPrisma.courseGroup.findFirst.mockResolvedValue({ id: "group-1", courseId: "course-1" });
    mockPrisma.courseMaterial.findFirst.mockResolvedValue({ id: "material-1", courseId: "course-1" });

    await expect(hideCourseMaterialForGroup(teacherUser, "course-1", "group-1", "material-1")).resolves.toEqual({ ok: true });

    expect(mockPrisma.courseGroupHiddenCourseMaterial.upsert).toHaveBeenCalledWith({
      where: {
        groupId_courseMaterialId: {
          groupId: "group-1",
          courseMaterialId: "material-1"
        }
      },
      update: {},
      create: {
        groupId: "group-1",
        courseMaterialId: "material-1"
      }
    });
  });

  it("blocks student downloads of course materials hidden through a parent folder", async () => {
    authMocks.canManageCourse.mockResolvedValue(false);
    mockPrisma.courseGroup.findFirst.mockResolvedValue({
      id: "group-1",
      courseId: "course-1",
      status: "published",
      availableFrom: null,
      availableUntil: null
    });
    mockPrisma.courseGroupParticipant.findFirst.mockResolvedValue({ id: "participant-1", userId: "student-1" });
    mockPrisma.courseMaterial.findFirst
      .mockResolvedValueOnce({ id: "material-1", courseId: "course-1" })
      .mockResolvedValueOnce({ id: "material-1", courseId: "course-1", kind: "file", parentId: "folder-1" });
    mockPrisma.courseGroupHiddenCourseMaterial.findMany.mockResolvedValue([{ courseMaterialId: "folder-1" }]);
    mockPrisma.courseMaterial.findMany.mockResolvedValue([
      { id: "folder-1", parentId: null },
      { id: "material-1", parentId: "folder-1" }
    ]);

    await expect(getCourseMaterialForGroupDownload(studentUser, "course-1", "group-1", "material-1")).rejects.toMatchObject({
      status: 404,
      code: "NOT_FOUND"
    });
  });
});
