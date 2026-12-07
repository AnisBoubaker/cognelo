import { RE2 } from "re2-wasm";
import type { HomeworkFunctionCase } from "./function-tests";

type Matcher = Pick<HomeworkFunctionCase, "expectedOutput" | "outputMatchMode" | "containsLinesOrderMatters">;
const lines = (value: string) => value.replace(/\r\n?/g, "\n").split("\n").map(line => line.trimEnd());

export function validateHomeworkMatcher(test: Matcher) {
  if (test.outputMatchMode !== "regex") return;
  try { new RE2(test.expectedOutput, "u"); }
  catch { throw new Error("Invalid regular expression. Use RE2 syntax without lookaround or backreferences."); }
}

export function matchesHomeworkOutput(test: Matcher, stdout: string) {
  if (test.outputMatchMode === "regex") return new RE2(test.expectedOutput, "u").test(stdout);
  if (test.outputMatchMode === "contains_lines") {
    const output = lines(stdout).join("\n");
    const required = lines(test.expectedOutput).filter(line => line.trim().length);
    // Each repeated literal consumes another occurrence; ordered mode shares a cursor across literals.
    const positions = new Map<string, number>();
    let cursor = 0;
    return required.length > 0 && required.every(line => {
      const index = output.indexOf(line, test.containsLinesOrderMatters ? cursor : positions.get(line) ?? 0);
      if (index < 0) return false;
      cursor = index + line.length;
      positions.set(line, cursor);
      return true;
    });
  }
  const normalize = (value: string) => value.replace(/\r\n/g, "\n").replace(/\n$/, "");
  return normalize(stdout) === normalize(test.expectedOutput);
}
