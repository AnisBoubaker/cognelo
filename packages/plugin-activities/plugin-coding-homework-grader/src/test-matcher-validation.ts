import { AppError } from "@cognelo/core";
import { validateHomeworkMatcher } from "./output-matcher";
import type { HomeworkFunctionCase } from "./function-tests";

export function assertValidTestMatchers(cases: HomeworkFunctionCase[]) {
  for (const test of cases) {
    try { validateHomeworkMatcher(test); }
    catch (error) { throw new AppError(400, "HOMEWORK_TEST_PATTERN", test.title + ": " + (error instanceof Error ? error.message : "Invalid pattern.")); }
  }
}
