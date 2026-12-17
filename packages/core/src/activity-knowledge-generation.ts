import { resolvePluginAiAuthoringContextHandler, type ServerActivityRecord } from "@cognelo/activity-sdk/server";
import { assertCanManageCourse } from "./authorization";
import { isActivityTypePluginEnabled } from "./plugins";
import { getTestLayout } from "./test-layout-order";
import { projectTestMaterial } from "./test-materials";
import { withTestAiAuthoringContext } from "./test-ai-authoring-context";
import { z } from "zod";
import type { ActivityKnowledgeConceptSelection, CurrentUser } from "@cognelo/contracts";
import { AppError } from "./errors";
import { generateQuestionAuthoringText } from "./ai-agents";
import { prisma } from "@cognelo/db";
import { assertCanManageActivityBank } from "./subjects";

const knowledgeConceptSchema = z.object({
  id: z.string().min(1).max(120),
  title: z.string().min(1).max(500),
  skills: z.array(z.string().min(1).max(1000)).max(100),
  skillIds: z.array(z.string().min(1).max(160)).max(100).optional(),
  misconceptions: z.array(z.string().min(1).max(1000)).max(100).optional(),
  misconceptionIds: z.array(z.string().min(1).max(160)).max(100).optional()
});

const knowledgeCatalogSchema = z.array(knowledgeConceptSchema).max(500).default([]);

export const activityGenerationKnowledgeSchema = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("selected"), concepts: knowledgeCatalogSchema, selectedConcepts: knowledgeCatalogSchema }),
  z.object({ mode: z.literal("suggest"), concepts: knowledgeCatalogSchema }),
  z.object({ mode: z.literal("ignore"), concepts: knowledgeCatalogSchema })
]);

export type ActivityGenerationKnowledge = z.infer<typeof activityGenerationKnowledgeSchema>;

export async function getBankActivityVariationGenerationContext(
  user: CurrentUser,
  activityBankId: string,
  bankActivityId: string
) {
  await assertCanManageActivityBank(user, activityBankId, "canCreate");
  const bank = await prisma.activityBank.findUnique({
    where: { id: activityBankId },
    include: {
      subject: {
        include: {
          knowledgeConcepts: {
            where: { active: true },
            include: {
              skillRecords: { where: { active: true }, orderBy: [{ position: "asc" }] },
              misconceptionRecords: { where: { active: true }, orderBy: [{ position: "asc" }] }
            },
            orderBy: [{ createdAt: "asc" }]
          }
        }
      },
      activities: {
        where: { id: bankActivityId },
        include: {
          knowledgeConcepts: {
            include: {
              concept: { include: { skillRecords: { orderBy: [{ position: "asc" }] }, misconceptionRecords: { orderBy: [{ position: "asc" }] } } }
            }
          }
        }
      }
    }
  });
  const activity = bank?.activities[0];
  if (!bank || !activity) {
    throw new AppError(404, "BANK_ACTIVITY_NOT_FOUND", "Bank activity was not found.");
  }

  const concepts = bank.subject.knowledgeConcepts.map(toVariationConcept);
  const selectedConcepts = activity.knowledgeConcepts.flatMap((selection) => {
    const concept = toVariationConcept(selection.concept);
    if (selection.selectsAllSkills) return [concept];
    const selectedSkillIds = jsonStringArray(selection.selectedSkillIds);
    const selectedSkills = jsonStringArray(selection.selectedSkills);
    const selectedMisconceptionIds = jsonStringArray(selection.selectedMisconceptionIds);
    const selectedMisconceptions = jsonStringArray(selection.selectedMisconceptions);
    const selectedIndexes = concept.skills
      .map((skill, index) => ({ skill, index }))
      .filter(({ skill, index }) => selectedSkillIds.includes(concept.skillIds[index]) || selectedSkills.includes(skill));
    return [{
      ...concept,
      skills: selectedIndexes.map(({ skill }) => skill),
      skillIds: selectedIndexes.map(({ index }) => concept.skillIds[index]),
      misconceptions: (concept.misconceptions ?? []).filter((item, index) => selectedMisconceptionIds.includes(concept.misconceptionIds?.[index] ?? "") || selectedMisconceptions.includes(item)),
      misconceptionIds: (concept.misconceptionIds ?? []).filter((itemId, index) => selectedMisconceptionIds.includes(itemId) || selectedMisconceptions.includes((concept.misconceptions ?? [])[index] ?? ""))
    }];
  });

  return {
    locale: normalizeVariationLocale(bank.subject.teachingLanguage),
    subject: { title: bank.subject.title, description: bank.subject.description },
    knowledge: { mode: "selected" as const, concepts, selectedConcepts }
  };
}

function toVariationConcept(concept: {
  id: string;
  title: string;
  skills: string;
  misconceptions: unknown;
  skillRecords: Array<{ id: string; title: string }>;
  misconceptionRecords?: Array<{ id: string; title: string }>;
}) {
  const legacySkills = concept.skills.split(/\r?\n/).map((skill) => skill.trim()).filter(Boolean);
  const skills = concept.skillRecords.length ? concept.skillRecords.map((skill) => skill.title) : legacySkills;
  const skillIds = concept.skillRecords.length
    ? concept.skillRecords.map((skill) => skill.id)
    : skills.map((_, index) => `${concept.id}:legacy-skill-${index + 1}`);
  const legacyMisconceptions = jsonStringArray(concept.misconceptions);
  const misconceptionRecords = concept.misconceptionRecords ?? [];
  const misconceptions = misconceptionRecords.length ? misconceptionRecords.map((item) => item.title) : legacyMisconceptions;
  const misconceptionIds = misconceptionRecords.length
    ? misconceptionRecords.map((item) => item.id)
    : misconceptions.map((_, index) => `${concept.id}:legacy-misconception-${index + 1}`);
  return { id: concept.id, title: concept.title, skills, skillIds, misconceptions, misconceptionIds };
}

export function activityKnowledgeGenerationPrompt(knowledge: ActivityGenerationKnowledge) {
  const boundary = knowledge.concepts.length
    ? [
        "The following knowledge catalog defines the intended subject boundary.",
        "Keep the generated activity within this catalog unless the teacher explicitly requests otherwise.",
        "Do not treat every catalog skill as a required target for this activity.",
        ...knowledge.concepts.flatMap((concept) => [
          `Concept: ${concept.title}`,
          ...concept.skills.map((skill) => `- ${skill}`),
          ...(concept.misconceptions ?? []).map((item) => `- Misconception to address: ${item}`)
        ])
      ]
    : ["No knowledge catalog is available. Use the subject title, description, and teacher instructions as the boundary."];

  if (knowledge.mode !== "selected") return boundary.join("\n");

  const selected = knowledge.selectedConcepts.length
    ? [
        "The generated activity must specifically assess or practice these selected learning skills and misconceptions:",
        ...knowledge.selectedConcepts.flatMap((concept) => [
      `Concept: ${concept.title}`,
      ...concept.skills.map((skill) => `- ${skill}`),
      ...(concept.misconceptions ?? []).map((item) => `- Misconception to address: ${item}`)
        ])
      ]
    : ["No knowledge skills or misconceptions are currently selected. Do not infer additional targets."];

  return [...boundary, "", ...selected].join("\n");
}

const suggestionSchema = z.object({
  selections: z.array(z.object({
    conceptId: z.string().min(1),
    skills: z.array(z.string().min(1)).default([]),
    misconceptions: z.array(z.string().min(1)).default([])
  })).max(500)
});

export async function suggestActivityKnowledgeSelections(input: {
  user: Parameters<typeof generateQuestionAuthoringText>[0];
  knowledge: ActivityGenerationKnowledge;
  generatedActivity: string;
  signal?: AbortSignal;
}): Promise<ActivityKnowledgeConceptSelection[] | undefined> {
  if (input.knowledge.mode !== "suggest") return undefined;
  if (!input.knowledge.concepts.length) return [];

  const catalog = input.knowledge.concepts.map((concept) => ({
    conceptId: concept.id,
    concept: concept.title,
    skills: concept.skills,
    misconceptions: concept.misconceptions ?? []
  }));
  const initialPrompt = [
    "Select the skills genuinely assessed or practiced and the misconceptions explicitly elicited or addressed by this activity.",
    "A skill is something the learner can perform or an observable learning goal.",
    "Use only exact conceptId, skill, and misconception strings from the catalog. Select no more than needed.",
    "Return only JSON in this shape: {\"selections\":[{\"conceptId\":\"...\",\"skills\":[\"exact skill\"],\"misconceptions\":[\"exact misconception\"]}]}",
    "When a relevant concept has no listed skills or misconceptions, select its conceptId with empty arrays.",
    "Return {\"selections\":[]} when none apply.",
    "",
    "Knowledge catalog:",
    JSON.stringify(catalog),
    "",
    "Activity content:",
    input.generatedActivity
  ].join("\n");

  let userPrompt = initialPrompt;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    input.signal?.throwIfAborted();
    const raw = await generateQuestionAuthoringText(input.user, {
      systemPrompt: "You map the requested learning activity to an authoritative catalog of knowledge skills and misconceptions. Use its description, prompt and reference solution as evidence. Select targets assessed or practiced by the current activity. Supplied Test context helps interpret dependencies. Return valid JSON only.",
      userPrompt,
      maxOutputTokens: 2500,
      signal: input.signal
    });
    const parsed = parseJson(raw);
    const validated = suggestionSchema.safeParse(parsed);
    if (validated.success) {
      const concepts = new Map(input.knowledge.concepts.map((concept) => [concept.id, concept]));
      const selectedByConcept = new Map<string, { skills: Set<string>; misconceptions: Set<string> }>();
      for (const selection of validated.data.selections) {
        const available = concepts.get(selection.conceptId);
        if (!available) continue;
        const selected = selectedByConcept.get(selection.conceptId) ?? { skills: new Set<string>(), misconceptions: new Set<string>() };
        selection.skills.filter((skill) => available.skills.includes(skill)).forEach((skill) => selected.skills.add(skill));
        selection.misconceptions.filter((item) => (available.misconceptions ?? []).includes(item)).forEach((item) => selected.misconceptions.add(item));
        if (selected.skills.size || selected.misconceptions.size || !available.skills.length && !(available.misconceptions ?? []).length) selectedByConcept.set(selection.conceptId, selected);
      }
      return [...selectedByConcept].map(([conceptId, selected]) => {
        const concept = input.knowledge.concepts.find((candidate) => candidate.id === conceptId)!;
        const selectedSkills = [...selected.skills];
        const selectedMisconceptions = [...selected.misconceptions];
        return {
          conceptId,
          selectsAllSkills: !concept.skills.length && !(concept.misconceptions ?? []).length,
          selectedSkills,
          selectedSkillIds: selectedSkills.map((skill) => concept.skillIds?.[concept.skills.indexOf(skill)]).filter((skillId): skillId is string => Boolean(skillId)),
          selectedMisconceptions,
          selectedMisconceptionIds: selectedMisconceptions.map((item) => concept.misconceptionIds?.[(concept.misconceptions ?? []).indexOf(item)]).filter((itemId): itemId is string => Boolean(itemId))
        };
      });
    }
    userPrompt = `${initialPrompt}\n\nThe previous response was invalid. Return the requested JSON only.\n\nPrevious response:\n${raw}`;
  }
  throw new AppError(422, "ACTIVITY_KNOWLEDGE_SUGGESTION_INVALID", "The AI agent could not select valid knowledge targets for the generated activity.");
}

function parseJson(value: string) {
  try {
    return JSON.parse(value.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, ""));
  } catch {
    return null;
  }
}

function jsonStringArray(value: unknown) {
  return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : [];
}

function normalizeVariationLocale(value: string): "en" | "fr" | "zh" | "ar" {
  return value === "fr" || value === "zh" || value === "ar" ? value : "en";
}


type KnowledgeSuggestionScope = { activityId: string } & (
  { courseId: string; activityBankId?: never } | { activityBankId: string; courseId?: never }
);

export async function suggestSavedActivityKnowledge(user: CurrentUser, scope: KnowledgeSuggestionScope, signal?: AbortSignal) {
  signal?.throwIfAborted();
  if (scope.courseId !== undefined) await assertCanManageCourse(user, scope.courseId);
  else await assertCanManageActivityBank(user, scope.activityBankId);
  const activity = scope.courseId !== undefined
    ? await prisma.activity.findFirst({ where: { id: scope.activityId, courseId: scope.courseId }, include: { activityType: true } })
    : await prisma.bankActivity.findFirst({ where: { id: scope.activityId, bankId: scope.activityBankId }, include: { activityType: true } });
  if (!activity) throw new AppError(404, "ACTIVITY_NOT_FOUND", "Activity was not found.");
  const subjectInclude = { subject: { include: { knowledgeConcepts: {
    where: { active: true }, orderBy: [{ createdAt: "asc" as const }], include: {
      skillRecords: { where: { active: true }, orderBy: [{ position: "asc" as const }] },
      misconceptionRecords: { where: { active: true }, orderBy: [{ position: "asc" as const }] }
    }
  } } } };
  const parent = scope.courseId !== undefined
    ? await prisma.course.findUnique({ where: { id: scope.courseId }, include: subjectInclude })
    : await prisma.activityBank.findUnique({ where: { id: scope.activityBankId }, include: subjectInclude });
  if (!parent) throw new AppError(404, "SUBJECT_NOT_FOUND", "The activity subject was not found.");
  const concepts = parent.subject.knowledgeConcepts.map(concept => ({
    ...toVariationConcept(concept),
    skillIds: concept.skillRecords.map(skill => skill.id),
    misconceptionIds: concept.misconceptionRecords.map(item => item.id)
  }));
  if (!concepts.length) throw new AppError(400, "ACTIVITY_KNOWLEDGE_CATALOG_EMPTY", "Add knowledge concepts to the subject before selecting targets automatically.");
  const context = { ...scope, user };
  return withTestAiAuthoringContext(context, async () => {
    const source = await savedKnowledgeSource(activity, scope);
    signal?.throwIfAborted();
    return { knowledgeConceptSelections: await suggestActivityKnowledgeSelections({ user, knowledge: { mode: "suggest", concepts },
      generatedActivity: JSON.stringify(source), signal }) ?? [] };
  });
}

async function savedKnowledgeSource(activity: {
  id: string; title: string; description: string; lifecycle: string; config: unknown; metadata: unknown;
  activityType: { key: string; name: string; description: string };
}, scope: KnowledgeSuggestionScope): Promise<Record<string, unknown>> {
  if (activity.activityType.key === "test") {
    const include = { items: { where: { removedAt: null }, include: { activity: { include: { activityType: true } } },
      orderBy: [{ position: "asc" as const }, { createdAt: "asc" as const }] } };
    const test = scope.courseId !== undefined
      ? await prisma.test.findUnique({ where: { activityId: activity.id }, include })
      : await prisma.bankTest.findUnique({ where: { bankActivityId: activity.id }, include });
    if (!test) throw new AppError(404, "TEST_NOT_FOUND", "Test was not found.");
    const sources = new Map<string, Record<string, unknown>>();
    for (const item of test.items) sources.set(item.id, await savedKnowledgeSource(item.activity, scope));
    return { title: activity.title, description: activity.description, elements: getTestLayout(test.settings, test.items.map(item => item.id)).map(element =>
      element.kind === "question" ? { kind: "question", content: sources.get(element.testItemId) }
        : element.kind === "material" ? projectTestMaterial(element) : element) };
  }
  const handler = await isActivityTypePluginEnabled(activity.activityType.key)
    ? resolvePluginAiAuthoringContextHandler(activity.activityType.key) : null;
  const content = await handler?.({ scope: scope.courseId !== undefined ? "course" : "bank", activity: {
    ...activity, config: objectRecord(activity.config), metadata: objectRecord(activity.metadata)
  } satisfies ServerActivityRecord });
  return { title: activity.title, description: activity.description, activityType: activity.activityType.key, content: content?.blocks ?? [] };
}
function objectRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
