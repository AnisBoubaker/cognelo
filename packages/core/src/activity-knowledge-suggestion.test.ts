import { beforeEach, expect, it, vi } from "vitest";
import type { CurrentUser } from "@cognelo/contracts";
const mocks = vi.hoisted(() => ({
  courseAccess: vi.fn(), bankAccess: vi.fn(), content: vi.fn(), generate: vi.fn(), scope: vi.fn((_scope: unknown, action: () => unknown) => action()),
  db: { activity: { findFirst: vi.fn() }, bankActivity: { findFirst: vi.fn() }, course: { findUnique: vi.fn() }, activityBank: { findUnique: vi.fn() }, test: { findUnique: vi.fn() } }
}));
vi.mock("@cognelo/db", () => ({ prisma: mocks.db }));
vi.mock("./authorization", () => ({ assertCanManageCourse: mocks.courseAccess }));
vi.mock("./subjects", () => ({ assertCanManageActivityBank: mocks.bankAccess }));
vi.mock("./plugins", () => ({ isActivityTypePluginEnabled: async () => true }));
vi.mock("./ai-agents", () => ({ generateQuestionAuthoringText: mocks.generate }));
vi.mock("./test-ai-authoring-context", () => ({ withTestAiAuthoringContext: mocks.scope }));
vi.mock("./test-materials", () => ({ projectTestMaterial: (element: unknown) => element }));
vi.mock("@cognelo/activity-sdk/server", () => ({ resolvePluginAiAuthoringContextHandler: () => mocks.content }));
import { suggestSavedActivityKnowledge } from "./activity-knowledge-generation";
const user = { id: "teacher" } as CurrentUser;
const scope = { courseId: "course", activityId: "activity" };
const activity = { id: "activity", title: "Count values", description: "Explain the running total.", lifecycle: "draft", config: {}, metadata: {},
  activityType: { key: "coding-exercise", name: "Programming", description: "" } };
const concept = { id: "loops", title: "Loops", skills: "", misconceptions: [], skillRecords: [{ id: "skill-loop", title: "Write a counted loop" }], misconceptionRecords: [] };
beforeEach(() => {
  vi.clearAllMocks();
  mocks.db.activity.findFirst.mockResolvedValue(activity); mocks.db.bankActivity.findFirst.mockResolvedValue(activity);
  mocks.db.course.findUnique.mockResolvedValue({ subject: { knowledgeConcepts: [concept] } });
  mocks.db.activityBank.findUnique.mockResolvedValue({ subject: { knowledgeConcepts: [concept] } });
  mocks.content.mockResolvedValue({ blocks: [{ kind: "markdown", markdown: "Compute the total." }, { kind: "code", code: "for(int i=0;i<n;i++) total+=a[i];", language: "c" }] });
  mocks.generate.mockResolvedValue(JSON.stringify({ selections: [{ conceptId: "loops", skills: ["Write a counted loop", "Invented skill"] }, { conceptId: "foreign", skills: ["Anything"] }] }));
});
it("uses authoritative activity, private solution and catalogue and returns validated stable selections", async () => {
  const result = await suggestSavedActivityKnowledge(user, scope);
  expect(mocks.courseAccess).toHaveBeenCalledWith(user, "course");
  expect(mocks.db.activity.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "activity", courseId: "course" } }));
  expect(mocks.generate.mock.calls[0][1].userPrompt).toContain(activity.description);
  expect(mocks.generate.mock.calls[0][1].userPrompt).toContain("total+=a[i]");
  expect(result.knowledgeConceptSelections).toEqual([{ conceptId: "loops", selectsAllSkills: false,
    selectedSkills: ["Write a counted loop"], selectedSkillIds: ["skill-loop"], selectedMisconceptions: [], selectedMisconceptionIds: [] }]);
  expect(mocks.scope).toHaveBeenCalledWith({ ...scope, user }, expect.any(Function));
  expect(JSON.stringify(result)).not.toContain("total+=a[i]");
});
it("uses bank scope and remains useful when the activity has no solution", async () => {
  mocks.content.mockResolvedValue({ blocks: [{ kind: "markdown", markdown: "Compute a running total." }] });
  await suggestSavedActivityKnowledge(user, { activityBankId: "bank", activityId: "activity" });
  expect(mocks.bankAccess).toHaveBeenCalledWith(user, "bank");
  expect(mocks.db.bankActivity.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "activity", bankId: "bank" } }));
  expect(mocks.content).toHaveBeenCalledWith(expect.objectContaining({ scope: "bank" }));
  expect(mocks.generate.mock.calls[0][1].userPrompt).toContain("running total");
});
it("retains legacy titles without inventing stable record IDs", async () => {
  mocks.db.course.findUnique.mockResolvedValueOnce({ subject: { knowledgeConcepts: [{ ...concept,
    skills: "Write a counted loop", skillRecords: [] }] } });
  const result = await suggestSavedActivityKnowledge(user, scope);
  expect(result.knowledgeConceptSelections[0]).toMatchObject({ selectedSkills: ["Write a counted loop"], selectedSkillIds: [] });
});
it("rejects unauthorized and cross-course targets before reading private content or invoking AI", async () => {
  mocks.courseAccess.mockRejectedValueOnce(new Error("Denied"));
  await expect(suggestSavedActivityKnowledge(user, scope)).rejects.toThrow("Denied");
  expect(mocks.db.activity.findFirst).not.toHaveBeenCalled();
  mocks.db.activity.findFirst.mockResolvedValueOnce(null);
  await expect(suggestSavedActivityKnowledge(user, scope)).rejects.toMatchObject({ code: "ACTIVITY_NOT_FOUND" });
  expect(mocks.content).not.toHaveBeenCalled(); expect(mocks.generate).not.toHaveBeenCalled();
});
it("avoids provider calls when the authoritative catalogue is empty or cancellation is requested", async () => {
  mocks.db.course.findUnique.mockResolvedValueOnce({ subject: { knowledgeConcepts: [] } });
  await expect(suggestSavedActivityKnowledge(user, scope)).rejects.toMatchObject({ code: "ACTIVITY_KNOWLEDGE_CATALOG_EMPTY" });
  const controller = new AbortController(); controller.abort();
  await expect(suggestSavedActivityKnowledge(user, scope, controller.signal)).rejects.toMatchObject({ name: "AbortError" });
  expect(mocks.generate).not.toHaveBeenCalled();
});
it("includes the active composition for a core Test", async () => {
  mocks.db.activity.findFirst.mockResolvedValue({ ...activity, activityType: { key: "test", name: "Test", description: "" } });
  mocks.db.test.findUnique.mockResolvedValue({ settings: {}, items: [{ id: "item", activity: { ...activity, id: "child" } }] });
  await suggestSavedActivityKnowledge(user, scope);
  expect(mocks.content).toHaveBeenCalledWith(expect.objectContaining({ activity: expect.objectContaining({ id: "child" }) }));
  expect(mocks.generate.mock.calls[0][1].userPrompt).toContain("pageBreak");
  expect(mocks.generate.mock.calls[0][1].userPrompt).toContain("total+=a[i]");
});
