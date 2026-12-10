import type { CodingHomeworkParsedFunction } from "./algorithm";
import { cPreprocessorDirectives, cTopLevelDeclarations, tokenizeCSourceIdentity } from "./parsers";
import type { HomeworkIsolationContext } from "./function-isolation";
import type { HomeworkTestExecution } from "./function-tests";

type Kind = "type" | "declaration" | "object" | "function";
type Definition = { names: string[]; text: string; path: string; kind: Kind; declaration?: string; local?: boolean };
const identifier = /^[A-Za-z_]\w*$/;
const standardHeaders = new Set(["assert.h", "complex.h", "ctype.h", "errno.h", "float.h", "inttypes.h", "limits.h", "math.h",
  "setjmp.h", "signal.h", "stdarg.h", "stdbool.h", "stddef.h", "stdint.h", "stdio.h", "stdlib.h", "string.h", "time.h"]);

function outerTokens(tokens: string[]) {
  const result: string[] = [];
  let depth = 0;
  for (const token of tokens) {
    if (token === ")" || token === "]" || token === "}") depth--;
    if (!depth) result.push(token);
    if (token === "(" || token === "[" || token === "{") depth++;
  }
  return result;
}

function declarationSymbols(text: string, path: string): Definition | undefined {
  if (cPreprocessorDirectives(text).length) return;
  const tokens = tokenizeCSourceIdentity(text);
  const outer = outerTokens(tokens);
  const type = outer[0] === "typedef";
  const tagIndex = outer.findIndex(token => ["struct", "union", "enum"].includes(token));
  const tag = tagIndex >= 0 && identifier.test(outer[tagIndex + 1] ?? "") ? outer[tagIndex + 1] : null;
  const brace = outer.indexOf("{");
  const hasBody = brace >= 0 && !outer.slice(0, brace).includes("=");
  const close = outer.lastIndexOf("}");
  const forwardTag = tag && !hasBody && outer[tagIndex + 2] === ";";
  const names = tag && (hasBody || forwardTag) ? [tag] : [];
  if (tagIndex >= 0 && outer[tagIndex] === "enum" && hasBody) {
    const opening = tokens.indexOf("{"), closing = tokens.lastIndexOf("}");
    const members = outerTokens(tokens.slice(opening + 1, closing));
    for (let i = 0; i < members.length; i++) {
      if ((i === 0 || members[i - 1] === ",") && identifier.test(members[i])) names.push(members[i]);
    }
  }
  const declarators = (hasBody ? outer.slice(close + 1) : outer).slice(0, -1);
  const pointer = tokens.findIndex((token, i) => token === "(" && tokens[i + 1] === "*"
    && identifier.test(tokens[i + 2] ?? "") && tokens[i + 3] === ")" && tokens[i + 4] === "(");
  if (pointer >= 0) names.push(tokens[pointer + 2]);
  let prototype = false;
  for (const part of declarators.join(" ").split(" , ")) {
    const beforeInitializer = part.split(" = ")[0].split(" ");
    const argumentsStart = beforeInitializer.indexOf("(");
    const arrayStart = beforeInitializer.indexOf("[");
    const end = argumentsStart >= 0 ? argumentsStart : arrayStart >= 0 ? arrayStart : beforeInitializer.length;
    const name = beforeInitializer[end - 1] ?? "";
    if (pointer < 0 && identifier.test(name) && (hasBody || end >= 2) && !forwardTag) {
      names.push(name);
      prototype ||= argumentsStart >= 0;
    }
  }
  if (!names.length) return;
  const kind = type || (hasBody && !declarators.length) ? "type" : forwardTag || prototype || outer.includes("extern") && !outer.includes("=") ? "declaration" : "object";
  return { names: [...new Set(names)], text, path, kind, local: outer.includes("static") };
}

function fileDefinitions(path: string, text: string, functions: readonly CodingHomeworkParsedFunction[]) {
  const definitions = cTopLevelDeclarations(text, functions).flatMap(statement => declarationSymbols(statement, path) ?? []);
  for (const fn of functions) {
    const brace = fn.bodyStartOffset === undefined ? -1 : fn.bodyStartOffset - 1 - (fn.startOffset ?? 0);
    const heading = fn.functionCode.slice(0, brace).trim();
    definitions.push({ names: [fn.functionName], path, kind: "function", text: fn.functionCode,
      declaration: heading && !cPreprocessorDirectives(fn.functionCode).length ? heading + ";" : undefined,
      local: tokenizeCSourceIdentity(heading).includes("static") });
  }
  return definitions;
}

function fileSections(files: HomeworkIsolationContext["student"], functions: readonly CodingHomeworkParsedFunction[]) {
  const byPath = new Map<string, CodingHomeworkParsedFunction[]>();
  for (const fn of functions) {
    const list = byPath.get(fn.sourcePath) ?? [];
    list.push(fn);
    byPath.set(fn.sourcePath, list);
  }
  return files.flatMap(file => fileDefinitions(file.path, file.text, byPath.get(file.path) ?? []));
}

function missingSymbols(execution: HomeworkTestExecution) {
  const names = new Set<string>();
  const diagnostics = execution.compileOutput || execution.stderr;
  const quoted = /(?:implicit declaration of function|unknown type name|undefined reference to)\s+['‘`]([A-Za-z_]\w*)['’]|['‘]([A-Za-z_]\w*)['’]\s+undeclared/g;
  const incomplete = /(?:undefined type ['‘](?:struct|union|enum)\s+([A-Za-z_]\w*)|(?:struct|union|enum)\s+([A-Za-z_]\w*)[^\r\n]*incomplete)/g;
  for (const pattern of [quoted, incomplete]) for (const match of diagnostics.matchAll(pattern)) names.add(match[1] ?? match[2]);
  return names;
}

// These are call-site errors. A working build of the student's original project
// cannot excuse a call that depends on changing the reference signature.
export function cCallSignatureError(execution: HomeworkTestExecution, referenceNames: ReadonlySet<string>) {
  if (/error: (?:too (?:many|few) arguments to function|incompatible type for argument|passing argument \d+ of .* makes (?:pointer|integer) from|passing argument \d+ of .* from incompatible pointer type)/.test(execution.compileOutput)) {
    return true;
  }
  return [...execution.compileOutput.matchAll(/error: conflicting types for ['‘]([A-Za-z_]\w*)['’]/g)].some(match => referenceNames.has(match[1]));
}

export function prepareCTestDependencies(context: HomeworkIsolationContext) {
  const teacher = fileSections(context.teacher, context.referenceFunctions);
  const protectedNames = new Set([...context.protectedNames, ...teacher.flatMap(definition => definition.names)]);
  for (const { text } of context.teacher) {
    for (const directive of cPreprocessorDirectives(text)) {
      const name = /^(?:#|%:|\?\?=)\s*define\s+([A-Za-z_]\w*)/.exec(directive)?.[1];
      if (name) protectedNames.add(name);
    }
  }
  const candidates = new Map<string, Definition[]>();
  const eligible = context.student.filter(file => !context.providedPaths.has(file.path));
  const studentHeaders = new Set(eligible.flatMap(file => cPreprocessorDirectives(file.text).flatMap(directive =>
    /^#\s*include\s*<([a-z]+\.h)>/.exec(directive)?.[1] ?? [])));
  for (const definition of fileSections(eligible, context.studentFunctions)) {
    if (definition.names.some(name => protectedNames.has(name))
      || (definition.kind === "function" && !definition.declaration)) continue;
    for (const name of definition.names) {
      const list = candidates.get(name) ?? [];
      list.push(definition);
      candidates.set(name, list);
    }
  }
  const selected = new Set<Definition>();
  const headers = new Set<string>();
  const teacherDeclarations = new Map<string, string>();
  const origins = new Set([context.target.sourcePath]);
  const resolvedNames = new Set<string>();
  function adopt(name: string, kinds: Kind[]) {
    const available = (candidates.get(name) ?? []).filter(item => kinds.includes(item.kind) && (!item.local || origins.has(item.path)));
    const own = available.filter(item => item.path === context.target.sourcePath);
    const preferred = own.length ? own : available;
    if (preferred.length !== 1) return false;
    const match = preferred[0];
    if (selected.has(match) || match.names.some(symbol => resolvedNames.has(symbol))) return false;
    selected.add(match);
    origins.add(match.path);
    for (const symbol of match.names) resolvedNames.add(symbol);
    return true;
  }
  return {
    owns: (name: string) => protectedNames.has(name),
    addMissing(execution: HomeworkTestExecution) {
      if (execution.status !== "Compilation Error") return false;
      let changed = false;
      for (const name of missingSymbols(execution)) {
        changed = adopt(name, ["type", "object", "function"]) || changed;
      }
      for (const match of execution.compileOutput.matchAll(/implicit declaration of function\s+['‘]([A-Za-z_]\w*)['’]/g)) {
        const name = match[1];
        if (teacherDeclarations.has(name)) continue;
        const reference = teacher.filter(item => item.kind === "function" && item.declaration && item.names.includes(name)
          && (!item.local || item.path === context.target.sourcePath));
        if (reference.length === 1) {
          teacherDeclarations.set(name, reference[0].declaration!);
          changed = true;
        }
      }
      for (const match of execution.compileOutput.matchAll(/note:[^\r\n]*include\s+['‘]?<([a-z]+\.h)>/g)) {
        const header = match[1];
        if (!headers.has(header) && standardHeaders.has(header) && studentHeaders.has(header)) {
          headers.add(header);
          changed = true;
        }
      }
      return changed;
    },
    prelude() {
      const definitions = [...selected];
      return [
        ...[...headers].map(header => `#include <${header}>`),
        ...definitions.filter(item => item.kind === "type").reverse().map(item => item.text),
        ...teacherDeclarations.values(),
        ...definitions.flatMap(item => item.declaration ?? []),
        ...definitions.filter(item => item.kind === "object").reverse().map(item => item.text),
        ...definitions.filter(item => item.kind === "function").map(item => item.text)
      ].join("\n");
    }
  };
}
