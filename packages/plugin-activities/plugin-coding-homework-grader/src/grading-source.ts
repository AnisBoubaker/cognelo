import { AppError } from "@cognelo/core";
import { parseCodingHomeworkSourceFiles } from "./parsers";
import { homeworkSourceLanguage } from "./source-language";
import { isProvided, type ProvidedTargets } from "./provided-targets";

/** Blank excluded definitions in place so feedback can cite original line numbers. */
export async function assessableSource(rules: ProvidedTargets, path: string, text: string) {
  if (isProvided(rules, path)) return "";
  if (!rules.providedFunctions?.some(fn => fn.filePath === path)) return text;
  const parsed = await parseCodingHomeworkSourceFiles([{ path, content: text, languageKey: homeworkSourceLanguage(path) ?? "" }]);
  if (parsed.diagnostics.some(issue => issue.severity === "error")) {
    throw new AppError(422, "HOMEWORK_PROVIDED_CODE_PARSE", `Review ${path} manually. Its provided functions could not be isolated reliably.`);
  }
  for (const fn of parsed.functions.filter(fn => isProvided(rules, path, fn.functionName)).reverse()) {
    const start = fn.startOffset!, end = fn.endOffset!;
    text = text.slice(0, start) + text.slice(start, end).replace(/[^\r\n]/g, " ") + text.slice(end);
  }
  return text;
}
