import { withActivityAuthoringChange } from "./activity-authoring-live";
import { getActivityProviderForActivityType } from "@cognelo/activity-sdk";
import { TestCreateSchema, TestDuplicateSchema, TestItemCreateSchema, TestItemUpdateSchema, TestUpdateSchema } from "@cognelo/contracts";
import type { CurrentUser } from "@cognelo/contracts";
import { Prisma, prisma } from "@cognelo/db";
import { createActivity } from "./activities";
import { assertCanManageCourse } from "./authorization";
import { AppError, notFound } from "./errors";
import { ensureCoreActivityTypes } from "./plugins";
import { reconcileMediaAssetReferences } from "./media-assets";
import { getTestLayout, moveTestLayoutQuestion, prepareTestLayoutSettings, remapTestLayoutSettings, testLayoutQuestionIds, withNormalizedTestLayout } from "./test-layout";
import { withCourseActivityTimeLimitDefault } from "./activity-assignment-policy";

const testInclude = {
  activity: { include: { activityType: true, activityVersion: { select: { id: true, versionNumber: true } } } },
  items: {
    where: { removedAt: null },
    include: {
      activity: { include: { activityType: true, activityVersion: { select: { id: true, versionNumber: true } } } }
    },
    orderBy: [{ position: "asc" as const }, { createdAt: "asc" as const }]
  }
};

export async function createTest(user: CurrentUser, courseId: string, input: unknown) {
  await assertCanManageCourse(user, courseId);
  const data = TestCreateSchema.parse(input);
  await ensureCoreActivityTypes();
  const activityType = await prisma.activityType.findUnique({ where: { key: "test" } });
  if (!activityType || activityType.providerKind !== "core" || !activityType.isEnabled) {
    throw new AppError(409, "TEST_ACTIVITY_TYPE_MISSING", "The core Test activity type is not available.");
  }

  return prisma.$transaction(async (tx) => {
    const activity = await tx.activity.create({
      data: {
        courseId,
        activityTypeId: activityType.id,
        title: data.title,
        description: data.description,
        lifecycle: data.lifecycle,
        config: {},
        metadata: withCourseActivityTimeLimitDefault(
          { coreActivity: "test" },
          data.settings.timeLimitMinutes
        ) as Prisma.InputJsonValue,
        position: data.position,
        createdById: user.id
      }
    });
    await reconcileMediaAssetReferences(tx, { activityId: activity.id }, {
      description: activity.description,
      config: activity.config
    }, { actorId: user.id });
    const test = await tx.test.create({
      data: {
        courseId,
        activityId: activity.id,
        settings: data.settings as Prisma.InputJsonValue
      }
    });

    if (data.contentPlacement) {
      await createTestContentItem(tx, {
        courseId,
        activityId: activity.id,
        title: activity.title,
        placement: data.contentPlacement
      });
    }

    return tx.test.findUniqueOrThrow({ where: { id: test.id }, include: testInclude });
  });
}

export async function getTestByActivityId(user: CurrentUser, courseId: string, activityId: string) {
  await assertCanManageCourse(user, courseId);
  const test = await prisma.test.findFirst({ where: { courseId, activityId }, include: testInclude });
  if (!test) {
    throw notFound("Test");
  }
  return withNormalizedTestLayout(test);
}

export async function duplicateTest(user: CurrentUser, courseId: string, activityId: string, input: unknown) {
  await assertCanManageCourse(user, courseId);
  const data = TestDuplicateSchema.parse(input);
  const source = await prisma.test.findFirst({ where: { courseId, activityId }, include: testInclude });
  if (!source) throw notFound("Test");
  const sourceContentItem = data.contentItemId
    ? await prisma.courseContentItem.findFirst({
        where: { id: data.contentItemId, courseId, groupId: null, activityId },
        select: { parentId: true, isVisible: true, metadata: true }
      })
    : null;
  if (data.contentItemId && !sourceContentItem) throw notFound("Course content item");
  const contentPosition = sourceContentItem
    ? await prisma.courseContentItem.count({ where: { courseId, groupId: null, parentId: sourceContentItem.parentId } })
    : null;
  return prisma.$transaction(async (tx) => {
    const shell = await tx.activity.create({
      data: {
        courseId,
        bankActivityId: source.activity.bankActivityId,
        activityVersionId: source.activity.activityVersionId,
        activityTypeId: source.activity.activityTypeId,
        title: data.title ?? `${source.activity.title} (copy)`,
        description: source.activity.description,
        lifecycle: "draft",
        config: source.activity.config as Prisma.InputJsonValue,
        metadata: withCourseActivityTimeLimitDefault(
          withoutAssignmentPolicy(source.activity.metadata),
          asRecord(source.settings).timeLimitMinutes as number | null | undefined
        ) as Prisma.InputJsonValue,
        position: source.activity.position + 1,
        createdById: user.id
      }
    });
    await reconcileMediaAssetReferences(tx, { activityId: shell.id }, {
      description: shell.description,
      config: shell.config
    }, { trustedCopy: true });
    const duplicated = await tx.test.create({
      data: { courseId, activityId: shell.id, settings: source.settings as Prisma.InputJsonValue }
    });
    if (sourceContentItem && contentPosition !== null) {
      await tx.courseContentItem.create({
        data: {
          courseId,
          parentId: sourceContentItem.parentId,
          kind: "activity",
          titleSnapshot: shell.title,
          position: contentPosition,
          isVisible: sourceContentItem.isVisible,
          activityId: shell.id,
          metadata: sourceContentItem.metadata as Prisma.InputJsonValue
        }
      });
    }
    const activityCopies = [];
    const itemIds = new Map<string, string>();
    for (const sourceItem of source.items) {
      const child = await tx.activity.create({
        data: {
          courseId,
          bankActivityId: sourceItem.activity.bankActivityId,
          activityVersionId: sourceItem.activity.activityVersionId,
          activityTypeId: sourceItem.activity.activityTypeId,
          title: sourceItem.activity.title,
          description: sourceItem.activity.description,
          lifecycle: "draft",
          config: sourceItem.activity.config as Prisma.InputJsonValue,
          metadata: sourceItem.activity.metadata as Prisma.InputJsonValue,
          position: sourceItem.activity.position,
          createdById: user.id
        },
        include: { activityType: true }
      });
      await reconcileMediaAssetReferences(tx, { activityId: child.id }, {
        description: child.description,
        config: child.config
      }, { trustedCopy: true });
      const copiedItem = await tx.testItem.create({
        data: {
          testId: duplicated.id,
          activityId: child.id,
          position: sourceItem.position,
          pointsPossible: sourceItem.pointsPossible,
          isRequired: sourceItem.isRequired,
          metadata: sourceItem.metadata as Prisma.InputJsonValue
        }
      });
      itemIds.set(sourceItem.id, copiedItem.id);
      activityCopies.push({ sourceActivityId: sourceItem.activityId, activity: child });
    }
    if (Array.isArray(asRecord(source.settings).layout)) {
      const settings = remapTestLayoutSettings(source.settings, itemIds);
      await tx.test.update({ where: { id: duplicated.id }, data: { settings: settings as Prisma.InputJsonValue } });
      await reconcileMediaAssetReferences(tx, { activityId: shell.id }, {
        description: shell.description, config: shell.config, testLayout: settings.layout
      }, { trustedCopy: true });
    }
    return {
      test: await tx.test.findUniqueOrThrow({ where: { id: duplicated.id }, include: testInclude }),
      activityCopies
    };
  });
}

function withoutAssignmentPolicy(value: unknown) {
  const metadata = asRecord(value);
  const { allGroupsAssignment: _assignment, ...preserved } = metadata;
  return preserved;
}

export async function updateTest(user: CurrentUser, courseId: string, activityId: string, input: unknown) {
  await assertCanManageCourse(user, courseId);
  const data = TestUpdateSchema.parse(input);
  return withActivityAuthoringChange(user, courseId, activityId, data, async (tx) => {
    const current = await tx.test.findFirst({ where: { courseId, activityId }, include: testInclude });
    if (!current) throw notFound("Test");
    const questionIds = current.items.map(item => item.id);
    const settings = data.settings && await prepareTestLayoutSettings(user, { courseId, activityId }, current.settings,
      data.settings, questionIds, data.expectedLayout);
    let activity = current.activity;
    if (data.title !== undefined || data.description !== undefined || data.lifecycle !== undefined) {
      activity = await tx.activity.update({
        where: { id: activityId },
        data: { title: data.title, description: data.description, lifecycle: data.lifecycle },
        include: testInclude.activity.include
      });
      if (data.title !== undefined) {
        await tx.courseContentItem.updateMany({ where: { activityId }, data: { titleSnapshot: data.title } });
      }
    }
    if (settings) {
      await tx.test.update({ where: { id: current.id }, data: { settings: settings as Prisma.InputJsonValue } });
      if (data.settings?.layout && settings.layout) await persistQuestionPositions(tx, current.items, testLayoutQuestionIds(settings.layout));
    }
    if (data.description !== undefined || data.settings?.layout) {
      await reconcileMediaAssetReferences(tx, { activityId }, {
        description: activity.description, config: activity.config, testLayout: settings?.layout ?? asRecord(current.settings).layout
      }, { actorId: user.id });
    }
    return withNormalizedTestLayout(await tx.test.findUniqueOrThrow({ where: { id: current.id }, include: testInclude }));
  });
}

async function persistQuestionPositions(tx: Prisma.TransactionClient, items: {id: string; position: number}[], ordered: string[]) {
  const positions = new Map(items.map(item => [item.id, item.position]));
  for (const [position, id] of ordered.entries()) {
    if (positions.get(id) !== position) await tx.testItem.update({ where: { id }, data: { position } });
  }
}

async function syncQuestionLayout(tx: Prisma.TransactionClient, testId: string, move?: {id: string; position: number}) {
  const test = await tx.test.findUniqueOrThrow({ where: { id: testId }, select: {
    settings: true, items: { where: { removedAt: null }, orderBy: testInclude.items.orderBy, select: { id: true, position: true } }
  } });
  if (!Array.isArray(asRecord(test.settings).layout)) return;
  const ids = test.items.map(item => item.id);
  const layout = move ? moveTestLayoutQuestion(test.settings, ids, move.id, move.position) : getTestLayout(test.settings, ids);
  await tx.test.update({ where: { id: testId }, data: { settings: { ...asRecord(test.settings), layout } as Prisma.InputJsonValue } });
  await persistQuestionPositions(tx, test.items, testLayoutQuestionIds(layout));
}

export async function createTestItem(user: CurrentUser, courseId: string, testActivityId: string, input: unknown) {
  await assertCanManageCourse(user, courseId);
  const data = TestItemCreateSchema.parse(input);
  const test = await prisma.test.findFirst({ where: { courseId, activityId: testActivityId }, include: { _count: { select: { items: true } } } });
  if (!test) {
    throw notFound("Test");
  }
  const position = data.position ?? test._count.items;

  let activity;
  if (data.source === "bank") {
    const bankSource = await resolveBankTestItemSource(data.bankActivityId, data.activityVersionId);
    assertActivityCanBelongToTest(bankSource.activityTypeKey);
    activity = await createActivity(user, courseId, {
          activityTypeKey: bankSource.activityTypeKey,
          bankActivityId: data.bankActivityId,
          activityVersionId: data.activityVersionId,
          title: bankSource.title,
          lifecycle: "draft",
          position
        });
  } else {
    assertActivityCanBelongToTest(data.activityTypeKey);
    activity = await createActivity(user, courseId, {
          activityTypeKey: data.activityTypeKey,
          title: data.title,
          description: data.description,
          lifecycle: data.lifecycle,
          config: data.config,
          metadata: data.activityMetadata,
          position
        });
  }

  try {
    const item = await withActivityAuthoringChange(user, courseId, testActivityId, data, async (tx) => {
      const created = await tx.testItem.create({
        data: {
          testId: test.id, activityId: activity.id, position,
          pointsPossible: data.pointsPossible, isRequired: data.isRequired, metadata: data.metadata as Prisma.InputJsonValue
        },
        include: testInclude.items.include
      });
      await syncQuestionLayout(tx, test.id, data.position === undefined ? undefined : { id: created.id, position: data.position });
      return created;
    }, { eventType: "test_item_added" });
    return { item, activity, testId: test.id };
  } catch (error) {
    await prisma.activity.delete({ where: { id: activity.id } }).catch(() => undefined);
    throw error;
  }
}

async function resolveBankTestItemSource(bankActivityId: string, activityVersionId?: string) {
  const version = activityVersionId
    ? await prisma.activityVersion.findFirst({
        where: { id: activityVersionId, bankActivityId },
        include: { activityType: true }
      })
    : (
        await prisma.bankActivity.findUnique({
          where: { id: bankActivityId },
          include: { currentVersion: { include: { activityType: true } } }
        })
      )?.currentVersion;
  if (!version) {
    throw notFound("Activity version");
  }
  return { activityTypeKey: version.activityType.key, title: version.title };
}

export async function updateTestItem(user: CurrentUser, courseId: string, testActivityId: string, testItemId: string, input: unknown) {
  await assertCanManageCourse(user, courseId);
  const data = TestItemUpdateSchema.parse(input);
  const item = await findTestItem(courseId, testActivityId, testItemId);
  return withActivityAuthoringChange(user, courseId, testActivityId, data, async (tx) => {
    const updated = await tx.testItem.update({
      where: { id: item.id, removedAt: null },
      data: {
        pointsPossible: data.pointsPossible,
        isRequired: data.isRequired,
        position: data.position,
        metadata: data.metadata as Prisma.InputJsonValue | undefined
      },
      include: testInclude.items.include
    });
    if (data.position !== undefined) await syncQuestionLayout(tx, item.testId, { id: item.id, position: data.position });
    return updated;
  }, { eventType: "test_item_updated" });
}

export async function getTestItemForDeletion(user: CurrentUser, courseId: string, testActivityId: string, testItemId: string) {
  await assertCanManageCourse(user, courseId);
  return findTestItem(courseId, testActivityId, testItemId);
}

export async function deleteTestItem(user: CurrentUser, courseId: string, testActivityId: string, testItemId: string, input: unknown = {}) {
  await assertCanManageCourse(user, courseId);
  const item = await findTestItem(courseId, testActivityId, testItemId);
  await withActivityAuthoringChange(user, courseId, testActivityId, input, async (tx) => {
    await tx.testItem.update({ where: { id: item.id }, data: { removedAt: new Date() } });
    await syncQuestionLayout(tx, item.testId);
  },
    { eventType: "test_item_removed" });
  return { ok: true } as const;
}

export async function getTestForDeletion(user: CurrentUser, courseId: string, activityId: string) {
  await assertCanManageCourse(user, courseId);
  const test = await prisma.test.findFirst({ where: { courseId, activityId }, include: { ...testInclude, items: { ...testInclude.items, where: {} } } });
  if (!test) {
    throw notFound("Test");
  }
  return test;
}

export async function deleteTest(
  user: CurrentUser,
  courseId: string,
  activityId: string,
  options: { confirmRecordedAttempts?: boolean } = {}
) {
  await assertCanManageCourse(user, courseId);
  const test = await prisma.test.findFirst({ where: { courseId, activityId }, include: { items: { select: { activityId: true } } } });
  if (!test) {
    throw notFound("Test");
  }
  const recordedAttemptCount = await prisma.activityAttempt.count({ where: { activityId } });
  if (recordedAttemptCount > 0 && options.confirmRecordedAttempts !== true) {
    throw new AppError(
      409,
      "ACTIVITY_RECORDED_ATTEMPTS_CONFIRMATION_REQUIRED",
      "This activity has recorded attempts. Confirm their permanent deletion before deleting the activity.",
      { activityId, recordedAttemptCount }
    );
  }
  await prisma.$transaction(async (tx) => {
    if (test.items.length) {
      await tx.activity.deleteMany({ where: { id: { in: test.items.map((item) => item.activityId) } } });
    }
    await tx.activity.delete({ where: { id: activityId } });
  });
  return { ok: true } as const;
}

async function findTestItem(courseId: string, testActivityId: string, testItemId: string) {
  const item = await prisma.testItem.findFirst({
    where: { id: testItemId, removedAt: null, test: { courseId, activityId: testActivityId } },
    include: { activity: { include: { activityType: true, activityVersion: { select: { id: true, versionNumber: true } } } } }
  });
  if (!item) {
    throw notFound("Test item");
  }
  return item;
}

function assertActivityCanBelongToTest(activityTypeKey: string) {
  const provider = getActivityProviderForActivityType(activityTypeKey);
  if (provider?.kind !== "plugin") {
    throw new AppError(400, "TEST_ITEM_ACTIVITY_UNSUPPORTED", "Choose a plugin activity for this Test.");
  }
}

async function createTestContentItem(
  tx: Pick<typeof prisma, "courseContentItem">,
  input: {
    courseId: string;
    activityId: string;
    title: string;
    placement: NonNullable<ReturnType<typeof TestCreateSchema.parse>["contentPlacement"]>;
  }
) {
  if (input.placement.parentId) {
    const parent = await tx.courseContentItem.findFirst({
      where: { id: input.placement.parentId, courseId: input.courseId, groupId: null, kind: "folder" },
      select: { id: true }
    });
    if (!parent) {
      throw notFound("Parent folder");
    }
  }
  const position =
    input.placement.position ??
    (await tx.courseContentItem.count({ where: { courseId: input.courseId, groupId: null, parentId: input.placement.parentId ?? null } }));
  await tx.courseContentItem.create({
    data: {
      courseId: input.courseId,
      parentId: input.placement.parentId ?? null,
      kind: "activity",
      titleSnapshot: input.placement.titleSnapshot ?? input.title,
      position,
      isVisible: input.placement.isVisible,
      activityId: input.activityId,
      metadata: input.placement.metadata as Prisma.InputJsonValue
    }
  });
}

function asRecord(value: unknown) {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}
