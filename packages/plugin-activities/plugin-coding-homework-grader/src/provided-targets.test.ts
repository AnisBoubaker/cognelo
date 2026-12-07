import { describe, it, expect } from "vitest";
import { assessableSource } from "./grading-source";
import { selectLearnerFunctions, readProvidedCodeBaseline } from "./provided-code";
import { generatePreparedHomeworkQuestions } from "./prepared-question-generation";

const policy = { providedFiles: ["starter.c"], providedFunctions: [{ filePath: "main.c", name: "helper" }] };
const baseline = { version: 1 as const, sourceVersion: "f".repeat(64), files: [], functions: [], ...policy };
describe("explicit provided code", () => {
  it("preserves ownership on a frozen baseline and excludes even changed submitted code by path", () => {
    const parsed = readProvidedCodeBaseline(baseline)!;
    const functions = ["starter.c", "main.c", "another.c"].map(path => ({ functionCode: "changed", functionName: "helper", file: { path, languageKey: "c" } }));
    expect(selectLearnerFunctions(functions, parsed).eligible).toEqual([functions[2]]);
  });
  it("does not use unparsable provided code as fallback material for questions", async () => {
    const input: Parameters<typeof generatePreparedHomeworkQuestions>[0] = {
      scope: { courseId: "course", user: { id: "teacher", email: "teacher@example.test", name: null, firstName: null, lastName: null, roles: ["teacher"] } },
      referenceSnapshot: {}, questionLanguage: "en", connection: { provider: "ollama", baseUrl: null, apiKey: null, model: "local" },
      sources: [{ path: "main.c", content: "int helper(void) {", languageKey: "c" }], providedCode: baseline, settings: {} };
    await expect(generatePreparedHomeworkQuestions(input)).rejects.toMatchObject({ code: "HOMEWORK_NO_ELIGIBLE_CODE" });
  });
  it.each([["main.c","int helper(){return 999;}\nint solve(){return 42;}"], ["main.py","def helper():\n    return 999\n\ndef solve(): return 42"]])("omits supplied implementations from rubric evidence and retains line numbers in %s", async (path, text) => {
    const filtered = await assessableSource({ providedFunctions: [{ filePath: path, name: "helper" }] }, path, text);
    expect(filtered).not.toContain("999");
    expect(filtered.split("\n").findIndex(line => line.includes("solve"))).toBe(text.split("\n").findIndex(line => line.includes("solve")));
    expect(await assessableSource({ providedFiles: [path] }, path, text)).toBe("");
  });
});
