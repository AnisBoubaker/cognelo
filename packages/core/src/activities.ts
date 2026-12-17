import { lockActivityTeamwork } from "./activity-teamwork";
import { withActivityAuthoringChange } from "./activity-authoring-live";
import { initialSubmissionStageMetadata } from "./activity-submission-stages";
import { getActivityDefinition, getActivityPluginForActivityType, isCoreActivityType, listActivityDefinitions } from "@cognelo/activity-sdk";
import { RecordIdSchema, ActivityInputSchema, ActivityUpdateSchema, CourseActivityBankSyncSchema, CourseActivityDuplicateSchema } from "@cognelo/contracts";
import { Prisma, prisma } from "@cognelo/db";
import type { CurrentUser } from "@cognelo/contracts";
import { assertCanManageCourse, assertCanViewCourseGradebook } from "./authorization";
import { assertCanViewActivityBank, assertCanManageActivityBank, createBankActivity } from "./subjects";
import { recordBankEvent } from "./activity-bank-access";
import { AppError, notFound } from "./errors";
import { assertActivityTypeAvailable, ensureCoreActivityTypes, getEnabledActivityPluginKeys } from "./plugins";
import { assertValidConceptSelections, conceptSelectionCreates, selectionsFromLegacyIds, selectionsFromStoredLinks } from "./activity-knowledge-concepts";
import { reconcileMediaAssetReferences } from "./media-assets";

export async function listActivityTypes() {
  await ensureCoreActivityTypes();
  const enabledPluginKeys = await getEnabledActivityPluginKeys();
  const activityTypes = await prisma.activityType.findMany({ where: { isEnabled: true }, orderBy: { name: "asc" } });
  return activityTypes.filter((activityType) => {
    if (isCoreActivityType(activityType.key)) {
      return true;
    }
    const plugin = getActivityPluginForActivityType(activityType.key);
    return plugin ? enabledPluginKeys.has(plugin.key) : false;
  });
}

export async function listRegisteredActivityDefinitions() {
  const enabledPluginKeys = await getEnabledActivityPluginKeys();
  return listActivityDefinitions().filter((definition) => {
    if (definition.provider.kind === "core") {
      return true;
    }
    const plugin = getActivityPluginForActivityType(definition.key);
    return plugin ? enabledPluginKeys.has(plugin.key) : false;
  });
}

export async function getActivity(user: CurrentUser, courseId: string, activityId: string) {
  await assertCanManageCourse(user, courseId);
  const activity = await prisma.activity.findFirst({
    where: { id: activityId, courseId },
    include: { activityType: true, activityVersion: { select: { id: true, versionNumber: true } }, knowledgeConcepts: { include: { concept: true } } }
  });
  if (!activity) {
    throw notFound("Activity");
  }
  return activity;
}

export async function getActivityForGradebook(user: CurrentUser, courseId: string, activityId: string) {
  const { gradingGroupIds } = await assertCanViewCourseGradebook(user, courseId);
  const sectionAssignments = { some: { groupId: { in: gradingGroupIds ?? [] } } };
  const activity = await prisma.activity.findFirst({
    where: { id: activityId, courseId, ...(gradingGroupIds === null ? {} : { OR: [
      { groupAssignments: sectionAssignments },
      { activityAttempts: sectionAssignments },
      { testItem: { test: { activity: { groupAssignments: sectionAssignments } } } },
      { testItemAttempts: { some: { parentAttempt: { groupId: { in: gradingGroupIds } } } } }
    ] }) },
    include: { activityType: true, knowledgeConcepts: { include: { concept: true } } }
  });
  if (!activity) {
    throw notFound("Activity");
  }
  // Grading uses the course copy, never the linked bank's current authoring draft.
  return { ...activity, bankActivity: null, activityVersion: null };
}

export async function listActivities(user: CurrentUser, courseId: string) {
  await assertCanManageCourse(user, courseId);
  return prisma.activity.findMany({
    where: { courseId, testItem: null },
    include: { activityType: true, activityVersion: { select: { id: true, versionNumber: true } }, knowledgeConcepts: { include: { concept: true } } },
    orderBy: [{ position: "asc" }, { createdAt: "asc" }]
  });
}

export async function createActivity(user: CurrentUser, courseId: string, input: unknown) {
  await assertCanManageCourse(user, courseId);
  const data = ActivityInputSchema.parse(input);
  const knowledgeConceptSelections = data.knowledgeConceptSelections ?? selectionsFromLegacyIds(data.knowledgeConceptIds) ?? [];
  if (knowledgeConceptSelections.length) {
    const course = await prisma.course.findUnique({ where: { id: courseId }, select: { subjectId: true } });
    if (!course) throw notFound("Course");
    await assertValidConceptSelections(knowledgeConceptSelections, course.subjectId);
  }
  if (isCoreActivityType(data.activityTypeKey)) {
    throw new AppError(400, "CORE_ACTIVITY_CREATION_ROUTE_REQUIRED", "Create this core activity through its dedicated authoring flow.");
  }
  if (data.bankActivityId || data.activityVersionId) {
    return createCourseActivityFromBankVersion(user, courseId, data);
  }

  const activityType = await prisma.activityType.findUnique({
    where: { key: data.activityTypeKey }
  });
  if (!activityType || !activityType.isEnabled) {
    throw new AppError(400, "UNKNOWN_ACTIVITY_TYPE", "The requested activity type is not available.");
  }
  await assertActivityTypeAvailable(data.activityTypeKey);

  const definition = getActivityDefinition(data.activityTypeKey);
  const mergedConfig = { ...(definition?.defaultConfig ?? {}), ...data.config };
  if (definition?.configSchema) {
    definition.configSchema.parse(mergedConfig);
  }
  if (definition?.metadataSchema) {
    definition.metadataSchema.parse(data.metadata);
  }

  return prisma.$transaction(async (tx) => {
    const activity = await tx.activity.create({
      data: {
        courseId,
        activityTypeId: activityType.id,
        title: data.title,
        description: data.description,
        lifecycle: data.lifecycle,
        config: mergedConfig as Prisma.InputJsonValue,
        metadata: initialSubmissionStageMetadata(data.activityTypeKey, data.metadata) as Prisma.InputJsonValue,
        position: data.position,
        createdById: user.id,
        knowledgeConcepts: { create: conceptSelectionCreates(knowledgeConceptSelections) }
      },
      include: { activityType: true, activityVersion: { select: { id: true, versionNumber: true } }, knowledgeConcepts: { include: { concept: true } } }
    });
    await reconcileMediaAssetReferences(tx, { activityId: activity.id }, {
      description: activity.description,
      config: activity.config
    }, { actorId: user.id });

    if (data.contentPlacement) {
      await createCourseActivityContentItem(tx, {
        courseId,
        activityId: activity.id,
        title: activity.title,
        placement: data.contentPlacement
      });
    }

    return activity;
  });
}

async function createCourseActivityFromBankVersion(
  user: CurrentUser,
  courseId: string,
  data: ReturnType<typeof ActivityInputSchema.parse>
) {
  const course = await prisma.course.findUnique({ where: { id: courseId } });
  if (!course) {
    throw notFound("Course");
  }

  const version = data.activityVersionId
    ? await prisma.activityVersion.findUnique({
        where: { id: data.activityVersionId },
        include: { bankActivity: { include: { bank: true } }, activityType: true, knowledgeConcepts: true }
      })
    : data.bankActivityId
      ? (
          await prisma.bankActivity.findUnique({
            where: { id: data.bankActivityId },
            include: {
              bank: true,
              activityType: true,
              currentVersion: { include: { activityType: true, bankActivity: { include: { bank: true } }, knowledgeConcepts: true } }
            }
          })
        )?.currentVersion
      : null;

  if (!version) {
    throw notFound("Activity version");
  }
  if (data.bankActivityId && data.bankActivityId !== version.bankActivityId) throw notFound("Activity version");
  await assertCanViewActivityBank(user, version.bankActivity.bankId);
  await assertActivityTypeAvailable(version.activityType.key);
  if (version.lifecycle !== "published") {
    throw new AppError(400, "BANK_ACTIVITY_NOT_PUBLISHED", "Publish this bank activity before adding it to a course.");
  }
  if (version.bankActivity.bank.subjectId !== course.subjectId) {
    throw new AppError(400, "ACTIVITY_BANK_SUBJECT_MISMATCH", "This activity bank does not belong to the course subject.");
  }

  return prisma.$transaction(async (tx) => {
    const activity = await tx.activity.create({
      data: {
        courseId,
        bankActivityId: version.bankActivityId,
        activityVersionId: version.id,
        activityTypeId: version.activityTypeId,
        title: data.title || version.title,
        description: data.description || version.description,
        lifecycle: data.lifecycle,
        config: version.config as Prisma.InputJsonValue,
        metadata: initialSubmissionStageMetadata(version.activityType.key, {
          ...((version.metadata as Record<string, unknown> | null) ?? {}),
          ...(data.metadata ?? {}),
          activityVersionNumber: version.versionNumber
        }) as Prisma.InputJsonValue,
        position: data.position,
        createdById: user.id,
        knowledgeConcepts: { create: conceptSelectionCreates(selectionsFromStoredLinks(version.knowledgeConcepts)) }
      },
      include: { activityType: true, activityVersion: { select: { id: true, versionNumber: true } }, knowledgeConcepts: { include: { concept: true } } }
    });
    await reconcileMediaAssetReferences(tx, { activityId: activity.id }, {
      description: activity.description,
      config: activity.config
    }, { trustedCopy: true });

    if (data.contentPlacement) {
      await createCourseActivityContentItem(tx, {
        courseId,
        activityId: activity.id,
        title: activity.title,
        placement: data.contentPlacement
      });
    }

    return activity;
  });
}

export async function updateActivity(user: CurrentUser, courseId: string, activityId: string, input: unknown) {
  await assertCanManageCourse(user, courseId);
  const data = ActivityUpdateSchema.parse(input);
  const activity = await prisma.activity.findFirst({
    where: { id: activityId, courseId },
    include: {
      activityType: true,
      activityVersion: { select: { id: true, versionNumber: true } },
      knowledgeConcepts: true,
      testItem: { select: { test: { select: { activityId: true } } } }
    }
  });
  if (!activity) {
    throw notFound("Activity");
  }

  const definition = getActivityDefinition(data.activityTypeKey ?? activity.activityType.key);
  const mergedConfig =
    data.config !== undefined
      ? ({
          ...((activity.config as Record<string, unknown> | null) ?? {}),
          ...data.config
        } as Record<string, unknown>)
      : undefined;
  if (definition?.configSchema && mergedConfig) {
    definition.configSchema.parse(mergedConfig);
  }

  const activityTypeId = data.activityTypeKey
    ? (await resolveEnabledActivityTypeId(data.activityTypeKey))
    : undefined;
  const requestedKnowledgeConceptSelections = data.knowledgeConceptSelections ?? selectionsFromLegacyIds(data.knowledgeConceptIds);
  const nextKnowledgeConceptSelections = requestedKnowledgeConceptSelections ?? selectionsFromStoredLinks(activity.knowledgeConcepts);
  if (requestedKnowledgeConceptSelections?.length) {
    const course = await prisma.course.findUnique({ where: { id: courseId }, select: { subjectId: true } });
    if (!course) throw notFound("Course");
    await assertValidConceptSelections(nextKnowledgeConceptSelections, course.subjectId);
  }

  return withActivityAuthoringChange(user, courseId, activityId, data, async (tx) => {
    if (getActivityDefinition(activity.activityType.key)?.supportsTeamwork) {
      await lockActivityTeamwork(tx, activityId);
      const current = await tx.activity.findUniqueOrThrow({ where: { id: activityId }, select: { metadata: true } });
      // General/Assignment settings are core-owned and saved through their validated route.
      if (data.metadata) {
        const currentMetadata = current.metadata as Record<string, Prisma.JsonValue>;
        if (currentMetadata?.allGroupsAssignment !== undefined) data.metadata.allGroupsAssignment = currentMetadata.allGroupsAssignment;
        else delete data.metadata.allGroupsAssignment;
      }
      if (activityTypeId && data.activityTypeKey !== activity.activityType.key) throw new AppError(409, "ACTIVITY_TEAM_TYPE_LOCKED", "Create a new activity to use a different activity type.");
    }
    const updatedActivity = await tx.activity.update({
      where: { id: activityId },
      data: {
        activityTypeId,
        title: data.title,
        description: data.description,
        lifecycle: data.lifecycle,
        config: mergedConfig as Prisma.InputJsonValue | undefined,
        metadata: data.metadata as Prisma.InputJsonValue | undefined,
        position: data.position,
        knowledgeConcepts: requestedKnowledgeConceptSelections === undefined ? undefined : {
          deleteMany: {},
          create: conceptSelectionCreates(nextKnowledgeConceptSelections)
        }
      },
      include: { activityType: true, activityVersion: { select: { id: true, versionNumber: true } }, knowledgeConcepts: { include: { concept: true } } }
    });
    await reconcileMediaAssetReferences(tx, { activityId }, {
      description: updatedActivity.description,
      config: updatedActivity.config
    }, { actorId: user.id });

    if (data.title !== undefined) {
      await tx.gradebookItem.updateMany({
        where: { courseId, activityId },
        data: { titleSnapshot: data.title }
      });
    }

    return updatedActivity;
  });
}

export async function duplicateCourseActivity(user: CurrentUser, courseId: string, activityId: string, input: unknown) {
  await assertCanManageCourse(user, courseId);
  const data = CourseActivityDuplicateSchema.parse(input);
  const source = await prisma.activity.findFirst({
    where: { id: activityId, courseId },
    include: { activityType: true, knowledgeConcepts: true, testDefinition: { select: { id: true } } }
  });
  if (!source) throw notFound("Activity");
  if (source.testDefinition) {
    throw new AppError(409, "TEST_DUPLICATE_ROUTE_REQUIRED", "Duplicate this Test through its dedicated duplicate action.");
  }
  const sourceContentItem = await prisma.courseContentItem.findFirst({
    where: { id: data.contentItemId, courseId, groupId: null, activityId },
    select: { parentId: true, isVisible: true, metadata: true }
  });
  if (!sourceContentItem) throw notFound("Course content item");
  const [lastActivity, contentPosition] = await Promise.all([
    prisma.activity.findFirst({ where: { courseId }, orderBy: [{ position: "desc" }, { createdAt: "desc" }], select: { position: true } }),
    prisma.courseContentItem.count({ where: { courseId, groupId: null, parentId: sourceContentItem.parentId } })
  ]);
  const sourceMetadata = (source.metadata as Record<string, unknown> | null) ?? {};
  const { allGroupsAssignment: _assignment, ...metadata } = sourceMetadata;

  return prisma.$transaction(async (transaction) => {
    const activity = await transaction.activity.create({
      data: {
        courseId,
        bankActivityId: source.bankActivityId,
        activityVersionId: source.activityVersionId,
        activityTypeId: source.activityTypeId,
        title: data.title,
        description: source.description,
        lifecycle: "draft",
        config: source.config as Prisma.InputJsonValue,
        metadata: initialSubmissionStageMetadata(source.activityType.key, metadata) as Prisma.InputJsonValue,
        position: (lastActivity?.position ?? -1) + 1,
        createdById: user.id,
        knowledgeConcepts: {
          create: source.knowledgeConcepts.map((selection) => ({
            conceptId: selection.conceptId,
            selectsAllSkills: selection.selectsAllSkills,
            selectedSkills: selection.selectedSkills as Prisma.InputJsonValue,
            selectedSkillIds: selection.selectedSkillIds as Prisma.InputJsonValue,
            selectedMisconceptions: selection.selectedMisconceptions as Prisma.InputJsonValue,
            selectedMisconceptionIds: selection.selectedMisconceptionIds as Prisma.InputJsonValue
          }))
        }
      },
      include: { activityType: true, activityVersion: { select: { id: true, versionNumber: true } }, knowledgeConcepts: { include: { concept: true } } }
    });
    await reconcileMediaAssetReferences(transaction, { activityId: activity.id }, {
      description: activity.description,
      config: activity.config
    }, { trustedCopy: true });
    await transaction.courseContentItem.create({
      data: {
        courseId,
        parentId: sourceContentItem.parentId,
        kind: "activity",
        titleSnapshot: data.title,
        position: contentPosition,
        isVisible: sourceContentItem.isVisible,
        activityId: activity.id,
        metadata: sourceContentItem.metadata as Prisma.InputJsonValue
      }
    });
    return activity;
  });
}

export async function createBankCopyFromCourse(user: CurrentUser, courseId: string, activityId: string, input: unknown) {
  const bankId = RecordIdSchema.parse(input);
  await assertCanManageCourse(user, courseId);
  await assertCanManageActivityBank(user, bankId, "canCreate");
  const source = await prisma.activity.findFirst({
    where: { id: activityId, courseId, testItem: null },
    include: { course: { select: { subjectId: true } }, activityType: true, knowledgeConcepts: true }
  });
  if (!source) throw notFound("Activity");
  if (source.bankActivityId || source.activityVersionId || isCoreActivityType(source.activityType.key)) {
    throw new AppError(409, "BANK_COPY_UNAVAILABLE", "Use the existing bank link or the Test publishing action.");
  }
  const bank = await prisma.activityBank.findUnique({ where: { id: bankId }, select: { subjectId: true } });
  if (bank?.subjectId !== source.course.subjectId) {
    throw new AppError(400, "ACTIVITY_BANK_SUBJECT_MISMATCH", "Choose a bank belonging to the course subject.");
  }
  const copy = await createBankActivity(user, bankId, {
    title: source.title, description: source.description, activityTypeKey: source.activityType.key,
    config: source.config, metadata: syncMetadata(source.metadata), lifecycle: "published",
    knowledgeConceptSelections: selectionsFromStoredLinks(source.knowledgeConcepts)
  }, { trustedCourseCopy: true });
  return { source, copy };
}

export async function linkCourseActivityToBank(user: CurrentUser, source: { id: string; courseId: string; updatedAt: Date; metadata: unknown },
  copy: { id: string; bankId: string; currentVersion: { id: string; versionNumber: number } | null }) {
  await assertCanManageCourse(user, source.courseId);
  await assertCanManageActivityBank(user, copy.bankId, "canCreate");
  if (!copy.currentVersion) throw notFound("Published activity version");
  const { count } = await prisma.activity.updateMany({
    where: { id: source.id, courseId: source.courseId, updatedAt: source.updatedAt, bankActivityId: null, activityVersionId: null },
    data: {
      bankActivityId: copy.id, activityVersionId: copy.currentVersion.id,
      metadata: { ...(source.metadata as Prisma.InputJsonObject), activityVersionNumber: copy.currentVersion.versionNumber }
    }
  });
  if (!count) throw new AppError(409, "BANK_COPY_STALE", "The course activity changed. Reload and try again.");
}

type ActivityBankSyncStatus = "in_sync" | "course_ahead" | "bank_ahead" | "diverged";

export async function getCourseActivityBankSyncStatus(user: CurrentUser, courseId: string, activityId: string) {
  await assertCanManageCourse(user, courseId);
  const source = await loadSyncSource(courseId, activityId);
  if (source.activityType.key === "test") {
    throw new AppError(409, "TEST_BANK_SYNC_ROUTE_REQUIRED", "Test synchronization uses its compound activity lifecycle.");
  }
  const permissions = await assertCanViewActivityBank(user, source.bankActivity!.bankId);
  const latestVersion = await prisma.activityVersion.findFirst({
    where: { bankActivityId: source.bankActivityId!, lifecycle: "published" },
    orderBy: { versionNumber: "desc" },
    include: { knowledgeConcepts: true }
  });
  if (!latestVersion) throw notFound("Published bank activity version");
  const courseChanged = !activityMatchesVersion(source, source.activityVersion!);
  const bankChanged = latestVersion.id !== source.activityVersionId;
  const status: ActivityBankSyncStatus = courseChanged && bankChanged
    ? "diverged"
    : courseChanged
      ? "course_ahead"
      : bankChanged
        ? "bank_ahead"
        : "in_sync";
  const attemptCount = await prisma.activityAttempt.count({ where: { activityId } });
  return {
    status,
    attemptCount,
    retrievalAllowed: attemptCount === 0,
    canWriteToBank: permissions.canEdit,
    originalVersion: { id: source.activityVersion!.id, versionNumber: source.activityVersion!.versionNumber },
    latestVersion: { id: latestVersion.id, versionNumber: latestVersion.versionNumber }
  };
}

export async function syncCourseActivityWithBank(user: CurrentUser, courseId: string, activityId: string, input: unknown) {
  await assertCanManageCourse(user, courseId);
  const data = CourseActivityBankSyncSchema.parse(input);
  const source = await loadSyncSource(courseId, activityId);
  if (source.activityType.key === "test") {
    throw new AppError(409, "TEST_BANK_SYNC_ROUTE_REQUIRED", "Test synchronization uses its compound activity lifecycle.");
  }
  if (data.action !== "publish_to_bank") {
    await assertCanViewActivityBank(user, source.bankActivity!.bankId);
    const attemptCount = await prisma.activityAttempt.count({ where: { activityId } });
    if (attemptCount > 0) {
      throw new AppError(409, "ACTIVITY_BANK_SYNC_ATTEMPTS_LOCKED", "This course activity cannot retrieve bank content after an attempt has been created.", { attemptCount });
    }
  }

  if (data.action === "publish_to_bank") {
    await assertCanManageActivityBank(user, source.bankActivity!.bankId);
    const [latest, latestPublished] = await Promise.all([
      prisma.activityVersion.findFirst({
        where: { bankActivityId: source.bankActivityId! },
        orderBy: { versionNumber: "desc" },
        select: { versionNumber: true }
      }),
      prisma.activityVersion.findFirst({
        where: { bankActivityId: source.bankActivityId!, lifecycle: "published" },
        orderBy: { versionNumber: "desc" },
        include: { activityType: true, knowledgeConcepts: true }
      })
    ]);
    return prisma.$transaction(async (tx) => {
      const selections = selectionsFromStoredLinks(source.knowledgeConcepts);
      const version = latestPublished && activityMatchesVersion(source, latestPublished)
        ? latestPublished
        : await tx.activityVersion.create({
        data: {
          bankActivityId: source.bankActivityId!,
          versionNumber: (latest?.versionNumber ?? 0) + 1,
          activityTypeId: source.activityTypeId,
          title: source.title,
          description: source.description,
          lifecycle: "published",
          config: source.config as Prisma.InputJsonValue,
          metadata: syncMetadata(source.metadata) as Prisma.InputJsonValue,
          createdById: user.id,
          knowledgeConcepts: { create: conceptSelectionCreates(selections) }
        },
        include: { activityType: true }
      });
      await reconcileMediaAssetReferences(tx, { activityVersionId: version.id }, {
        description: version.description,
        config: version.config
      }, { trustedCopy: true });
      await tx.bankActivity.update({
        where: { id: source.bankActivityId!, bankId: source.bankActivity!.bankId },
        data: {
          activityTypeId: source.activityTypeId,
          title: source.title,
          description: source.description,
          lifecycle: "published",
          config: source.config as Prisma.InputJsonValue,
          metadata: syncMetadata(source.metadata) as Prisma.InputJsonValue,
          currentVersionId: version.id,
          knowledgeConcepts: { deleteMany: {}, create: conceptSelectionCreates(selections) }
        }
      });
      await reconcileMediaAssetReferences(tx, { bankActivityId: source.bankActivityId! }, {
        description: source.description,
        config: source.config
      }, { trustedCopy: true });
      const activity = await tx.activity.update({
        where: { id: activityId },
        data: { activityVersionId: version.id, metadata: { ...syncMetadata(source.metadata), activityVersionNumber: version.versionNumber } as Prisma.InputJsonValue },
        include: { activityType: true, activityVersion: { select: { id: true, versionNumber: true } }, knowledgeConcepts: { include: { concept: true } } }
      });
      await recordBankEvent(tx, user, source.bankActivity!.bankId, "publish", { id: source.bankActivityId!, title: source.title });
      return { action: data.action, activity, version };
    });
  }

  if (data.action === "retrieve_original") {
    const latestPublished = await prisma.activityVersion.findFirst({
      where: { bankActivityId: source.bankActivityId!, lifecycle: "published" },
      orderBy: { versionNumber: "desc" },
      select: { id: true }
    });
    if (latestPublished?.id !== source.activityVersionId) {
      throw new AppError(409, "ORIGINAL_BANK_VERSION_NOT_CURRENT", "The bank has changed; retrieve its latest version instead.");
    }
  }

  const targetVersion = data.action === "retrieve_original"
    ? source.activityVersion!
    : await prisma.activityVersion.findFirst({
        where: { bankActivityId: source.bankActivityId!, lifecycle: "published" },
        orderBy: { versionNumber: "desc" },
        include: { knowledgeConcepts: true }
      });
  if (!targetVersion) throw notFound("Published bank activity version");
  const activity = await prisma.$transaction(async (tx) => {
    const updated = await tx.activity.update({
      where: { id: activityId },
      data: {
        activityVersionId: targetVersion.id,
        activityTypeId: targetVersion.activityTypeId,
        title: targetVersion.title,
        description: targetVersion.description,
        config: targetVersion.config as Prisma.InputJsonValue,
        metadata: { ...syncMetadata(targetVersion.metadata), activityVersionNumber: targetVersion.versionNumber } as Prisma.InputJsonValue,
        knowledgeConcepts: { deleteMany: {}, create: conceptSelectionCreates(selectionsFromStoredLinks(targetVersion.knowledgeConcepts)) }
      },
      include: { activityType: true, activityVersion: { select: { id: true, versionNumber: true } }, knowledgeConcepts: { include: { concept: true } } }
    });
    await reconcileMediaAssetReferences(tx, { activityId }, {
      description: targetVersion.description,
      config: targetVersion.config
    }, { trustedCopy: true });
    await tx.gradebookItem.updateMany({ where: { courseId, activityId }, data: { titleSnapshot: updated.title } });
    return updated;
  });
  return { action: data.action, activity, version: targetVersion };
}

async function loadSyncSource(courseId: string, activityId: string) {
  const activity = await prisma.activity.findFirst({
    where: { id: activityId, courseId, bankActivityId: { not: null }, activityVersionId: { not: null } },
    include: {
      activityType: true,
      bankActivity: { include: { bank: true } },
      activityVersion: { include: { knowledgeConcepts: true } },
      knowledgeConcepts: true
    }
  });
  if (!activity?.bankActivity || !activity.activityVersion) throw notFound("Linked bank activity");
  return activity;
}

function activityMatchesVersion(activity: Awaited<ReturnType<typeof loadSyncSource>>, version: NonNullable<Awaited<ReturnType<typeof loadSyncSource>>["activityVersion"]>) {
  return activity.activityTypeId === version.activityTypeId
    && activity.title === version.title
    && activity.description === version.description
    && stableJson(activity.config) === stableJson(version.config)
    && stableJson(syncMetadata(activity.metadata)) === stableJson(syncMetadata(version.metadata))
    && stableJson(normalizeConceptSelections(selectionsFromStoredLinks(activity.knowledgeConcepts))) === stableJson(normalizeConceptSelections(selectionsFromStoredLinks(version.knowledgeConcepts)));
}

function normalizeConceptSelections(selections: ReturnType<typeof selectionsFromStoredLinks>) {
  return [...selections].sort((left, right) => stableJson(left).localeCompare(stableJson(right)));
}

function syncMetadata(value: unknown) {
  const metadata = value && typeof value === "object" && !Array.isArray(value) ? { ...(value as Record<string, unknown>) } : {};
  delete metadata.activityVersionNumber;
  delete metadata.allGroupsAssignment;
  return metadata;
}

function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  if (value && typeof value === "object") return `{${Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)).map(([key, nested]) => `${JSON.stringify(key)}:${stableJson(nested)}`).join(",")}}`;
  return JSON.stringify(value);
}

async function resolveEnabledActivityTypeId(activityTypeKey: string) {
  if (isCoreActivityType(activityTypeKey)) {
    throw new AppError(400, "CORE_ACTIVITY_CREATION_ROUTE_REQUIRED", "Core activity types cannot replace plugin activities.");
  }
  const activityType = await prisma.activityType.findUnique({ where: { key: activityTypeKey } });
  if (!activityType || !activityType.isEnabled) {
    throw new AppError(400, "UNKNOWN_ACTIVITY_TYPE", "The requested activity type is not available.");
  }
  await assertActivityTypeAvailable(activityTypeKey);
  return activityType.id;
}

export type ActivityDeletionImpact = {
  activityId: string;
  title: string;
  recordedAttemptCount: number;
};

export async function getActivityDeletionImpact(
  user: CurrentUser,
  courseId: string,
  activityId: string
): Promise<ActivityDeletionImpact> {
  await assertCanManageCourse(user, courseId);
  const activity = await prisma.activity.findFirst({
    where: { id: activityId, courseId },
    select: {
      id: true,
      title: true,
      _count: { select: { activityAttempts: true } }
    }
  });
  if (!activity) {
    throw notFound("Activity");
  }
  return {
    activityId: activity.id,
    title: activity.title,
    recordedAttemptCount: activity._count.activityAttempts
  };
}

export async function deleteActivity(
  user: CurrentUser,
  courseId: string,
  activityId: string,
  options: { confirmRecordedAttempts?: boolean } = {}
) {
  await assertCanManageCourse(user, courseId);
  const activity = await prisma.activity.findFirst({ where: { id: activityId, courseId }, include: { testItem: true } });
  if (!activity) {
    throw notFound("Activity");
  }
  if (activity.testItem) {
    throw new AppError(409, "TEST_ITEM_ACTIVITY_OWNED", "Remove this activity from its Test instead.");
  }
  const recordedAttemptCount = await prisma.activityAttempt.count({ where: { activityId } });
  if (recordedAttemptCount > 0 && options.confirmRecordedAttempts !== true) {
    throw new AppError(
      409,
      "ACTIVITY_RECORDED_ATTEMPTS_CONFIRMATION_REQUIRED",
      "This activity has recorded attempts. Confirm their permanent deletion before deleting the activity.",
      { activityId, title: activity.title, recordedAttemptCount }
    );
  }
  await prisma.activity.delete({ where: { id: activityId } });
  return { ok: true };
}

export async function getActivityForDeletion(user: CurrentUser, courseId: string, activityId: string) {
  await assertCanManageCourse(user, courseId);
  const activity = await prisma.activity.findFirst({
    where: { id: activityId, courseId },
    include: { activityType: true, testItem: true, testDefinition: true }
  });
  if (!activity) {
    throw notFound("Activity");
  }
  return activity;
}

async function createCourseActivityContentItem(
  tx: Pick<typeof prisma, "courseContentItem">,
  input: {
    courseId: string;
    activityId: string;
    title: string;
    placement: NonNullable<ReturnType<typeof ActivityInputSchema.parse>["contentPlacement"]>;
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
    (await tx.courseContentItem.count({
      where: { courseId: input.courseId, groupId: null, parentId: input.placement.parentId ?? null }
    }));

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
