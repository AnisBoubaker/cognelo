import { describe, expect, it } from "vitest";
import { matchesHomeworkOutput, validateHomeworkMatcher } from "./output-matcher";
import { functionCaseSchema } from "./function-tests";

describe("homework output matching", () => {
  it("preserves exact matching for legacy cases, including significant spaces", () => {
    expect(matchesHomeworkOutput({ expectedOutput: "value" }, "value\r\n")).toBe(true);
    expect(matchesHomeworkOutput({ expectedOutput: "value" }, " value\n")).toBe(false);
  });
  it("handles surrounding output, duplicate literals, and optional ordering", () => {
    const test = { expectedOutput: "first\n\nsecond  \nfirst", outputMatchMode: "contains_lines" as const };
    const actual = "First: first first\r\nSecond: second!";
    expect(matchesHomeworkOutput(test, actual)).toBe(true);
    expect(matchesHomeworkOutput({ ...test, containsLinesOrderMatters: true }, actual)).toBe(false);
    expect(matchesHomeworkOutput(test, "first then second")).toBe(false);
    expect(matchesHomeworkOutput({ ...test, containsLinesOrderMatters: true }, "first then second then first")).toBe(true);
  });
  it("uses RE2 and rejects unusable expectations", () => {
    expect(matchesHomeworkOutput({ outputMatchMode: "regex", expectedOutput: "^sum=\\d+$" }, "sum=12")).toBe(true);
    expect(() => validateHomeworkMatcher({ outputMatchMode: "regex", expectedOutput: "[" })).toThrow();
    expect(functionCaseSchema.safeParse({ title: "Example", code: "f()", outputMatchMode: "contains_lines", expectedOutput: "  " }).success).toBe(false);
  });
});
