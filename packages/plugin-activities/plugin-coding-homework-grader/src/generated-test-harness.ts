import { parseCodingHomeworkSourceFiles } from "./parsers";
import type { HomeworkFunctionCase, HomeworkFunctionSuite } from "./function-tests";

/** Accept a single conventional wrapper from an AI response without changing teacher-authored cases. */
export async function normalizeGeneratedHarness(
  test: HomeworkFunctionCase, language: "c" | "python", target: Pick<HomeworkFunctionSuite, "filePath" | "name">
): Promise<HomeworkFunctionCase> {
  const code = test.code.trim();
  const header = language === "c"
    ? /^(?:static\s+)?void\s+(test|test_case|run_test)\s*\(\s*(?:void\s*)?\)\s*\{/.exec(code)
    : /^def\s+(test|test_case|run_test)\s*\(\s*\)\s*:/.exec(code);
  if (!header || header[1] === target.name) return test;
  const { functions, diagnostics } = await parseCodingHomeworkSourceFiles([{ path: target.filePath, content: code, languageKey: language }]);
  const [wrapper] = functions;
  if (diagnostics.some(diagnostic => diagnostic.severity === "error") || functions.length !== 1 ||
      wrapper.functionName !== header[1] || wrapper.startOffset !== 0 || wrapper.endOffset !== code.length) return test;

  if (language === "c") {
    // The generated translation unit already runs the snippet inside a void function.
    return { ...test, code: code.slice(header[0].length - 1) };
  }
  // Keep indentation and literal contents intact. A wrapper named for the target would shadow it.
  const called = `${code}\n${wrapper.functionName}()`;
  return called.length <= 8000 ? { ...test, code: called } : test;
}
