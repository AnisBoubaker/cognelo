import { beforeEach, expect, it, vi } from "vitest";
import type { ServerActivityRecord } from "@cognelo/activity-sdk/server";
const db = vi.hoisted(() => ({ course: vi.fn(), bank: vi.fn() }));
vi.mock("./db-client", () => ({ prisma: {
  pluginCodingExerciseReferenceSolution: { findUnique: db.course },
  pluginBankCodingExerciseReferenceSolution: { findUnique: db.bank }
} }));
const { getCodingAiAuthoringContext } = await import("./ai-authoring-context");
const activity: ServerActivityRecord = { id: "first", title: "Add two numbers", description: "", lifecycle: "draft",
  activityType: { key: "coding-exercise", name: "Programming", description: "" },
  config: { language: "c", prompt: "Write add.", starterCode: "int add(int a, int b);" } };
beforeEach(() => { vi.clearAllMocks(); });

it("projects the saved reference and scaffold without hidden tests or grading configuration", async () => {
  db.course.mockResolvedValue({ sourceCode: "int add(int a, int b) { return a+b; }", privateConfig: {}, validationSummary: { secret: "validation evidence" } });
  const content = await getCodingAiAuthoringContext({ activity, scope: "course" });
  expect(content.blocks).toContainEqual({ kind: "code", title: "Reference solution: main.c", language: "c", code: "int add(int a, int b) { return a+b; }" });
  expect(content.blocks).toContainEqual({ kind: "code", title: "Student scaffold: main.c", language: "c", code: "int add(int a, int b);" });
  expect(JSON.stringify(content)).not.toContain("validation evidence");
  expect(db.bank).not.toHaveBeenCalled();
});

it("uses the bank-owned reference for a contained reusable-bank question", async () => {
  db.bank.mockResolvedValue({ sourceCode: "int add(int a, int b) { return a+b; }", privateConfig: {} });
  const content = await getCodingAiAuthoringContext({ activity, scope: "bank" });
  expect(db.bank).toHaveBeenCalledWith({ where: { bankActivityId: "first" } });
  expect(content.blocks.at(-1)).toMatchObject({ code: "int add(int a, int b) { return a+b; }" });
  expect(db.course).not.toHaveBeenCalled();
});

it("reconstructs fill-in-the-blank functions from saved teacher answers", async () => {
  db.course.mockResolvedValue({ sourceCode: "", privateConfig: { blankReferenceAnswers: { result: "add(a, b) * 2" } } });
  const template = "int twice(int a, int b) { return {{ BLANK:result }}; }";
  const content = await getCodingAiAuthoringContext({ scope: "course", activity: { ...activity,
    config: { language: "c", responseMode: "blanks", prompt: "Complete twice.", blankTemplate: template } } });
  expect(content.blocks.at(-1)).toMatchObject({ code: "int twice(int a, int b) { return add(a, b) * 2; }" });
});

it("keeps project filenames and their corresponding reference implementations", async () => {
  db.course.mockResolvedValue({ sourceCode: "", privateConfig: { fileSources: {
    api: { referenceSolution: "int add(int, int);" },
    impl: { referenceSolution: "int add(int a,int b){return a+b;}" }
  } } });
  const content = await getCodingAiAuthoringContext({ scope: "course", activity: { ...activity, config: { language: "c", prompt: "Write add.", files: [
    { id: "api", name: "ops.h", starterCode: "" }, { id: "impl", name: "ops.c", starterCode: "" }
  ] } } });
  expect(content.blocks.slice(-2)).toEqual([
    { kind: "code", title: "Reference solution: ops.h", code: "int add(int, int);", language: "c" },
    { kind: "code", title: "Reference solution: ops.c", code: "int add(int a,int b){return a+b;}", language: "c" }
  ]);
});
