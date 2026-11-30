import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CurrentUser } from "@cognelo/contracts";

vi.mock("./media-assets", () => ({ reconcileMediaAssetReferences: vi.fn() }));

const tx = vi.hoisted(() => ({
  activity: { create: vi.fn(), update: vi.fn(), deleteMany: vi.fn(), delete: vi.fn() },
  test: { create: vi.fn(), update: vi.fn(), findUniqueOrThrow: vi.fn() },
  testItem: { create: vi.fn() },
  courseContentItem: { count: vi.fn(), create: vi.fn(), findFirst: vi.fn(), updateMany: vi.fn() }
}));

const db = vi.hoisted(() => ({
  $transaction: vi.fn(async (handler: (transaction: typeof tx) => unknown) => handler(tx)),
  activityType: { findUnique: vi.fn() },
  test: { findFirst: vi.fn(), findUniqueOrThrow: vi.fn() },
  testItem: { create: vi.fn(), findFirst: vi.fn(), update: vi.fn() },
  activity: { delete: vi.fn() },
  activityVersion: { findFirst: vi.fn() },
  bankActivity: { findUnique: vi.fn() },
  activityAttempt: { count: vi.fn() }
}));

const authorization = vi.hoisted(() => ({ assertCanManageCourse: vi.fn(), assertCanViewCourse: vi.fn() }));
const plugins = vi.hoisted(() => ({ ensureCoreActivityTypes: vi.fn() }));
const activities = vi.hoisted(() => ({ createActivity: vi.fn() }));

vi.mock("@cognelo/db", () => ({ prisma: db, Prisma: {} }));
vi.mock("./activity-authoring-live", () => ({ withActivityAuthoringChange: vi.fn(async (_user, _course, _activity, _input, mutate) => mutate({ ...tx, testItem: db.testItem })) }));
vi.mock("./authorization", () => authorization);
vi.mock("./plugins", () => plugins);
vi.mock("./activities", () => activities);
vi.mock("@cognelo/activity-sdk", () => ({
  getActivityProviderForActivityType: vi.fn(() => ({ kind: "plugin", key: "mcq" }))
}));

const { createTest, createTestItem, deleteTest, duplicateTest, updateTestItem } = await import("./tests");

const teacher: CurrentUser = {
  id: "teacher-1",
  email: "teacher@example.test",
  name: null,
  firstName: null,
  lastName: null,
  roles: ["teacher"]
};

describe("Test authoring services", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    db.$transaction.mockImplementation(async (handler: (transaction: typeof tx) => unknown) => handler(tx));
    tx.test.findUniqueOrThrow.mockResolvedValue({ settings: {}, items: [] });
    tx.courseContentItem.count.mockResolvedValue(0);
    db.activityAttempt.count.mockResolvedValue(0);
  });

  it("creates a core Test shell and normalized Test row", async () => {
    db.activityType.findUnique.mockResolvedValue({ id: "type-test", key: "test", providerKind: "core", isEnabled: true });
    tx.activity.create.mockResolvedValue({ id: "activity-test", title: "Midterm" });
    tx.test.create.mockResolvedValue({ id: "test-1" });
    tx.test.findUniqueOrThrow.mockResolvedValue({ id: "test-1", activityId: "activity-test", items: [] });

    await createTest(teacher, "course-1", {
      title: "Midterm",
      settings: { timeLimitMinutes: 75 },
      contentPlacement: { isVisible: true }
    });

    expect(plugins.ensureCoreActivityTypes).toHaveBeenCalled();
    expect(tx.activity.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        activityTypeId: "type-test",
        courseId: "course-1",
        title: "Midterm",
        createdById: "teacher-1",
        metadata: expect.objectContaining({
          allGroupsAssignment: expect.objectContaining({ timeLimitMinutes: 75 })
        })
      })
    });
    expect(tx.test.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ courseId: "course-1", activityId: "activity-test", settings: expect.objectContaining({ navigationMode: "free" }) })
    });
    expect(tx.courseContentItem.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ activityId: "activity-test", kind: "activity", titleSnapshot: "Midterm", isVisible: true })
    });
  });

  it("requires explicit confirmation before deleting a Test with recorded attempts", async () => {
    db.test.findFirst.mockResolvedValue({ id: "test-1", items: [] });
    db.activityAttempt.count.mockResolvedValue(2);

    await expect(deleteTest(teacher, "course-1", "activity-test")).rejects.toMatchObject({
      status: 409,
      code: "ACTIVITY_RECORDED_ATTEMPTS_CONFIRMATION_REQUIRED",
      details: { activityId: "activity-test", recordedAttemptCount: 2 }
    });
    expect(tx.activity.delete).not.toHaveBeenCalled();

    await expect(deleteTest(teacher, "course-1", "activity-test", {
      confirmRecordedAttempts: true
    })).resolves.toEqual({ ok: true });
    expect(tx.activity.delete).toHaveBeenCalledWith({ where: { id: "activity-test" } });
  });

  it("creates a contained local plugin activity as a Test item", async () => {
    db.test.findFirst.mockResolvedValue({ id: "test-1", _count: { items: 2 } });
    activities.createActivity.mockResolvedValue({
      id: "child-1",
      title: "Question set",
      activityType: { key: "mcq", name: "Multiple choice", description: "" }
    });
    db.testItem.create.mockResolvedValue({ id: "item-1", activityId: "child-1" });

    await createTestItem(teacher, "course-1", "test-activity-1", {
      source: "local",
      activityTypeKey: "mcq",
      title: "Question set"
    });

    expect(activities.createActivity).toHaveBeenCalledWith(teacher, "course-1", expect.objectContaining({
      activityTypeKey: "mcq",
      title: "Question set",
      position: 2
    }));
    expect(db.testItem.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ testId: "test-1", activityId: "child-1", position: 2 })
    }));
  });

  it("allows audited Test item changes after the first student attempt starts", async () => {
    db.activityAttempt.count.mockResolvedValue(1);
    db.testItem.findFirst.mockResolvedValue({ id: "item-1" });
    db.testItem.update.mockResolvedValue({ id: "item-1", pointsPossible: 20 });
    await expect(updateTestItem(teacher, "course-1", "test-activity-1", "item-1", { pointsPossible: 20 }))
      .resolves.toMatchObject({ pointsPossible: 20 });
  });

  it("duplicates the shell and every contained activity as an editable draft", async () => {
    db.test.findFirst.mockResolvedValue({
      id: "test-1",
      settings: { allowResume: true, timeLimitMinutes: 90, layout: [
        { kind: "material", id: "intro", title: "Read first", contentTypeKey: "text", metadata: { body: "Instructions" } },
        { kind: "question", testItemId: "item-1" }, { kind: "pageBreak" }
      ] },
      activity: {
        id: "test-activity-1",
        activityTypeId: "type-test",
        title: "Midterm",
        description: "Instructions",
        config: {},
        metadata: { coreActivity: "test" },
        position: 2
      },
      items: [{
        id: "item-1",
        activityId: "child-1",
        position: 0,
        pointsPossible: 5,
        isRequired: true,
        metadata: {},
        activity: {
          id: "child-1",
          bankActivityId: null,
          activityVersionId: null,
          activityTypeId: "type-mcq",
          title: "Question",
          description: "",
          config: { source: "question" },
          metadata: {},
          position: 0
        }
      }]
    });
    tx.activity.create
      .mockResolvedValueOnce({ id: "test-copy" })
      .mockResolvedValueOnce({
        id: "child-copy",
        bankActivityId: null,
        activityVersionId: null,
        title: "Question",
        description: "",
        lifecycle: "draft",
        config: { source: "question" },
        metadata: {},
        activityType: { key: "mcq", name: "MCQ", description: "" }
      });
    tx.testItem.create.mockResolvedValue({ id: "copied-item" });
    tx.test.create.mockResolvedValue({ id: "test-copy-row" });
    tx.test.findUniqueOrThrow.mockResolvedValue({ id: "test-copy-row", activityId: "test-copy", items: [] });

    const result = await duplicateTest(teacher, "course-1", "test-activity-1", {});

    expect(tx.activity.create).toHaveBeenNthCalledWith(1, {
      data: expect.objectContaining({
        title: "Midterm (copy)",
        lifecycle: "draft",
        metadata: expect.objectContaining({
          allGroupsAssignment: expect.objectContaining({ timeLimitMinutes: 90 })
        })
      })
    });
    expect(tx.activity.create).toHaveBeenNthCalledWith(2, expect.objectContaining({ data: expect.objectContaining({ title: "Question", lifecycle: "draft" }) }));
    expect(tx.testItem.create).toHaveBeenCalledWith({ data: expect.objectContaining({ testId: "test-copy-row", activityId: "child-copy" }) });
    expect(tx.test.update).toHaveBeenCalledWith({ where: { id: "test-copy-row" }, data: {
      settings: expect.objectContaining({ layout: [
        expect.objectContaining({ id: "intro" }), { kind: "question", testItemId: "copied-item" }, { kind: "pageBreak" }
      ] })
    } });
    expect(result.activityCopies).toEqual([expect.objectContaining({ sourceActivityId: "child-1" })]);
  });
});

it("denies Test authoring reads before querying test contents", async () => {
  const { getTestByActivityId } = await import("./tests");
  authorization.assertCanManageCourse.mockRejectedValueOnce({ status: 403 });
  db.test.findFirst.mockClear();
  await expect(getTestByActivityId({ ...teacher, roles: ["student"] }, "course-1", "activity-test")).rejects.toMatchObject({ status: 403 });
  expect(db.test.findFirst).not.toHaveBeenCalled();
});
