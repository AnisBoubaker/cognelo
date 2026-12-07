import { parseCodingHomeworkSourceFiles } from "./parsers";
import type { HomeworkFunctionCase } from "./function-tests";

/** Normalize an AI snippet consisting of one ordinary, zero-argument test function. */
export async function normalizeGeneratedHarness(
  test: HomeworkFunctionCase, language: "c" | "python", filePath: string, referenceNames: ReadonlySet<string>
): Promise<HomeworkFunctionCase> {
  const code = test.code.trim();
  const header = language === "c"
    ? /^(?:static\s+)?void\s+([\p{L}_][\p{L}\p{N}_]*)\s*\(\s*(?:void\s*)?\)\s*\{/u.exec(code)
    : /^def\s+([\p{L}_][\p{L}\p{N}_]*)\s*\(\s*\)\s*:/u.exec(code);
  if (!header || referenceNames.has(header[1])) return test;
  const { functions, diagnostics } = await parseCodingHomeworkSourceFiles([{ path: filePath, content: code, languageKey: language }]);
  const [wrapper] = functions;
  if (diagnostics.some(diagnostic => diagnostic.severity === "error") || functions.length !== 1 ||
      wrapper.functionName !== header[1] || wrapper.startOffset !== 0 || wrapper.endOffset !== code.length) return test;

  if (language === "c") {
    // The generated translation unit already runs the snippet inside a void function.
    return { ...test, code: code.slice(header[0].length - 1) };
  }
  // Keep indentation and literal contents intact.
  const called = `${code}\n${wrapper.functionName}()`;
  return called.length <= 8000 ? { ...test, code: called } : test;
}
