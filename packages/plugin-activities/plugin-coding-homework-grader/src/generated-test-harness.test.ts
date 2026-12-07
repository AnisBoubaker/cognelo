import { expect, it } from "vitest";
import { normalizeGeneratedHarness } from "./generated-test-harness";

const referenceNames = new Set(["calculate_tax", "lookup_rate"]);
const sample = { title: "Tax bracket", stdin: "", expectedOutput: "20" };

it.each([
  { language: "c" as const, filePath: "invoice.c", wrapper: 'void check_bracket(void) { printf("%d", calculate_tax(100)); }', expected: '{ printf("%d", calculate_tax(100)); }' },
  { language: "python" as const, filePath: "invoice.py", wrapper: "def check_bracket():\n    print(calculate_tax(100))", expected: "def check_bracket():\n    print(calculate_tax(100))\ncheck_bracket()" }
])("runs a standalone $language wrapper regardless of its name", async ({ language, filePath, wrapper, expected }) => {
  await expect(normalizeGeneratedHarness({ ...sample, code: wrapper }, language, filePath, referenceNames))
    .resolves.toEqual({ ...sample, code: expected });
});

it.each([
  "def lookup_rate():\n    print(calculate_tax(100))",
  "def check_bracket(amount):\n    print(calculate_tax(amount))",
  "def check_bracket():\n    print(calculate_tax(100))\ncheck_bracket()",
  "print(calculate_tax(100))"
])("keeps executable snippets and ambiguous wrappers as authored (%j)", async code => {
  const test = { ...sample, code };
  await expect(normalizeGeneratedHarness(test, "python", "invoice.py", referenceNames)).resolves.toBe(test);
});
