import { AppError } from "@cognelo/core";
import { cFunctionBodyBoundariesMatch, cPreprocessorDirectives, parseCodingHomeworkSourceFiles } from "./parsers";
import { homeworkSourceLanguage } from "./source-language";

type File = { path: string; text: string };

async function parseFile({ path, text }: File, language: "c" | "python") {
  const result = await parseCodingHomeworkSourceFiles([{ path, content: text, languageKey: language }]);
  if (result.diagnostics.some(issue => issue.severity === "error")) {
    throw new AppError(400, "HOMEWORK_SOLUTION_PARSE_FAILED", "Check the function body for syntax errors.", { issues: result.diagnostics });
  }
  return result.functions;
}

export async function inspectSolutionFunction(file: File, name: string) {
  const language = homeworkSourceLanguage(file.path);
  if (!language) throw new AppError(409, "HOMEWORK_SOLUTION_FUNCTION_UNAVAILABLE", "Choose a C or Python function.");
  const functions = await parseFile(file, language);
  const matches = functions.filter(fn => fn.functionName === name);
  const [fn] = matches;
  if (matches.length !== 1 || fn.startOffset === undefined || fn.endOffset === undefined ||
      fn.bodyStartOffset === undefined || fn.bodyEndOffset === undefined) {
    throw new AppError(409, "HOMEWORK_SOLUTION_FUNCTION_UNAVAILABLE", "Only a function with a single identifiable definition can be edited.");
  }
  return { language, functions, index: functions.indexOf(fn), start: fn.bodyStartOffset, end: fn.bodyEndOffset,
    declaration: file.text.slice(fn.startOffset, fn.bodyStartOffset),
    body: file.text.slice(fn.bodyStartOffset, fn.bodyEndOffset) } as const;
}

export async function replaceSolutionFunctionBody(file: File, name: string, enteredBody: string) {
  const edit = await inspectSolutionFunction(file, name);
  const normalized = enteredBody.replace(/\r\n?/g, "\n");
  const newBody = edit.language === "python" ? normalized.trimEnd() : normalized;
  const body = file.text.includes("\r\n") ? newBody.replace(/\n/g, "\r\n") : newBody;
  if (body === edit.body) return { text: file.text, before: edit.functions, after: edit.functions };
  const text = file.text.slice(0, edit.start) + body + file.text.slice(edit.end);
  if (edit.language === "c" && JSON.stringify(cPreprocessorDirectives(file.text)) !== JSON.stringify(cPreprocessorDirectives(text))) {
    throw new AppError(400, "HOMEWORK_SOLUTION_C_DIRECTIVES", "Keep preprocessor directives unchanged when editing a C function.");
  }
  const after = await parseFile({ path: file.path, text }, edit.language);
  const changed = after[edit.index];
  // The original declaration and the rest of the file come from the saved source. The parser
  // must also locate the complete replacement inside the same definition.
  if (after.length !== edit.functions.length || changed?.functionName !== name ||
      changed.bodyStartOffset !== edit.start || changed.bodyEndOffset !== edit.start + body.length ||
      (edit.language === "c" && !cFunctionBodyBoundariesMatch(text, edit.start, edit.start + body.length)) ||
      edit.functions.some((fn, index) => index !== edit.index && fn.functionCode !== after[index].functionCode)) {
    throw new AppError(400, "HOMEWORK_SOLUTION_BODY_ONLY", "Edit only this function’s body. Its declaration and surrounding definitions are fixed.");
  }
  return { text, before: edit.functions, after };
}
