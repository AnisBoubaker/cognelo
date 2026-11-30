import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CurrentUser } from "@cognelo/contracts";

const mocks = vi.hoisted(() => ({
  test: { findFirst: vi.fn() }, bankTest: { findFirst: vi.fn() },
  courseAccess: vi.fn(), bankAccess: vi.fn(), enabled: vi.fn(), content: vi.fn()
}));
vi.mock("@cognelo/db", () => ({ prisma: { test: mocks.test, bankTest: mocks.bankTest } }));
vi.mock("./authorization", () => ({ assertCanManageCourse: mocks.courseAccess }));
vi.mock("./subjects", () => ({ assertCanManageActivityBank: mocks.bankAccess }));
vi.mock("./plugins", () => ({ isActivityTypePluginEnabled: mocks.enabled }));
vi.mock("@cognelo/activity-sdk/server", () => ({ resolvePluginAiAuthoringContextHandler: () => mocks.content }));
vi.mock("./test-materials", () => ({ projectTestMaterial: (element: unknown) => element }));
const { getTestAiAuthoringContext, testAiAuthoringPrompt, withTestAiAuthoringContext } = await import("./test-ai-authoring-context");
const user = { id: "teacher" } as CurrentUser;
const scope = { user, courseId: "course", activityId: "main" };
const question = (id: string) => ({ id: "item-" + id, activity: { id, title: id, description: "Instructions for " + id,
  lifecycle: "draft", config: { prompt: id }, metadata: {}, activityType: { key: "coding-exercise", name: "Programming", description: "" } } });
const input = { systemPrompt: "Create a reference solution.", userPrompt: "Write main." };

describe("core Test authoring context", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.enabled.mockResolvedValue(true);
    mocks.content.mockImplementation(async ({ activity }) => ({ blocks: [{ kind: "code", title: "Reference solution", language: "c", code: `int ${activity.id}(int value);` }] }));
    mocks.test.findFirst.mockResolvedValue({ activity: { title: "Functions", description: "Use the earlier helpers." },
      items: [question("first"), question("second"), question("main"), question("future")], settings: { layout: [
        { kind: "question", testItemId: "item-first" }, { kind: "pageBreak" },
        { kind: "material", id: "note", title: "Advice", contentTypeKey: "text", metadata: { body: "Reuse both helpers." } },
        { kind: "question", testItemId: "item-second" }, { kind: "question", testItemId: "item-main" },
        { kind: "pageBreak" }, { kind: "question", testItemId: "item-future" }
      ] } });
  });

  it("supplies preceding solutions and material with their question and page positions", async () => {
    const context = JSON.parse(await getTestAiAuthoringContext(scope));
    expect(context.currentQuestion).toEqual({ question: 3, page: 2, title: "main" });
    expect(context.precedingContent.map((entry: { kind: string; page: number; samePageAsCurrentQuestion: boolean }) =>
      [entry.kind, entry.page, entry.samePageAsCurrentQuestion])).toEqual([["question", 1, false], ["material", 2, true], ["question", 2, true]]);
    expect(context.precedingContent[0].content[0].code).toBe("int first(int value);");
    expect(context.precedingContent[1].content.body).toBe("Reuse both helpers.");
    expect(mocks.content.mock.calls.map(([entry]) => entry.activity.id)).toEqual(["first", "second"]);
    expect(JSON.stringify(context)).not.toContain("future");
  });

  it("uses bank-owned composition and private content for a reusable Test", async () => {
    mocks.bankTest.findFirst.mockResolvedValue(await mocks.test.findFirst());
    const context = JSON.parse(await getTestAiAuthoringContext({ user, activityBankId: "bank", activityId: "main" }));
    expect(mocks.bankAccess).toHaveBeenCalledWith(user, "bank");
    expect(mocks.bankTest.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: {
      activity: { bankId: "bank" }, items: { some: { bankActivityId: "main", removedAt: null } }
    } }));
    expect(mocks.content).toHaveBeenCalledWith(expect.objectContaining({ scope: "bank" }));
    expect(context.currentQuestion.page).toBe(2);
  });

  it("checks manager access before reading Test or private plugin data", async () => {
    mocks.courseAccess.mockRejectedValueOnce(new Error("denied"));
    await expect(getTestAiAuthoringContext(scope)).rejects.toThrow("denied");
    expect(mocks.test.findFirst).not.toHaveBeenCalled();
    expect(mocks.content).not.toHaveBeenCalled();
  });

  it("retains the historical one-question-per-page layout", async () => {
    const test = await mocks.test.findFirst();
    mocks.test.findFirst.mockResolvedValue({ ...test, settings: {} });
    const context = JSON.parse(await getTestAiAuthoringContext(scope));
    expect(context.currentQuestion.page).toBe(3);
    expect(context.precedingContent.map((entry: { page: number }) => entry.page)).toEqual([1, 2]);
  });

  it("loads one consistent snapshot lazily for all AI calls within an action", async () => {
    await withTestAiAuthoringContext(scope, async () => {
      expect(mocks.test.findFirst).not.toHaveBeenCalled();
      const [first, second] = await Promise.all([testAiAuthoringPrompt(input), testAiAuthoringPrompt(input)]);
      expect(first).toEqual(second);
      expect(first.userPrompt).toContain("int first(int value);");
      expect(first.systemPrompt).toContain("function names, signatures");
    });
    expect(mocks.test.findFirst).toHaveBeenCalledTimes(1);
    await expect(testAiAuthoringPrompt(input)).resolves.toBe(input);
  });

  it("keeps concurrent activities isolated and leaves standalone AI requests intact", async () => {
    const [main, second, standalone] = await Promise.all([
      withTestAiAuthoringContext(scope, () => testAiAuthoringPrompt(input)),
      withTestAiAuthoringContext({ ...scope, activityId: "second" }, () => testAiAuthoringPrompt(input)),
      testAiAuthoringPrompt(input)
    ]);
    expect(main.userPrompt).toContain("int second(int value);");
    expect(second.userPrompt).not.toContain("int second(int value);");
    expect(standalone).toBe(input);
  });
});
