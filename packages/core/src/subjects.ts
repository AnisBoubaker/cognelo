import { bankCollaboratorCount, bankPermissions, recordBankEvent, requireBankAccess, viewerGrant, visibleBankFilter } from "./activity-bank-access";
import { getActivityDefinition } from "@cognelo/activity-sdk";
import { randomUUID } from "node:crypto";
import {
  ActivityBankInputSchema,
  ActivityBankDeleteSchema,
  ActivityBankFolderInputSchema,
  ActivityBankFolderUpdateSchema,
  ActivityBankUpdateSchema,
  BankActivityDeleteSchema,
  BankActivityDuplicateSchema,
  BankActivityInputSchema,
  BankActivityMoveSchema,
  BankActivityPlacementUpdateSchema,
  BankActivityUpdateSchema,
  SubjectInputSchema,
  SubjectKnowledgeConceptInputSchema,
  SubjectKnowledgeConceptUpdateSchema,
  SubjectKnowledgeGraphDraftSchema,
  SubjectKnowledgeGraphGenerationInputSchema,
  SubjectKnowledgePrerequisiteInputSchema,
  SubjectKnowledgeMisconceptionDeletionSchema,
  SubjectKnowledgeSkillDeletionSchema,
  SubjectTeachingLanguageSchema,
  SubjectUpdateSchema
} from "@cognelo/contracts";
import { Prisma, prisma } from "@cognelo/db";
import type { CurrentUser } from "@cognelo/contracts";
import { assertValidConceptSelections, conceptSelectionCreates, selectionsFromLegacyIds, selectionsFromStoredLinks } from "./activity-knowledge-concepts";
import { AppError, forbidden, notFound } from "./errors";
import { isAdmin, isCourseManager, isTeacher } from "./authorization";
import { assertActivityTypePluginEnabled } from "./plugins";
import { generateQuestionAuthoringText } from "./ai-agents";
import { reconcileMediaAssetReferences } from "./media-assets";

type GeneratedKnowledgeConcept = { key: string; title: string; skills: string; misconceptions: string[] };
type GeneratedKnowledgePrerequisite = { sourceKey: string; requiredKey: string };
type GeneratedKnowledgeGraph = { concepts: GeneratedKnowledgeConcept[]; prerequisites: GeneratedKnowledgePrerequisite[] };

const subjectInclude = (user: CurrentUser) => ({
  _count: { select: { activityBanks: true } },
  materials: { orderBy: [{ position: "asc" as const }, { createdAt: "asc" as const }] },
  activityBanks: {
    where: visibleBankFilter(user),
    include: {
      owner: { select: { id: true, email: true, name: true } },
      activities: {
        where: { bankTestItem: null },
        include: { activityType: true, currentVersion: true, knowledgeConcepts: { include: { concept: true } } },
        orderBy: [{ position: "asc" as const }, { createdAt: "asc" as const }]
      }
    },
    orderBy: [{ updatedAt: "desc" as const }, { createdAt: "desc" as const }]
  },
  courses: { orderBy: [{ updatedAt: "desc" as const }, { createdAt: "desc" as const }] },
  knowledgeConcepts: {
    where: { active: true },
    include: {
      skillRecords: { where: { active: true }, orderBy: [{ position: "asc" as const }] },
      misconceptionRecords: { where: { active: true }, orderBy: [{ position: "asc" as const }] }
    },
    orderBy: [{ createdAt: "asc" as const }]
  },
  knowledgePrerequisites: { orderBy: [{ createdAt: "asc" as const }] }
});

export async function listSubjects(user: CurrentUser) {
  await assertCanManageSubjects(user);
  return prisma.subject.findMany({
    include: subjectInclude(user),
    orderBy: [{ title: "asc" }, { id: "asc" }]
  });
}

export async function listSubjectOptions(user: CurrentUser) {
  await assertCanBrowseActivityBanks(user);
  return prisma.subject.findMany({
    select: { id: true, title: true },
    orderBy: [{ title: "asc" }, { id: "asc" }]
  });
}

export async function getSubject(user: CurrentUser, subjectId: string) {
  await assertCanManageSubjects(user);
  const subject = await prisma.subject.findUnique({
    where: { id: subjectId },
    include: subjectInclude(user)
  });
  if (!subject) {
    throw notFound("Subject");
  }
  return subject;
}

export async function createSubject(user: CurrentUser, input: unknown) {
  await assertCanManageSubjects(user);
  const data = SubjectInputSchema.parse(input);
  return prisma.$transaction(async (transaction) => {
    const subject = await transaction.subject.create({
      data: {
        title: data.title,
        description: data.description,
        teachingLanguage: data.teachingLanguage,
        programmingLanguage: data.programmingLanguage,
        metadata: data.metadata as Prisma.InputJsonValue,
        createdById: user.id
      },
      include: subjectInclude(user)
    });
    await reconcileMediaAssetReferences(transaction, { subjectId: subject.id }, { description: subject.description }, { actorId: user.id });
    return subject;
  });
}

export async function deleteSubject(user: CurrentUser, subjectId: string) {
  await assertCanManageSubjects(user);
  return prisma.$transaction(async (tx) => {
    // A bank or course linking to this subject must acquire a conflicting foreign-key lock.
    const locked = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "Subject" WHERE id = ${subjectId} FOR UPDATE`;
    if (!locked.length) throw notFound("Subject");

    const { _count } = await tx.subject.findUniqueOrThrow({
      where: { id: subjectId },
      select: { _count: { select: { activityBanks: true, courses: true } } }
    });
    if (_count.activityBanks || _count.courses) {
      throw new AppError(409, "SUBJECT_IN_USE", "Only subjects with no activity banks or courses can be deleted.");
    }
    await reconcileMediaAssetReferences(tx, { subjectId }, {});
    await tx.subject.delete({ where: { id: subjectId } });
    return { ok: true };
  });
}

export async function updateSubject(user: CurrentUser, subjectId: string, input: unknown) {
  await assertCanManageSubjects(user);
  const data = SubjectUpdateSchema.parse(input);
  if (!data.knowledgeGraph) {
    return prisma.$transaction(async (transaction) => {
      const subject = await transaction.subject.update({
        where: { id: subjectId },
        data: {
          title: data.title,
          description: data.description,
          teachingLanguage: data.teachingLanguage,
          programmingLanguage: data.programmingLanguage,
          metadata: data.metadata as Prisma.InputJsonValue | undefined
        },
        include: subjectInclude(user)
      });
      await reconcileMediaAssetReferences(transaction, { subjectId }, { description: subject.description }, { actorId: user.id });
      return subject;
    });
  }
  const knowledgeGraph = data.knowledgeGraph;
  const allowedConceptDeletionIds = new Set(data.knowledgeGraphDeletions?.conceptIds ?? []);
  const allowedSkillDeletionIds = new Set(data.knowledgeGraphDeletions?.skillIds ?? []);
  const allowedMisconceptionDeletionIds = new Set(data.knowledgeGraphDeletions?.misconceptionIds ?? []);
  validateKnowledgeGraphDraft(knowledgeGraph);
  return prisma.$transaction(async (transaction) => {
    await transaction.subject.update({
      where: { id: subjectId },
      data: {
        title: data.title,
        description: data.description,
        teachingLanguage: data.teachingLanguage,
        programmingLanguage: data.programmingLanguage,
        metadata: data.metadata as Prisma.InputJsonValue | undefined
      }
    });
    const nextDescription = data.description ?? (await transaction.subject.findUniqueOrThrow({ where: { id: subjectId }, select: { description: true } })).description;
    await reconcileMediaAssetReferences(transaction, { subjectId }, { description: nextDescription }, { actorId: user.id });
    const storedConcepts = await transaction.subjectKnowledgeConcept.findMany({
      where: { subjectId, active: true },
      include: { skillRecords: { where: { active: true } }, misconceptionRecords: { where: { active: true } } }
    });
    const storedConceptIds = new Set(storedConcepts.map((concept) => concept.id));
    const submittedConceptIds = new Set(knowledgeGraph.concepts.map((concept) => concept.id));
    const omittedConceptIds = [...storedConceptIds].filter((conceptId) => !submittedConceptIds.has(conceptId));
    if (omittedConceptIds.some((conceptId) => !allowedConceptDeletionIds.has(conceptId))) {
      throw new AppError(409, "KNOWLEDGE_CONCEPT_DELETE_REQUIRES_CONFIRMATION", "Delete concepts through the confirmed concept deletion action before saving the graph.");
    }
    for (const conceptId of omittedConceptIds) {
      await transaction.bankActivityKnowledgeConcept.deleteMany({ where: { conceptId } });
      await transaction.activityKnowledgeConcept.deleteMany({ where: { conceptId } });
      await transaction.subjectKnowledgePrerequisite.deleteMany({
        where: { OR: [{ sourceConceptId: conceptId }, { requiredConceptId: conceptId }] }
      });
      await transaction.subjectKnowledgeSkill.updateMany({ where: { conceptId, active: true }, data: { active: false } });
      await transaction.subjectKnowledgeMisconception.updateMany({ where: { conceptId, active: true }, data: { active: false } });
      await transaction.subjectKnowledgeConcept.update({ where: { id: conceptId }, data: { active: false } });
    }
    const conceptIds = new Map<string, string>();
    for (const concept of knowledgeGraph.concepts) {
      const isStoredConcept = storedConceptIds.has(concept.id);
      const saved = isStoredConcept
        ? await transaction.subjectKnowledgeConcept.update({
          where: { id: concept.id },
          data: {
            title: concept.title,
            skills: concept.skillRecords?.map((skill) => skill.title).join("\n") ?? concept.skills,
            misconceptions: (concept.misconceptionRecords?.map((item) => item.title) ?? concept.misconceptions) as Prisma.InputJsonValue,
            positionX: concept.positionX,
            positionY: concept.positionY
          }
        })
        : await transaction.subjectKnowledgeConcept.create({
          data: {
          id: concept.id,
          subjectId,
          title: concept.title,
          skills: concept.skillRecords?.map((skill) => skill.title).join("\n") ?? concept.skills,
          misconceptions: (concept.misconceptionRecords?.map((item) => item.title) ?? concept.misconceptions) as Prisma.InputJsonValue,
          positionX: concept.positionX,
          positionY: concept.positionY
          }
        });
      conceptIds.set(concept.id, saved.id);
      if (concept.skillRecords) {
        const stored = storedConcepts.find((candidate) => candidate.id === concept.id);
        const submittedSkillIds = new Set(concept.skillRecords.map((skill) => skill.id));
        const omittedSkills = stored?.skillRecords.filter((skill) => !submittedSkillIds.has(skill.id)) ?? [];
        if (omittedSkills.some((skill) => !allowedSkillDeletionIds.has(skill.id))) {
          throw new AppError(409, "KNOWLEDGE_SKILL_DELETE_REQUIRES_CONFIRMATION", "Delete skills through the confirmed skill deletion action before saving the graph.");
        }
        for (const skill of omittedSkills) {
          await removeSubjectKnowledgeSkillFromCurrentLinks(transaction, concept.id, skill.id, skill.title);
          await transaction.subjectKnowledgeSkill.update({ where: { id: skill.id }, data: { active: false } });
        }
        const storedSkillIds = new Set(stored?.skillRecords.map((skill) => skill.id) ?? []);
        for (const skill of concept.skillRecords) {
          if (storedSkillIds.has(skill.id)) {
            await transaction.subjectKnowledgeSkill.update({ where: { id: skill.id }, data: { title: skill.title, position: skill.position, active: true } });
          } else {
            await transaction.subjectKnowledgeSkill.create({ data: { id: skill.id, subjectId, conceptId: saved.id, title: skill.title, position: skill.position, active: true } });
          }
        }
      }
      if (concept.misconceptionRecords) {
        const stored = storedConcepts.find((candidate) => candidate.id === concept.id);
        const submittedIds = new Set(concept.misconceptionRecords.map((item) => item.id));
        const omitted = stored?.misconceptionRecords.filter((item) => !submittedIds.has(item.id)) ?? [];
        if (omitted.some((item) => !allowedMisconceptionDeletionIds.has(item.id))) {
          throw new AppError(409, "KNOWLEDGE_MISCONCEPTION_DELETE_REQUIRES_CONFIRMATION", "Delete misconceptions through the confirmed misconception deletion action before saving the graph.");
        }
        for (const item of omitted) {
          await removeSubjectKnowledgeMisconceptionFromCurrentLinks(transaction, concept.id, item.id, item.title);
          await transaction.subjectKnowledgeMisconception.update({ where: { id: item.id }, data: { active: false } });
        }
        const storedIds = new Set(stored?.misconceptionRecords.map((item) => item.id) ?? []);
        for (const item of concept.misconceptionRecords) {
          if (storedIds.has(item.id)) {
            await transaction.subjectKnowledgeMisconception.update({ where: { id: item.id }, data: { title: item.title, position: item.position, active: true } });
          } else {
            await transaction.subjectKnowledgeMisconception.create({ data: { id: item.id, subjectId, conceptId: saved.id, title: item.title, position: item.position, active: true } });
          }
        }
      }
    }
    await transaction.subjectKnowledgePrerequisite.deleteMany({ where: { subjectId } });
    for (const prerequisite of knowledgeGraph.prerequisites) {
      await transaction.subjectKnowledgePrerequisite.create({
        data: {
          subjectId,
          sourceConceptId: conceptIds.get(prerequisite.sourceConceptId)!,
          requiredConceptId: conceptIds.get(prerequisite.requiredConceptId)!,
          sourceHandle: prerequisite.sourceHandle,
          targetHandle: prerequisite.targetHandle
        }
      });
    }
    return transaction.subject.findUniqueOrThrow({ where: { id: subjectId }, include: subjectInclude(user) });
  });
}

export async function createSubjectKnowledgeConcept(user: CurrentUser, subjectId: string, input: unknown) {
  await assertCanManageSubjectById(user, subjectId);
  const data = SubjectKnowledgeConceptInputSchema.parse(input);
  const { skillRecords: _skillRecords, misconceptionRecords: _misconceptionRecords, misconceptions, ...conceptData } = data;
  return prisma.subjectKnowledgeConcept.create({ data: { subjectId, ...conceptData, misconceptions: misconceptions as Prisma.InputJsonValue } });
}

export async function updateSubjectKnowledgeConcept(user: CurrentUser, subjectId: string, conceptId: string, input: unknown) {
  await assertCanManageSubjectById(user, subjectId);
  const concept = await prisma.subjectKnowledgeConcept.findFirst({ where: { id: conceptId, subjectId } });
  if (!concept) throw notFound("Knowledge concept");
  const data = SubjectKnowledgeConceptUpdateSchema.parse(input);
  const { skillRecords: _skillRecords, misconceptionRecords: _misconceptionRecords, misconceptions, ...conceptData } = data;
  return prisma.subjectKnowledgeConcept.update({ where: { id: conceptId }, data: { ...conceptData, misconceptions: misconceptions as Prisma.InputJsonValue | undefined } });
}

export async function deleteSubjectKnowledgeConcept(user: CurrentUser, subjectId: string, conceptId: string) {
  await assertCanManageSubjectById(user, subjectId);
  const concept = await prisma.subjectKnowledgeConcept.findFirst({ where: { id: conceptId, subjectId, active: true } });
  if (!concept) throw notFound("Knowledge concept");
  const impact = await getSubjectKnowledgeConceptDeletionImpact(user, subjectId, conceptId);
  return prisma.$transaction(async (transaction) => {
    await transaction.bankActivityKnowledgeConcept.deleteMany({ where: { conceptId } });
    await transaction.activityKnowledgeConcept.deleteMany({ where: { conceptId } });
    await transaction.subjectKnowledgePrerequisite.deleteMany({
      where: { OR: [{ sourceConceptId: conceptId }, { requiredConceptId: conceptId }] }
    });
    await transaction.subjectKnowledgeSkill.updateMany({ where: { conceptId, active: true }, data: { active: false } });
    await transaction.subjectKnowledgeMisconception.updateMany({ where: { conceptId, active: true }, data: { active: false } });
    await transaction.subjectKnowledgeConcept.update({ where: { id: conceptId }, data: { active: false } });
    return impact;
  });
}

export async function getSubjectKnowledgeConceptDeletionImpact(user: CurrentUser, subjectId: string, conceptId: string) {
  await assertCanManageSubjectById(user, subjectId);
  const concept = await prisma.subjectKnowledgeConcept.findFirst({
    where: { id: conceptId, subjectId, active: true },
    include: {
      skillRecords: { where: { active: true }, orderBy: { position: "asc" } },
      misconceptionRecords: { where: { active: true }, orderBy: { position: "asc" } },
      bankActivityLinks: { select: { bankActivityId: true } },
      activityLinks: { select: { activityId: true } },
      activityVersionLinks: { select: { activityVersionId: true } }
    }
  });
  if (!concept) throw notFound("Knowledge concept");
  return {
    conceptId,
    skillCount: concept.skillRecords.length,
    misconceptionCount: concept.misconceptionRecords.length,
    bankActivityCount: new Set(concept.bankActivityLinks.map((link) => link.bankActivityId)).size,
    courseActivityCount: new Set(concept.activityLinks.map((link) => link.activityId)).size,
    historicalVersionCount: new Set(concept.activityVersionLinks.map((link) => link.activityVersionId)).size
  };
}

export async function getSubjectKnowledgeSkillDeletionImpact(user: CurrentUser, subjectId: string, conceptId: string, skillId: string) {
  await assertCanManageSubjectById(user, subjectId);
  const skill = await prisma.subjectKnowledgeSkill.findFirst({ where: { id: skillId, conceptId, subjectId, active: true } });
  if (!skill) throw notFound("Knowledge skill");
  const concept = await prisma.subjectKnowledgeConcept.findUniqueOrThrow({
    where: { id: conceptId },
    include: {
      skillRecords: { where: { active: true }, orderBy: { position: "asc" } },
      bankActivityLinks: true,
      activityLinks: true,
      activityVersionLinks: true
    }
  });
  const referencesSkill = (link: { selectsAllSkills: boolean; selectedSkillIds: unknown; selectedSkills: unknown }) =>
    link.selectsAllSkills || jsonStringArray(link.selectedSkillIds).includes(skillId) || jsonStringArray(link.selectedSkills).includes(skill.title);
  const historicalReferencesSkill = (link: { selectedSkillIds: unknown; selectedSkills: unknown }) =>
    jsonStringArray(link.selectedSkillIds).includes(skillId) || jsonStringArray(link.selectedSkills).includes(skill.title);
  return {
    skill: { id: skill.id, title: skill.title },
    replacementSkills: concept.skillRecords.filter((candidate) => candidate.id !== skillId).map((candidate) => ({ id: candidate.id, title: candidate.title })),
    bankActivityCount: new Set(concept.bankActivityLinks.filter(referencesSkill).map((link) => link.bankActivityId)).size,
    courseActivityCount: new Set(concept.activityLinks.filter(referencesSkill).map((link) => link.activityId)).size,
    historicalVersionCount: new Set(concept.activityVersionLinks.filter(historicalReferencesSkill).map((link) => link.activityVersionId)).size
  };
}

export async function deleteSubjectKnowledgeSkill(user: CurrentUser, subjectId: string, conceptId: string, skillId: string, input: unknown) {
  await assertCanManageSubjectById(user, subjectId);
  const data = SubjectKnowledgeSkillDeletionSchema.parse(input);
  const impact = await getSubjectKnowledgeSkillDeletionImpact(user, subjectId, conceptId, skillId);
  const replacement = data.mode === "replace"
    ? await prisma.subjectKnowledgeSkill.findFirst({ where: { id: data.replacementSkillId, conceptId, subjectId, active: true } })
    : null;
  if (data.mode === "replace" && (!replacement || replacement.id === skillId)) {
    throw new AppError(400, "INVALID_REPLACEMENT_SKILL", "Choose another active skill from this concept.");
  }
  await prisma.$transaction(async (transaction) => {
    const skill = await transaction.subjectKnowledgeSkill.findUniqueOrThrow({ where: { id: skillId } });
    await removeSubjectKnowledgeSkillFromCurrentLinks(transaction, conceptId, skillId, skill.title, replacement);
    await transaction.subjectKnowledgeSkill.update({ where: { id: skillId }, data: { active: false } });
    const remaining = await transaction.subjectKnowledgeSkill.findMany({ where: { conceptId, active: true }, orderBy: { position: "asc" } });
    await transaction.subjectKnowledgeConcept.update({ where: { id: conceptId }, data: { skills: remaining.map((item) => item.title).join("\n") } });
  });
  return impact;
}

async function removeSubjectKnowledgeSkillFromCurrentLinks(
  transaction: Prisma.TransactionClient,
  conceptId: string,
  skillId: string,
  skillTitle: string,
  replacement?: { id: string; title: string } | null
) {
  const updateLinks = async (
    links: Array<{ bankActivityId?: string; activityId?: string; selectsAllSkills: boolean; selectedSkillIds: unknown; selectedSkills: unknown; selectedMisconceptionIds: unknown; selectedMisconceptions: unknown }>,
    kind: "bank" | "activity"
  ) => {
    for (const link of links) {
      if (link.selectsAllSkills) continue;
      const ids = jsonStringArray(link.selectedSkillIds);
      const titles = jsonStringArray(link.selectedSkills);
      if (!ids.includes(skillId) && !titles.includes(skillTitle)) continue;
      const nextIds = [...new Set(ids.filter((id) => id !== skillId).concat(replacement ? [replacement.id] : []))];
      const nextTitles = [...new Set(titles.filter((title) => title !== skillTitle).concat(replacement ? [replacement.title] : []))];
      const where = kind === "bank"
        ? { bankActivityId_conceptId: { bankActivityId: link.bankActivityId!, conceptId } }
        : { activityId_conceptId: { activityId: link.activityId!, conceptId } };
      const hasOtherTargets = jsonStringArray(link.selectedMisconceptionIds).length || jsonStringArray(link.selectedMisconceptions).length;
      if (!nextIds.length && !nextTitles.length && !hasOtherTargets) {
        if (kind === "bank") await transaction.bankActivityKnowledgeConcept.delete({ where: where as never });
        else await transaction.activityKnowledgeConcept.delete({ where: where as never });
      } else if (kind === "bank") {
        await transaction.bankActivityKnowledgeConcept.update({ where: where as never, data: { selectedSkillIds: nextIds, selectedSkills: nextTitles } });
      } else {
        await transaction.activityKnowledgeConcept.update({ where: where as never, data: { selectedSkillIds: nextIds, selectedSkills: nextTitles } });
      }
    }
  };
  const concept = await transaction.subjectKnowledgeConcept.findUniqueOrThrow({
    where: { id: conceptId }, include: { bankActivityLinks: true, activityLinks: true }
  });
  await updateLinks(concept.bankActivityLinks, "bank");
  await updateLinks(concept.activityLinks, "activity");
}

export async function getSubjectKnowledgeMisconceptionDeletionImpact(user: CurrentUser, subjectId: string, conceptId: string, misconceptionId: string) {
  await assertCanManageSubjectById(user, subjectId);
  const misconception = await prisma.subjectKnowledgeMisconception.findFirst({ where: { id: misconceptionId, conceptId, subjectId, active: true } });
  if (!misconception) throw notFound("Knowledge misconception");
  const concept = await prisma.subjectKnowledgeConcept.findUniqueOrThrow({
    where: { id: conceptId },
    include: {
      misconceptionRecords: { where: { active: true }, orderBy: { position: "asc" } },
      bankActivityLinks: true,
      activityLinks: true,
      activityVersionLinks: true
    }
  });
  const references = (link: { selectsAllSkills: boolean; selectedMisconceptionIds: unknown; selectedMisconceptions: unknown }) =>
    link.selectsAllSkills || jsonStringArray(link.selectedMisconceptionIds).includes(misconceptionId) || jsonStringArray(link.selectedMisconceptions).includes(misconception.title);
  const historicalReferences = (link: { selectedMisconceptionIds: unknown; selectedMisconceptions: unknown }) =>
    jsonStringArray(link.selectedMisconceptionIds).includes(misconceptionId) || jsonStringArray(link.selectedMisconceptions).includes(misconception.title);
  return {
    misconception: { id: misconception.id, title: misconception.title },
    replacementMisconceptions: concept.misconceptionRecords.filter((candidate) => candidate.id !== misconceptionId).map((candidate) => ({ id: candidate.id, title: candidate.title })),
    bankActivityCount: new Set(concept.bankActivityLinks.filter(references).map((link) => link.bankActivityId)).size,
    courseActivityCount: new Set(concept.activityLinks.filter(references).map((link) => link.activityId)).size,
    historicalVersionCount: new Set(concept.activityVersionLinks.filter(historicalReferences).map((link) => link.activityVersionId)).size
  };
}

export async function deleteSubjectKnowledgeMisconception(user: CurrentUser, subjectId: string, conceptId: string, misconceptionId: string, input: unknown) {
  await assertCanManageSubjectById(user, subjectId);
  const data = SubjectKnowledgeMisconceptionDeletionSchema.parse(input);
  const impact = await getSubjectKnowledgeMisconceptionDeletionImpact(user, subjectId, conceptId, misconceptionId);
  const replacement = data.mode === "replace"
    ? await prisma.subjectKnowledgeMisconception.findFirst({ where: { id: data.replacementMisconceptionId, conceptId, subjectId, active: true } })
    : null;
  if (data.mode === "replace" && (!replacement || replacement.id === misconceptionId)) {
    throw new AppError(400, "INVALID_REPLACEMENT_MISCONCEPTION", "Choose another active misconception from this concept.");
  }
  await prisma.$transaction(async (transaction) => {
    const misconception = await transaction.subjectKnowledgeMisconception.findUniqueOrThrow({ where: { id: misconceptionId } });
    await removeSubjectKnowledgeMisconceptionFromCurrentLinks(transaction, conceptId, misconceptionId, misconception.title, replacement);
    await transaction.subjectKnowledgeMisconception.update({ where: { id: misconceptionId }, data: { active: false } });
    const remaining = await transaction.subjectKnowledgeMisconception.findMany({ where: { conceptId, active: true }, orderBy: { position: "asc" } });
    await transaction.subjectKnowledgeConcept.update({ where: { id: conceptId }, data: { misconceptions: remaining.map((item) => item.title) } });
  });
  return impact;
}

async function removeSubjectKnowledgeMisconceptionFromCurrentLinks(
  transaction: Prisma.TransactionClient,
  conceptId: string,
  misconceptionId: string,
  misconceptionTitle: string,
  replacement?: { id: string; title: string } | null
) {
  const updateLinks = async (
    links: Array<{
      bankActivityId?: string;
      activityId?: string;
      selectsAllSkills: boolean;
      selectedSkills: unknown;
      selectedSkillIds: unknown;
      selectedMisconceptions: unknown;
      selectedMisconceptionIds: unknown;
    }>,
    kind: "bank" | "activity"
  ) => {
    for (const link of links) {
      if (link.selectsAllSkills) continue;
      const ids = jsonStringArray(link.selectedMisconceptionIds);
      const titles = jsonStringArray(link.selectedMisconceptions);
      if (!ids.includes(misconceptionId) && !titles.includes(misconceptionTitle)) continue;
      const nextIds = [...new Set(ids.filter((id) => id !== misconceptionId).concat(replacement ? [replacement.id] : []))];
      const nextTitles = [...new Set(titles.filter((title) => title !== misconceptionTitle).concat(replacement ? [replacement.title] : []))];
      const where = kind === "bank"
        ? { bankActivityId_conceptId: { bankActivityId: link.bankActivityId!, conceptId } }
        : { activityId_conceptId: { activityId: link.activityId!, conceptId } };
      const hasOtherTargets = jsonStringArray(link.selectedSkillIds).length || jsonStringArray(link.selectedSkills).length;
      if (!nextIds.length && !nextTitles.length && !hasOtherTargets) {
        if (kind === "bank") await transaction.bankActivityKnowledgeConcept.delete({ where: where as never });
        else await transaction.activityKnowledgeConcept.delete({ where: where as never });
      } else if (kind === "bank") {
        await transaction.bankActivityKnowledgeConcept.update({ where: where as never, data: { selectedMisconceptionIds: nextIds, selectedMisconceptions: nextTitles } });
      } else {
        await transaction.activityKnowledgeConcept.update({ where: where as never, data: { selectedMisconceptionIds: nextIds, selectedMisconceptions: nextTitles } });
      }
    }
  };
  const concept = await transaction.subjectKnowledgeConcept.findUniqueOrThrow({
    where: { id: conceptId }, include: { bankActivityLinks: true, activityLinks: true }
  });
  await updateLinks(concept.bankActivityLinks, "bank");
  await updateLinks(concept.activityLinks, "activity");
}

function jsonStringArray(value: unknown) {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

export async function createSubjectKnowledgePrerequisite(user: CurrentUser, subjectId: string, input: unknown) {
  await assertCanManageSubjectById(user, subjectId);
  const data = SubjectKnowledgePrerequisiteInputSchema.parse(input);
  const conceptCount = await prisma.subjectKnowledgeConcept.count({
    where: { subjectId, id: { in: [data.sourceConceptId, data.requiredConceptId] } }
  });
  if (conceptCount !== 2) throw new AppError(400, "INVALID_KNOWLEDGE_CONCEPT", "Both concepts must belong to this subject.");
  const existing = await prisma.subjectKnowledgePrerequisite.findUnique({
    where: { sourceConceptId_requiredConceptId: {
      sourceConceptId: data.sourceConceptId,
      requiredConceptId: data.requiredConceptId
    } }
  });
  if (existing) throw new AppError(409, "KNOWLEDGE_PREREQUISITE_EXISTS", "This prerequisite already exists.");
  const prerequisites = await prisma.subjectKnowledgePrerequisite.findMany({
    where: { subjectId }, select: { sourceConceptId: true, requiredConceptId: true }
  });
  const outgoing = new Map<string, string[]>();
  for (const prerequisite of prerequisites) {
    outgoing.set(prerequisite.sourceConceptId, [...(outgoing.get(prerequisite.sourceConceptId) ?? []), prerequisite.requiredConceptId]);
  }
  const pending = [data.requiredConceptId];
  const visited = new Set<string>();
  while (pending.length) {
    const conceptId = pending.pop()!;
    if (conceptId === data.sourceConceptId) {
      throw new AppError(409, "KNOWLEDGE_PREREQUISITE_CYCLE", "This prerequisite would create a cycle.");
    }
    if (visited.has(conceptId)) continue;
    visited.add(conceptId);
    pending.push(...(outgoing.get(conceptId) ?? []));
  }
  return prisma.subjectKnowledgePrerequisite.create({ data: { subjectId, ...data } });
}

export async function deleteSubjectKnowledgePrerequisite(user: CurrentUser, subjectId: string, prerequisiteId: string) {
  await assertCanManageSubjectById(user, subjectId);
  const prerequisite = await prisma.subjectKnowledgePrerequisite.findFirst({ where: { id: prerequisiteId, subjectId } });
  if (!prerequisite) throw notFound("Knowledge prerequisite");
  await prisma.subjectKnowledgePrerequisite.delete({ where: { id: prerequisiteId } });
}

export async function generateSubjectKnowledgeGraph(user: CurrentUser, subjectId: string, input: unknown) {
  await assertCanManageSubjectById(user, subjectId);
  const data = SubjectKnowledgeGraphGenerationInputSchema.parse(input);
  const subject = await prisma.subject.findUnique({ where: { id: subjectId }, select: { title: true, teachingLanguage: true } });
  if (!subject) throw notFound("Subject");

  const graph = await generateValidSubjectKnowledgeGraph({
    user,
    title: subject.title,
    description: data.description,
    directions: data.directions,
    locale: data.teachingLanguage ?? SubjectTeachingLanguageSchema.parse(subject.teachingLanguage),
    maxConcepts: data.maxConcepts,
    mode: data.mode,
    existingGraph: data.mode === "iterate" && data.existingGraph ? {
      concepts: data.existingGraph.concepts.map((concept) => ({
        key: concept.id,
        title: concept.title,
        skills: concept.skills,
        misconceptions: concept.misconceptionRecords?.map((item) => item.title) ?? concept.misconceptions
      })),
      prerequisites: data.existingGraph.prerequisites.map((edge) => ({
        sourceKey: edge.sourceConceptId,
        requiredKey: edge.requiredConceptId
      }))
    } : undefined
  });
  const positions = layoutGeneratedKnowledgeGraph(graph);
  const existingConcepts = new Map(
    (data.mode === "iterate" ? data.existingGraph?.concepts ?? [] : []).map((concept) => [concept.id, concept])
  );
  const concepts = graph.concepts.map((concept) => {
    const position = positions.get(concept.key) ?? { x: 0, y: 0 };
    const skillTitles = concept.skills.split(/\r?\n/).map((skill) => skill.trim()).filter(Boolean);
    const existingConcept = existingConcepts.get(concept.key);
    const conceptId = existingConcept?.id ?? `generated-concept-${randomUUID()}`;
    const unusedExistingSkills = [...(existingConcept?.skillRecords ?? [])];
    const unusedExistingMisconceptions = [...(existingConcept?.misconceptionRecords ?? [])];
    return {
      id: conceptId,
      subjectId,
      title: concept.title,
      skills: concept.skills,
      misconceptions: concept.misconceptions,
      active: true,
      skillRecords: skillTitles.map((title, skillIndex) => ({
        id: takeExistingSkillId(unusedExistingSkills, title) ?? `generated-skill-${randomUUID()}`,
        subjectId,
        conceptId,
        title,
        position: skillIndex,
        active: true
      })),
      misconceptionRecords: concept.misconceptions.map((title, misconceptionIndex) => ({
        id: takeExistingKnowledgeItemId(unusedExistingMisconceptions, title) ?? `generated-misconception-${randomUUID()}`,
        subjectId,
        conceptId,
        title,
        position: misconceptionIndex,
        active: true
      })),
      positionX: position.x,
      positionY: position.y
    };
  });
  const conceptIds = new Map(graph.concepts.map((concept, index) => [concept.key, concepts[index]!.id]));
  const prerequisites = graph.prerequisites.map((prerequisite) => ({
    id: `generated-prerequisite-${randomUUID()}`,
    subjectId,
    sourceConceptId: conceptIds.get(prerequisite.sourceKey)!,
    requiredConceptId: conceptIds.get(prerequisite.requiredKey)!,
    sourceHandle: null,
    targetHandle: null
  }));
  return { concepts, prerequisites };
}

function takeExistingSkillId(skills: Array<{ id: string; title: string }>, title: string) {
  const index = skills.findIndex((skill) => skill.title === title);
  if (index < 0) return undefined;
  return skills.splice(index, 1)[0]!.id;
}

function takeExistingKnowledgeItemId(items: Array<{ id: string; title: string }>, title: string) {
  const index = items.findIndex((item) => item.title === title);
  if (index < 0) return undefined;
  return items.splice(index, 1)[0]!.id;
}

function validateKnowledgeGraphDraft(graph: ReturnType<typeof SubjectKnowledgeGraphDraftSchema.parse>) {
  const conceptIds = new Set<string>();
  for (const concept of graph.concepts) {
    if (conceptIds.has(concept.id)) throw new AppError(400, "DUPLICATE_KNOWLEDGE_CONCEPT", "Knowledge concept identifiers must be unique.");
    conceptIds.add(concept.id);
  }
  const edgeKeys = new Set<string>();
  const outgoing = new Map<string, string[]>();
  for (const prerequisite of graph.prerequisites) {
    if (!conceptIds.has(prerequisite.sourceConceptId) || !conceptIds.has(prerequisite.requiredConceptId)) {
      throw new AppError(400, "INVALID_KNOWLEDGE_CONCEPT", "Every prerequisite must reference concepts in this graph.");
    }
    if (prerequisite.sourceConceptId === prerequisite.requiredConceptId) {
      throw new AppError(400, "KNOWLEDGE_PREREQUISITE_SELF_LINK", "A concept cannot require itself.");
    }
    const edgeKey = `${prerequisite.sourceConceptId}\u0000${prerequisite.requiredConceptId}`;
    if (edgeKeys.has(edgeKey)) throw new AppError(400, "DUPLICATE_KNOWLEDGE_PREREQUISITE", "Knowledge prerequisites must be unique.");
    edgeKeys.add(edgeKey);
    outgoing.set(prerequisite.sourceConceptId, [...(outgoing.get(prerequisite.sourceConceptId) ?? []), prerequisite.requiredConceptId]);
  }
  for (const startId of conceptIds) {
    const pending = [...(outgoing.get(startId) ?? [])];
    const visited = new Set<string>();
    while (pending.length) {
      const conceptId = pending.pop()!;
      if (conceptId === startId) throw new AppError(400, "KNOWLEDGE_PREREQUISITE_CYCLE", "Knowledge prerequisites cannot contain a cycle.");
      if (visited.has(conceptId)) continue;
      visited.add(conceptId);
      pending.push(...(outgoing.get(conceptId) ?? []));
    }
  }
}

async function generateValidSubjectKnowledgeGraph(input: {
  user: CurrentUser;
  title: string;
  description: string;
  directions: string;
  locale: "en" | "fr" | "zh" | "ar";
  maxConcepts: number;
  mode: "new" | "iterate";
  existingGraph?: GeneratedKnowledgeGraph;
}) {
  let issues = "";
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    const response = await generateQuestionAuthoringText(input.user, {
      systemPrompt: [
        "You design concise prerequisite knowledge graphs for educators.",
        "Return JSON only, with no Markdown fences or commentary.",
        `Write concept titles, skills, and misconceptions in locale '${input.locale}'.`,
        "For each concept, skills is a newline-delimited string, with exactly one skill per non-empty line.",
        "A skill is something the learner can perform or an observable learning goal. Write each skill as a concise, assessable action—not as a topic summary, definition, or vague statement such as 'understand'.",
        "Every concept must include at least one skill.",
        "For each concept, misconceptions is an array of concise, specific wrong beliefs a learner may hold. Use an empty array only when there is no meaningful misconception; do not restate missing knowledge or ordinary mistakes.",
        `Use no more than ${input.maxConcepts} concepts; fewer concepts are preferred when sufficient.`,
        "The required shape is: {\"concepts\":[{\"key\":\"stable-short-key\",\"title\":\"...\",\"skills\":\"perform observable skill one\\nperform observable skill two\",\"misconceptions\":[\"specific wrong belief\"]}],\"prerequisites\":[{\"sourceKey\":\"concept-that-requires\",\"requiredKey\":\"required-concept\"}]}.",
        "Every prerequisite must point from the concept that requires knowledge to the required concept.",
        "Do not create cycles, self-links, duplicate concepts, or duplicate prerequisites.",
        input.mode === "iterate"
          ? "Revise the supplied graph according to the teacher directions. Return the complete resulting graph, including unchanged concepts and prerequisites that should remain. Reuse existing concept keys whenever a concept remains."
          : "Create a completely new graph from scratch. Do not assume or preserve any prior graph."
      ].join("\n"),
      userPrompt: [
        `Subject title: ${input.title}`,
        `Subject description: ${input.description}`,
        input.mode === "iterate" ? `Current knowledge graph: ${JSON.stringify(input.existingGraph)}` : "Current knowledge graph: intentionally ignored.",
        input.directions.trim() ? `Additional teacher directions: ${input.directions.trim()}` : "Additional teacher directions: none.",
        issues
          ? `The previous response was invalid. Correct these issues: ${issues}`
          : input.mode === "iterate"
            ? "Apply the requested changes and return the full revised graph."
            : "Create the smallest useful prerequisite graph for this subject."
      ].join("\n\n"),
      maxOutputTokens: Math.min(8000, 1200 + input.maxConcepts * 180)
    });
    try {
      const graph = parseGeneratedKnowledgeGraph(response);
      const validationIssues = validateGeneratedKnowledgeGraph(graph, input.maxConcepts);
      if (!validationIssues.length) return graph;
      issues = validationIssues.join("; ");
    } catch (error) {
      issues = error instanceof Error ? error.message : "The response was not valid JSON.";
    }
  }
  throw new AppError(422, "KNOWLEDGE_GRAPH_GENERATION_INVALID", `The AI could not produce a valid knowledge graph: ${issues}`);
}

function parseGeneratedKnowledgeGraph(response: string): GeneratedKnowledgeGraph {
  const start = response.indexOf("{");
  const end = response.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("The response did not contain a JSON object.");
  const value = JSON.parse(response.slice(start, end + 1)) as Record<string, unknown>;
  if (!Array.isArray(value.concepts) || !Array.isArray(value.prerequisites)) throw new Error("The JSON must contain concepts and prerequisites arrays.");
  return {
    concepts: value.concepts.map((entry) => {
      const concept = entry as Record<string, unknown>;
      return {
        key: String(concept.key ?? "").trim(),
        title: String(concept.title ?? "").trim(),
        skills: String(concept.skills ?? "").split(/\r?\n/).map((skill) => skill.trim()).filter(Boolean).join("\n"),
        misconceptions: Array.isArray(concept.misconceptions)
          ? concept.misconceptions.map((item) => String(item).trim()).filter(Boolean)
          : []
      };
    }),
    prerequisites: value.prerequisites.map((entry) => {
      const prerequisite = entry as Record<string, unknown>;
      return {
        sourceKey: String(prerequisite.sourceKey ?? "").trim(),
        requiredKey: String(prerequisite.requiredKey ?? "").trim()
      };
    })
  };
}

function validateGeneratedKnowledgeGraph(graph: GeneratedKnowledgeGraph, maxConcepts: number) {
  const issues: string[] = [];
  if (!graph.concepts.length) issues.push("At least one concept is required");
  if (graph.concepts.length > maxConcepts) issues.push(`The graph exceeds the maximum of ${maxConcepts} concepts`);
  const keys = new Set<string>();
  for (const concept of graph.concepts) {
    if (!concept.key || !concept.title) issues.push("Every concept needs a key and title");
    if (!concept.skills.split(/\r?\n/).some((skill) => skill.trim())) issues.push(`Concept '${concept.key}' needs at least one observable skill`);
    if (concept.title.length > 160 || concept.skills.length > 4000 || concept.misconceptions.length > 200 || concept.misconceptions.some((item) => item.length > 1000)) issues.push(`Concept '${concept.key}' is too long`);
    if (keys.has(concept.key)) issues.push(`Duplicate concept key '${concept.key}'`);
    keys.add(concept.key);
  }
  const edgeKeys = new Set<string>();
  const outgoing = new Map<string, string[]>();
  for (const prerequisite of graph.prerequisites) {
    if (!keys.has(prerequisite.sourceKey) || !keys.has(prerequisite.requiredKey)) issues.push("Every prerequisite must reference existing concepts");
    if (prerequisite.sourceKey === prerequisite.requiredKey) issues.push("A concept cannot require itself");
    const edgeKey = `${prerequisite.sourceKey}\u0000${prerequisite.requiredKey}`;
    if (edgeKeys.has(edgeKey)) issues.push("Duplicate prerequisite");
    edgeKeys.add(edgeKey);
    outgoing.set(prerequisite.sourceKey, [...(outgoing.get(prerequisite.sourceKey) ?? []), prerequisite.requiredKey]);
  }
  for (const startKey of keys) {
    const pending = [...(outgoing.get(startKey) ?? [])];
    const visited = new Set<string>();
    while (pending.length) {
      const key = pending.pop()!;
      if (key === startKey) { issues.push("The prerequisites contain a cycle"); break; }
      if (visited.has(key)) continue;
      visited.add(key);
      pending.push(...(outgoing.get(key) ?? []));
    }
  }
  return [...new Set(issues)];
}

function layoutGeneratedKnowledgeGraph(graph: GeneratedKnowledgeGraph) {
  const requiredBySource = new Map<string, string[]>();
  for (const prerequisite of graph.prerequisites) {
    requiredBySource.set(prerequisite.sourceKey, [...(requiredBySource.get(prerequisite.sourceKey) ?? []), prerequisite.requiredKey]);
  }
  const levels = new Map<string, number>();
  const getLevel = (key: string): number => {
    if (levels.has(key)) return levels.get(key)!;
    const level = Math.max(0, ...(requiredBySource.get(key) ?? []).map((requiredKey) => getLevel(requiredKey) + 1));
    levels.set(key, level);
    return level;
  };
  graph.concepts.forEach((concept) => getLevel(concept.key));
  const byLevel = new Map<number, GeneratedKnowledgeConcept[]>();
  for (const concept of graph.concepts) byLevel.set(levels.get(concept.key)!, [...(byLevel.get(levels.get(concept.key)!) ?? []), concept]);
  const positions = new Map<string, { x: number; y: number }>();
  for (const [level, concepts] of byLevel) {
    concepts.forEach((concept, index) => positions.set(concept.key, { x: 80 + index * 240, y: 80 + level * 170 }));
  }
  return positions;
}

export async function listActivityBanks(user: CurrentUser, subjectId?: string) {
  await assertCanBrowseActivityBanks(user);
  const banks = await prisma.activityBank.findMany({
    where: { ...visibleBankFilter(user), subjectId },
    include: {
      grants: viewerGrant(user),
      _count: bankCollaboratorCount,
      subject: { include: { knowledgeConcepts: { where: { active: true }, include: { skillRecords: { where: { active: true }, orderBy: { position: "asc" } }, misconceptionRecords: { where: { active: true }, orderBy: { position: "asc" } } }, orderBy: { createdAt: "asc" } }, knowledgePrerequisites: { orderBy: { createdAt: "asc" } } } },
      owner: { select: { id: true, email: true, name: true } },
      activities: {
        where: { bankTestItem: null },
        include: { activityType: true, currentVersion: true },
        orderBy: [{ position: "asc" as const }, { createdAt: "asc" as const }]
      }
    },
    orderBy: [{ updatedAt: "desc" }, { createdAt: "desc" }]
  });
  return banks.map(({ grants, _count, ...bank }) => ({
    ...bank,
    ...bankPermissions(user, { ownerId: bank.ownerId, grants }),
    collaboratorCount: _count.grants
  }));
}

export async function getActivityBank(user: CurrentUser, activityBankId: string) {
  const permissions = await assertCanViewActivityBank(user, activityBankId);
  const bank = await prisma.activityBank.findUnique({
    where: { id: activityBankId },
    include: {
      subject: { include: { knowledgeConcepts: { where: { active: true }, include: { skillRecords: { where: { active: true }, orderBy: { position: "asc" } }, misconceptionRecords: { where: { active: true }, orderBy: { position: "asc" } } }, orderBy: { createdAt: "asc" } }, knowledgePrerequisites: { orderBy: { createdAt: "asc" } } } },
      owner: { select: { id: true, email: true, name: true } },
      folders: { orderBy: [{ parentId: "asc" }, { position: "asc" }, { createdAt: "asc" }] },
      activities: {
        where: { bankTestItem: null },
        include: {
          activityType: true,
          currentVersion: true,
          knowledgeConcepts: { include: { concept: true } },
          versions: { where: { lifecycle: "published" }, orderBy: { versionNumber: "desc" } }
        },
        orderBy: [{ position: "asc" }, { createdAt: "asc" }]
      }
    }
  });
  if (!bank) {
    throw notFound("Activity bank");
  }
  const conceptActivityCounts = Object.fromEntries(
    (bank.subject?.knowledgeConcepts ?? []).map((concept) => [
      concept.id,
      bank.activities.filter((activity) => activity.knowledgeConcepts.some((selection) => selection.conceptId === concept.id)).length
    ])
  );
  return { ...bank, ...permissions, conceptActivityCounts };
}

export async function createActivityBank(user: CurrentUser, input: unknown) {
  await assertCanCreateActivityBank(user);
  const data = ActivityBankInputSchema.parse(input);
  const ownerId = isAdmin(user) && data.ownerId ? data.ownerId : user.id;

  return prisma.activityBank.create({
    data: {
      subjectId: data.subjectId,
      title: data.title,
      description: data.description,
      ownerId,
      metadata: data.metadata as Prisma.InputJsonValue
    },
    include: {
      subject: { include: { knowledgeConcepts: { where: { active: true }, include: { skillRecords: { where: { active: true }, orderBy: { position: "asc" } }, misconceptionRecords: { where: { active: true }, orderBy: { position: "asc" } } }, orderBy: { createdAt: "asc" } }, knowledgePrerequisites: { orderBy: { createdAt: "asc" } } } },
      owner: { select: { id: true, email: true, name: true } },
      folders: { orderBy: [{ parentId: "asc" as const }, { position: "asc" as const }, { createdAt: "asc" as const }] },
      activities: {
        where: { bankTestItem: null },
        include: { activityType: true, currentVersion: true, knowledgeConcepts: { include: { concept: true } } },
        orderBy: [{ position: "asc" as const }, { createdAt: "asc" as const }]
      }
    }
  });
}

export async function updateActivityBank(user: CurrentUser, activityBankId: string, input: unknown) {
  const bank = await prisma.activityBank.findUnique({ where: { id: activityBankId } });
  if (!bank) {
    throw notFound("Activity bank");
  }
  await assertCanManageActivityBank(user, activityBankId, "canManage");

  const data = ActivityBankUpdateSchema.parse(input);
  if (data.subjectId && data.subjectId !== bank.subjectId) {
    const activityCount = await prisma.bankActivity.count({ where: { bankId: activityBankId } });
    if (activityCount) {
      throw new AppError(409, "ACTIVITY_BANK_SUBJECT_LOCKED", "The subject cannot be changed while the activity bank contains activities.", {
        activityCount
      });
    }
  }
  return prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM "ActivityBank" WHERE id = ${activityBankId} FOR UPDATE`;
    const { ownerId } = await requireBankAccess(user, activityBankId, "canManage", tx);
    if (isAdmin(user) && data.ownerId && data.ownerId !== ownerId) {
      await tx.activityBankGrant.deleteMany({ where: { bankId: activityBankId, userId: data.ownerId } });
      await recordBankEvent(tx, user, activityBankId, "owner", bank, { before: ownerId, after: data.ownerId });
    } else {
      await recordBankEvent(tx, user, activityBankId, "settings", bank);
    }
    return tx.activityBank.update({
      where: { id: activityBankId },
      data: {
        subjectId: data.subjectId,
        title: data.title,
        description: data.description,
        ownerId: isAdmin(user) ? data.ownerId : undefined,
        metadata: data.metadata as Prisma.InputJsonValue | undefined
      },
      include: {
        subject: { include: { knowledgeConcepts: { where: { active: true }, include: { skillRecords: { where: { active: true }, orderBy: { position: "asc" } }, misconceptionRecords: { where: { active: true }, orderBy: { position: "asc" } } }, orderBy: { createdAt: "asc" } }, knowledgePrerequisites: { orderBy: { createdAt: "asc" } } } },
        owner: { select: { id: true, email: true, name: true } },
        folders: { orderBy: [{ parentId: "asc" as const }, { position: "asc" as const }, { createdAt: "asc" as const }] },
        activities: {
          where: { bankTestItem: null },
          include: { activityType: true, currentVersion: true, knowledgeConcepts: { include: { concept: true } } },
          orderBy: [{ position: "asc" as const }, { createdAt: "asc" as const }]
        }
      }
    });
  });
}

export async function deleteActivityBank(user: CurrentUser, activityBankId: string, input: unknown) {
  const data = ActivityBankDeleteSchema.parse(input);
  const bank = await prisma.activityBank.findUnique({
    where: { id: activityBankId },
    include: {
      activities: {
        select: { id: true, position: true, activityType: { select: { key: true } }, bankTestItem: { select: { id: true } } },
        orderBy: [{ position: "asc" }, { createdAt: "asc" }]
      }
    }
  });
  if (!bank) throw notFound("Activity bank");
  await assertCanManageActivityBank(user, activityBankId, "canManage");
  const topLevelActivityCount = bank.activities.filter((activity) => !activity.bankTestItem).length;

  if (data.action === "delete" && bank.activities.length && !data.force) {
    throw new AppError(
      409,
      "ACTIVITY_BANK_NOT_EMPTY",
      "This activity bank contains activities. Confirm again to delete the bank and all its contents.",
      { activityCount: topLevelActivityCount }
    );
  }

  if (data.action === "move") {
    if (data.targetActivityBankId === activityBankId) {
      throw new AppError(400, "INVALID_ACTIVITY_BANK_DESTINATION", "Choose a different destination activity bank.");
    }
    const destination = await prisma.activityBank.findUnique({ where: { id: data.targetActivityBankId! } });
    if (!destination) throw notFound("Destination activity bank");
    await assertCanManageActivityBank(user, destination.id, "canCreate");
    if (destination.subjectId !== bank.subjectId) {
      throw new AppError(400, "ACTIVITY_BANK_SUBJECT_MISMATCH", "Activities can only be moved to a bank under the same subject.");
    }

    await prisma.$transaction(async (transaction) => {
      const startingPosition = await nextBankItemPosition(transaction, destination.id, null);
      let topLevelOffset = 0;
      for (const activity of bank.activities) {
        await transaction.bankActivity.update({
          where: { id: activity.id },
          data: activity.bankTestItem
            ? { bankId: destination.id, folderId: null }
            : { bankId: destination.id, folderId: null, position: startingPosition + topLevelOffset++ }
        });
      }
      await recordBankEvent(transaction, user, destination.id, "moveIn", bank, { count: topLevelActivityCount });
      await transaction.activityBank.delete({ where: { id: activityBankId } });
    });

    return { activityCount: topLevelActivityCount, deletedActivities: [] };
  }

  await prisma.activityBank.delete({ where: { id: activityBankId } });
  return {
    activityCount: topLevelActivityCount,
    deletedActivities: bank.activities.map((activity) => ({
      bankActivityId: activity.id,
      activityTypeKey: activity.activityType.key
    }))
  };
}

export async function listBankActivities(user: CurrentUser, activityBankId: string) {
  await assertCanViewActivityBank(user, activityBankId);
  return prisma.bankActivity.findMany({
    where: { bankId: activityBankId, bankTestItem: null },
    include: {
      activityType: true,
      currentVersion: true,
      knowledgeConcepts: { include: { concept: true } },
      versions: { where: { lifecycle: "published" }, orderBy: { versionNumber: "desc" } }
    },
    orderBy: [{ position: "asc" }, { createdAt: "asc" }]
  });
}

export async function getBankActivity(user: CurrentUser, activityBankId: string, bankActivityId: string) {
  await assertCanViewActivityBank(user, activityBankId);
  const activity = await prisma.bankActivity.findFirst({
    where: { id: bankActivityId, bankId: activityBankId },
    include: {
      activityType: true,
      currentVersion: true,
      knowledgeConcepts: { include: { concept: true } },
      versions: { where: { lifecycle: "published" }, orderBy: { versionNumber: "desc" } },
      bankTestItem: { select: { id: true, test: { select: { bankActivityId: true } } } },
      bankTestDefinition: { select: { id: true } }
    }
  });
  if (!activity) throw notFound("Bank activity");
  return activity;
}

export async function createBankActivity(user: CurrentUser, activityBankId: string, input: unknown, options: { trustedCourseCopy?: boolean } = {}) {
  await assertCanManageActivityBank(user, activityBankId, "canCreate");
  const data = BankActivityInputSchema.parse(input);
  if (data.activityTypeKey === "test") {
    throw new AppError(400, "BANK_TEST_CREATION_ROUTE_REQUIRED", "Create a reusable Test through its dedicated authoring flow.");
  }
  const activityType = await resolveActivityType(data.activityTypeKey);
  const mergedConfig = validateActivityPayload(data.activityTypeKey, data.config, data.metadata);
  await assertValidActivityBankFolder(prisma, activityBankId, data.folderId);
  const position = data.position ?? await nextBankItemPosition(prisma, activityBankId, data.folderId ?? null);
  const knowledgeConceptSelections = data.knowledgeConceptSelections ?? selectionsFromLegacyIds(data.knowledgeConceptIds) ?? [];
  if (knowledgeConceptSelections.length) {
    const bank = await prisma.activityBank.findUnique({ where: { id: activityBankId }, select: { subjectId: true } });
    if (!bank) throw notFound("Activity bank");
    await assertValidConceptSelections(knowledgeConceptSelections, bank.subjectId);
  }

  return prisma.$transaction(async (transaction) => {
    const bankActivity = await transaction.bankActivity.create({
      data: {
        bankId: activityBankId,
        activityTypeId: activityType.id,
        title: data.title,
        description: data.description,
        lifecycle: data.lifecycle,
        config: mergedConfig as Prisma.InputJsonValue,
        metadata: data.metadata as Prisma.InputJsonValue,
        position,
        folderId: data.folderId ?? null,
        createdById: user.id,
        knowledgeConcepts: { create: conceptSelectionCreates(knowledgeConceptSelections) }
      }
    });
    await reconcileMediaAssetReferences(transaction, { bankActivityId: bankActivity.id }, {
      description: bankActivity.description,
      config: bankActivity.config
    }, { actorId: user.id, trustedCopy: options.trustedCourseCopy });

    const version = data.lifecycle === "published" ? await transaction.activityVersion.create({
      data: {
        bankActivityId: bankActivity.id,
        versionNumber: 1,
        activityTypeId: activityType.id,
        title: data.title,
        description: data.description,
        lifecycle: "published",
        config: mergedConfig as Prisma.InputJsonValue,
        metadata: data.metadata as Prisma.InputJsonValue,
        createdById: user.id,
        knowledgeConcepts: { create: conceptSelectionCreates(knowledgeConceptSelections) }
      }
    }) : null;
    if (version) {
      await reconcileMediaAssetReferences(transaction, { activityVersionId: version.id }, {
        description: version.description,
        config: version.config
      }, { trustedCopy: true });
    }

    await recordBankEvent(transaction, user, activityBankId, "create", bankActivity);
    return transaction.bankActivity.update({
      where: { id: bankActivity.id },
      data: version ? { currentVersionId: version.id } : {},
      include: {
        activityType: true,
        currentVersion: true,
        knowledgeConcepts: { include: { concept: true } },
        versions: { where: { lifecycle: "published" }, orderBy: { versionNumber: "desc" } }
      }
    });
  });
}

export async function updateBankActivity(user: CurrentUser, bankActivityId: string, input: unknown, expectedBankId?: string) {
  const bankActivity = await prisma.bankActivity.findUnique({
    where: { id: bankActivityId },
    include: {
      bank: true,
      activityType: true,
      knowledgeConcepts: true,
      versions: { orderBy: { versionNumber: "desc" }, take: 1 },
      bankTestItem: { include: { test: true } },
      bankTestDefinition: { select: { id: true } }
    }
  });
  if (!bankActivity || (expectedBankId && bankActivity.bankId !== expectedBankId)) {
    throw notFound("Bank activity");
  }
  await assertCanManageActivityBank(user, bankActivity.bankId);

  const data = BankActivityUpdateSchema.parse(input);
  if (bankActivity.bankTestDefinition || bankActivity.activityType.key === "test" || data.activityTypeKey === "test") {
    throw new AppError(400, "BANK_TEST_UPDATE_ROUTE_REQUIRED", "Update a reusable Test through its dedicated authoring flow.");
  }
  const activityTypeKey = data.activityTypeKey ?? bankActivity.activityType.key;
  const activityType = data.activityTypeKey ? await resolveActivityType(data.activityTypeKey) : bankActivity.activityType;
  const currentConfig = (bankActivity.config as Record<string, unknown> | null) ?? {};
  const currentMetadata = (bankActivity.metadata as Record<string, unknown> | null) ?? {};
  const mergedConfig = validateActivityPayload(activityTypeKey, data.config ? { ...currentConfig, ...data.config } : currentConfig, data.metadata ?? currentMetadata);
  const nextVersionNumber = (bankActivity.versions[0]?.versionNumber ?? 0) + 1;
  const nextTitle = data.title ?? bankActivity.title;
  const nextDescription = data.description ?? bankActivity.description;
  const nextMetadata = data.metadata ?? currentMetadata;
  const requestedKnowledgeConceptSelections = data.knowledgeConceptSelections ?? selectionsFromLegacyIds(data.knowledgeConceptIds);
  const nextKnowledgeConceptSelections = requestedKnowledgeConceptSelections ?? selectionsFromStoredLinks(bankActivity.knowledgeConcepts);
  if (data.folderId !== undefined) {
    await assertValidActivityBankFolder(prisma, bankActivity.bankId, data.folderId);
  }
  if (requestedKnowledgeConceptSelections?.length) {
    await assertValidConceptSelections(nextKnowledgeConceptSelections, bankActivity.bank.subjectId);
  }

  const latestPublishedVersion = await prisma.activityVersion.findFirst({
    where: { bankActivityId, lifecycle: "published" },
    orderBy: { versionNumber: "desc" },
    include: { knowledgeConcepts: true }
  });
  const authoredChangedFromDraft = !authoredSnapshotEqual(
    {
      activityTypeId: bankActivity.activityType.id,
      title: bankActivity.title,
      description: bankActivity.description,
      config: bankActivity.config,
      metadata: bankActivity.metadata,
      knowledgeConcepts: selectionsFromStoredLinks(bankActivity.knowledgeConcepts)
    },
    {
      activityTypeId: activityType.id,
      title: nextTitle,
      description: nextDescription,
      config: mergedConfig,
      metadata: nextMetadata,
      knowledgeConcepts: nextKnowledgeConceptSelections
    }
  );
  const nextLifecycle = data.lifecycle === "published"
    ? "published"
    : authoredChangedFromDraft
      ? "draft"
      : data.lifecycle ?? bankActivity.lifecycle;
  const shouldCreateVersion = nextLifecycle === "published" && !latestPublishedVersionMatches(latestPublishedVersion, {
    activityTypeId: activityType.id,
    title: nextTitle,
    description: nextDescription,
    config: mergedConfig,
    metadata: nextMetadata,
    knowledgeConcepts: nextKnowledgeConceptSelections
  });

  return prisma.$transaction(async (transaction) => {
    const version = shouldCreateVersion ? await transaction.activityVersion.create({
      data: {
        bankActivityId,
        versionNumber: nextVersionNumber,
        activityTypeId: activityType.id,
        title: nextTitle,
        description: nextDescription,
        lifecycle: "published",
        config: mergedConfig as Prisma.InputJsonValue,
        metadata: nextMetadata as Prisma.InputJsonValue,
        createdById: user.id,
        knowledgeConcepts: { create: conceptSelectionCreates(nextKnowledgeConceptSelections) }
      }
    }) : null;

    if (version) {
      await reconcileMediaAssetReferences(transaction, { activityVersionId: version.id }, {
        description: version.description,
        config: version.config
      }, { trustedCopy: true });
    }

    await reconcileMediaAssetReferences(transaction, { bankActivityId }, {
      description: nextDescription,
      config: mergedConfig
    }, { actorId: user.id });

    const updated = await transaction.bankActivity.update({
      where: { id: bankActivityId, bankId: bankActivity.bankId },
      data: {
        activityTypeId: activityType.id,
        title: nextTitle,
        description: nextDescription,
        lifecycle: nextLifecycle,
        config: mergedConfig as Prisma.InputJsonValue,
        metadata: nextMetadata as Prisma.InputJsonValue,
        position: data.position,
        ...(data.folderId !== undefined ? { folderId: data.folderId } : {}),
        currentVersionId: version?.id ?? latestPublishedVersion?.id,
        knowledgeConcepts: {
          deleteMany: {},
          create: conceptSelectionCreates(nextKnowledgeConceptSelections)
        }
      },
      include: {
        activityType: true,
        currentVersion: true,
        knowledgeConcepts: { include: { concept: true } },
        versions: { where: { lifecycle: "published" }, orderBy: { versionNumber: "desc" } }
      }
    });
    if (bankActivity.bankTestItem) {
      await transaction.bankActivity.update({
        where: { id: bankActivity.bankTestItem.test.bankActivityId },
        data: { lifecycle: "draft" }
      });
    }
    await recordBankEvent(transaction, user, bankActivity.bankId, version ? "publish" : "edit", updated);
    return updated;
  });
}

export async function deleteBankActivity(user: CurrentUser, activityBankId: string, bankActivityId: string, input: unknown) {
  return removeBankActivity(user, activityBankId, bankActivityId, input, false);
}

/** Internal compensation for a failed copy. Never exposed as a client-supplied flag. */
export async function discardIncompleteBankCopy(user: CurrentUser, activityBankId: string, bankActivityId: string) {
  return removeBankActivity(user, activityBankId, bankActivityId, { force: false }, true);
}

async function removeBankActivity(user: CurrentUser, activityBankId: string, bankActivityId: string, input: unknown, discard: boolean) {
  const data = BankActivityDeleteSchema.parse(input);
  const bankActivity = await prisma.bankActivity.findUnique({
    where: { id: bankActivityId },
    include: {
      bank: true,
      activityType: true,
      bankTestItem: true,
      bankTestDefinition: {
        include: { items: { include: { activity: { include: { activityType: true } } } } }
      }
    }
  });
  if (!bankActivity || bankActivity.bankId !== activityBankId) {
    throw notFound("Bank activity");
  }
  if (discard) {
    if (bankActivity.createdById !== user.id) throw forbidden();
  } else {
    await assertCanManageActivityBank(user, bankActivity.bankId, "canDelete");
  }

  if (bankActivity.bankTestItem) {
    throw new AppError(409, "BANK_TEST_ITEM_DELETE_ROUTE_REQUIRED", "Remove this activity from its Test.");
  }

  const ownedActivities = bankActivity.bankTestDefinition?.items.map((item) => item.activity) ?? [];
  const deletionIds = [bankActivityId, ...ownedActivities.map((activity) => activity.id)];

  const courseUsages = await prisma.activity.findMany({
    where: { bankActivityId: { in: deletionIds } },
    distinct: ["courseId"],
    select: { courseId: true }
  });
  if (courseUsages.length && !data.force) {
    throw new AppError(
      409,
      "BANK_ACTIVITY_IN_USE",
      "This activity is used by courses. Confirm again to remove the bank link from those course activities.",
      { courseCount: courseUsages.length }
    );
  }

  const deleted = await prisma.$transaction(async transaction => {
    if (ownedActivities.length) {
      await transaction.bankActivity.deleteMany({ where: { id: { in: ownedActivities.map(activity => activity.id) } } });
    }
    await recordBankEvent(transaction, user, activityBankId, "delete", bankActivity);
    return transaction.bankActivity.delete({
      where: { id: bankActivityId, bankId: activityBankId },
      include: { activityType: true }
    });
  });

  return {
    bankActivityId,
    activityTypeKey: deleted.activityType.key,
    courseCount: courseUsages.length,
    deletedActivities: [
      ...ownedActivities.map((activity) => ({ bankActivityId: activity.id, activityTypeKey: activity.activityType.key })),
      { bankActivityId: deleted.id, activityTypeKey: deleted.activityType.key }
    ]
  };
}

export async function duplicateBankActivity(user: CurrentUser, activityBankId: string, bankActivityId: string, input: unknown) {
  const data = BankActivityDuplicateSchema.parse(input);
  await assertCanManageActivityBank(user, activityBankId, "canCreate");
  const source = await prisma.bankActivity.findUnique({
    where: { id: bankActivityId },
    include: {
      activityType: true,
      knowledgeConcepts: true,
      bankTestDefinition: { select: { id: true } },
      bankTestItem: { select: { id: true } }
    }
  });
  if (!source || source.bankId !== activityBankId) throw notFound("Bank activity");
  if (source.bankTestItem) throw new AppError(409, "BANK_TEST_ITEM_DUPLICATE_UNSUPPORTED", "Duplicate the containing Test instead.");
  if (source.bankTestDefinition) throw new AppError(409, "BANK_TEST_DUPLICATE_ROUTE_REQUIRED", "Duplicate this Test through its dedicated action.");

  const position = await nextBankItemPosition(prisma, activityBankId, source.folderId ?? null);

  return prisma.$transaction(async (transaction) => {
    const duplicate = await transaction.bankActivity.create({
      data: {
        bankId: activityBankId,
        activityTypeId: source.activityTypeId,
        title: data.title,
        description: source.description,
        lifecycle: "draft",
        config: source.config as Prisma.InputJsonValue,
        metadata: source.metadata as Prisma.InputJsonValue,
        position,
        folderId: source.folderId ?? null,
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
      }
    });
    await reconcileMediaAssetReferences(transaction, { bankActivityId: duplicate.id }, {
      description: duplicate.description,
      config: duplicate.config
    }, { trustedCopy: true });
    await recordBankEvent(transaction, user, activityBankId, "duplicate", duplicate, { sourceId: bankActivityId });
    return transaction.bankActivity.update({
      where: { id: duplicate.id },
      data: {},
      include: { activityType: true, currentVersion: true, knowledgeConcepts: { include: { concept: true } }, versions: { where: { lifecycle: "published" }, orderBy: { versionNumber: "desc" } } }
    });
  });
}

type AuthoredSnapshot = {
  activityTypeId: string;
  title: string;
  description: string;
  config: unknown;
  metadata: unknown;
  knowledgeConcepts: unknown;
};

function latestPublishedVersionMatches(version: ({ activityTypeId: string; title: string; description: string; config: unknown; metadata: unknown; knowledgeConcepts: unknown } | null), snapshot: AuthoredSnapshot) {
  if (!version) return false;
  return authoredSnapshotEqual({
    activityTypeId: version.activityTypeId,
    title: version.title,
    description: version.description,
    config: version.config,
    metadata: version.metadata,
    knowledgeConcepts: selectionsFromStoredLinks(version.knowledgeConcepts as Parameters<typeof selectionsFromStoredLinks>[0])
  }, snapshot);
}

function authoredSnapshotEqual(left: AuthoredSnapshot, right: AuthoredSnapshot) {
  return stableSnapshotValue(normalizeAuthoredSnapshot(left)) === stableSnapshotValue(normalizeAuthoredSnapshot(right));
}

function normalizeAuthoredSnapshot(snapshot: AuthoredSnapshot) {
  const knowledgeConcepts = Array.isArray(snapshot.knowledgeConcepts)
    ? [...snapshot.knowledgeConcepts].sort((left, right) => stableSnapshotValue(left).localeCompare(stableSnapshotValue(right)))
    : snapshot.knowledgeConcepts;
  return { ...snapshot, knowledgeConcepts };
}

function stableSnapshotValue(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableSnapshotValue).join(",")}]`;
  if (value && typeof value === "object") return `{${Object.entries(value as Record<string, unknown>).sort(([left], [right]) => left.localeCompare(right)).map(([key, nested]) => `${JSON.stringify(key)}:${stableSnapshotValue(nested)}`).join(",")}}`;
  return JSON.stringify(value);
}

export async function moveBankActivity(user: CurrentUser, activityBankId: string, bankActivityId: string, input: unknown) {
  const data = BankActivityMoveSchema.parse(input);
  const source = await prisma.bankActivity.findUnique({
    where: { id: bankActivityId },
    include: {
      bank: true,
      bankTestItem: { select: { id: true } },
      bankTestDefinition: { include: { items: { select: { bankActivityId: true } } } }
    }
  });
  if (!source || source.bankId !== activityBankId) throw notFound("Bank activity");
  if (source.bankTestItem) throw new AppError(409, "BANK_TEST_ITEM_MOVE_UNSUPPORTED", "Move the containing Test instead.");
  await assertCanManageActivityBank(user, activityBankId, "canDelete");
  if (data.targetActivityBankId === activityBankId) {
    throw new AppError(400, "INVALID_ACTIVITY_BANK_DESTINATION", "Choose a different destination activity bank.");
  }
  const destination = await prisma.activityBank.findUnique({ where: { id: data.targetActivityBankId } });
  if (!destination) throw notFound("Destination activity bank");
  await assertCanManageActivityBank(user, destination.id, "canCreate");
  if (destination.subjectId !== source.bank.subjectId) {
    throw new AppError(400, "ACTIVITY_BANK_SUBJECT_MISMATCH", "Activities can only be moved to a bank under the same subject.");
  }
  const position = await nextBankItemPosition(prisma, destination.id, null);
  const childIds = source.bankTestDefinition?.items.map((item) => item.bankActivityId) ?? [];
  return prisma.$transaction(async (transaction) => {
    await recordBankEvent(transaction, user, activityBankId, "moveOut", source, { destinationId: destination.id });
    await recordBankEvent(transaction, user, destination.id, "moveIn", source, { sourceId: activityBankId });
    if (childIds.length) {
      await transaction.bankActivity.updateMany({
        where: { id: { in: childIds } },
        data: { bankId: destination.id, folderId: null }
      });
    }
    return transaction.bankActivity.update({
      where: { id: bankActivityId, bankId: activityBankId },
      data: { bankId: destination.id, folderId: null, position },
      include: { activityType: true, currentVersion: true, knowledgeConcepts: { include: { concept: true } }, versions: { where: { lifecycle: "published" }, orderBy: { versionNumber: "desc" } } }
    });
  });
}

type ActivityBankOrganizationDb = Pick<typeof prisma, "activityBankFolder" | "bankActivity">;

export async function createActivityBankFolder(user: CurrentUser, activityBankId: string, input: unknown) {
  await assertCanManageActivityBank(user, activityBankId, "canCreate");
  const data = ActivityBankFolderInputSchema.parse(input);
  await assertValidActivityBankFolder(prisma, activityBankId, data.parentId);
  return prisma.$transaction(async tx => {
    const item = await tx.activityBankFolder.create({
      data: {
        bankId: activityBankId,
        parentId: data.parentId ?? null,
        title: data.title,
        position: data.position ?? await nextBankItemPosition(tx, activityBankId, data.parentId ?? null)
      }
    });
    await recordBankEvent(tx, user, activityBankId, "createFolder", item);
    return item;
  });
}

export async function updateActivityBankFolder(
  user: CurrentUser,
  activityBankId: string,
  folderId: string,
  input: unknown
) {
  await assertCanManageActivityBank(user, activityBankId);
  const data = ActivityBankFolderUpdateSchema.parse(input);
  const folder = await prisma.activityBankFolder.findFirst({ where: { id: folderId, bankId: activityBankId } });
  if (!folder) throw notFound("Activity bank folder");
  if (data.parentId !== undefined) {
    if (data.parentId === folderId) {
      throw new AppError(400, "INVALID_ACTIVITY_BANK_FOLDER_PARENT", "A folder cannot be moved inside itself.");
    }
    await assertValidActivityBankFolder(prisma, activityBankId, data.parentId);
    if (data.parentId) {
      const descendants = await collectActivityBankFolderDescendantIds(prisma, folderId);
      if (descendants.has(data.parentId)) {
        throw new AppError(400, "INVALID_ACTIVITY_BANK_FOLDER_PARENT", "A folder cannot be moved inside one of its descendants.");
      }
    }
  }
  return prisma.$transaction(async tx => {
    const item = await tx.activityBankFolder.update({
      where: { id: folderId },
      data: {
        ...(data.title !== undefined ? { title: data.title } : {}),
        ...(data.parentId !== undefined ? { parentId: data.parentId } : {}),
        ...(data.position !== undefined ? { position: data.position } : {})
      }
    });
    await recordBankEvent(tx, user, activityBankId, "editFolder", item);
    return item;
  });
}

export async function deleteActivityBankFolder(user: CurrentUser, activityBankId: string, folderId: string) {
  await assertCanManageActivityBank(user, activityBankId, "canDelete");
  const folder = await prisma.activityBankFolder.findFirst({ where: { id: folderId, bankId: activityBankId } });
  if (!folder) throw notFound("Activity bank folder");
  const descendantIds = await collectActivityBankFolderDescendantIds(prisma, folderId);
  const folderIds = [folderId, ...descendantIds];
  const activities = await prisma.bankActivity.findMany({
    where: { bankId: activityBankId, folderId: { in: folderIds } },
    orderBy: [{ folderId: "asc" }, { position: "asc" }, { createdAt: "asc" }]
  });
  const startingPosition = await nextBankItemPosition(prisma, activityBankId, null);

  await prisma.$transaction(async (transaction) => {
    for (const [index, activity] of activities.entries()) {
      await transaction.bankActivity.update({
        where: { id: activity.id },
        data: { folderId: null, position: startingPosition + index }
      });
    }
    await recordBankEvent(transaction, user, activityBankId, "deleteFolder", folder);
    await transaction.activityBankFolder.delete({ where: { id: folderId } });
  });
  return { activityCount: activities.length };
}

export async function updateBankActivityPlacement(
  user: CurrentUser,
  activityBankId: string,
  bankActivityId: string,
  input: unknown
) {
  await assertCanManageActivityBank(user, activityBankId);
  const data = BankActivityPlacementUpdateSchema.parse(input);
  const activity = await prisma.bankActivity.findFirst({
    where: { id: bankActivityId, bankId: activityBankId },
    include: { bankTestItem: { select: { id: true } } }
  });
  if (!activity) throw notFound("Bank activity");
  if (activity.bankTestItem) throw new AppError(409, "BANK_TEST_ITEM_PLACEMENT_UNSUPPORTED", "Contained Test activities do not have bank-folder placement.");
  if (data.folderId !== undefined) {
    await assertValidActivityBankFolder(prisma, activityBankId, data.folderId);
  }
  return prisma.$transaction(async tx => {
    const item = await tx.bankActivity.update({
      where: { id: bankActivityId, bankId: activityBankId },
      data: {
        ...(data.folderId !== undefined ? { folderId: data.folderId } : {}),
        ...(data.position !== undefined ? { position: data.position } : {})
      },
      include: { activityType: true, currentVersion: true, knowledgeConcepts: { include: { concept: true } }, versions: { where: { lifecycle: "published" }, orderBy: { versionNumber: "desc" } } }
    });
    await recordBankEvent(tx, user, activityBankId, "placement", item);
    return item;
  });
}

async function assertValidActivityBankFolder(
  db: ActivityBankOrganizationDb,
  activityBankId: string,
  folderId: string | null | undefined
) {
  if (!folderId) return;
  const folder = await db.activityBankFolder.findFirst({ where: { id: folderId, bankId: activityBankId }, select: { id: true } });
  if (!folder) throw notFound("Activity bank folder");
}

async function nextBankItemPosition(
  db: ActivityBankOrganizationDb,
  activityBankId: string,
  parentId: string | null
) {
  const [lastFolder, lastActivity] = await Promise.all([
    db.activityBankFolder.findFirst({
      where: { bankId: activityBankId, parentId },
      orderBy: [{ position: "desc" }, { createdAt: "desc" }],
      select: { position: true }
    }),
    db.bankActivity.findFirst({
      where: { bankId: activityBankId, folderId: parentId, bankTestItem: null },
      orderBy: [{ position: "desc" }, { createdAt: "desc" }],
      select: { position: true }
    })
  ]);
  return Math.max(lastFolder?.position ?? -1, lastActivity?.position ?? -1) + 1;
}

async function collectActivityBankFolderDescendantIds(db: ActivityBankOrganizationDb, folderId: string) {
  const descendantIds = new Set<string>();
  let frontier = [folderId];
  while (frontier.length) {
    const children = await db.activityBankFolder.findMany({
      where: { parentId: { in: frontier } },
      select: { id: true }
    });
    frontier = children.map((child) => child.id).filter((id) => !descendantIds.has(id));
    frontier.forEach((id) => descendantIds.add(id));
  }
  return descendantIds;
}

async function assertCanBrowseActivityBanks(user: CurrentUser) {
  if (isAdmin(user) || isTeacher(user) || isCourseManager(user)) {
    return;
  }
  throw forbidden();
}

async function assertCanManageSubjects(user: CurrentUser) {
  if (isCourseManager(user)) {
    return;
  }
  throw forbidden();
}

async function assertCanManageSubjectById(user: CurrentUser, subjectId: string) {
  await assertCanManageSubjects(user);
  const subject = await prisma.subject.findUnique({ where: { id: subjectId }, select: { id: true } });
  if (!subject) throw notFound("Subject");
}

async function assertCanCreateActivityBank(user: CurrentUser) {
  if (isAdmin(user) || isTeacher(user) || isCourseManager(user)) {
    return;
  }
  throw forbidden();
}

export function assertCanViewActivityBank(user: CurrentUser, activityBankId: string) {
  return requireBankAccess(user, activityBankId, "canRead");
}

// The existing plugin authoring guard applies to edits within a bank.
export function assertCanManageActivityBank(
  user: CurrentUser, activityBankId: string, permission: "canEdit" | "canCreate" | "canDelete" | "canManage" = "canEdit"
) {
  return requireBankAccess(user, activityBankId, permission);
}

async function resolveActivityType(activityTypeKey: string) {
  const activityType = await prisma.activityType.findUnique({
    where: { key: activityTypeKey }
  });
  if (!activityType || !activityType.isEnabled) {
    throw new AppError(400, "UNKNOWN_ACTIVITY_TYPE", "The requested activity type is not available.");
  }
  await assertActivityTypePluginEnabled(activityTypeKey);
  return activityType;
}

function validateActivityPayload(activityTypeKey: string, config: Record<string, unknown>, metadata: Record<string, unknown>) {
  const definition = getActivityDefinition(activityTypeKey);
  const mergedConfig = { ...(definition?.defaultConfig ?? {}), ...config };
  if (definition?.configSchema) {
    definition.configSchema.parse(mergedConfig);
  }
  if (definition?.metadataSchema) {
    definition.metadataSchema.parse(metadata);
  }
  return mergedConfig;
}
