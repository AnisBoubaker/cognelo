import { describe, expect, it } from "vitest";
import { inspectSolutionFunction, replaceSolutionFunctionBody } from "./solution-function-edit";

describe("teacher solution body editing", () => {
  const c = { path: "src/math.c", text: "static int abs_diff(int x, int y);\r\nstatic int abs_diff(int x, int y) { return x - y; }\r\nint other(void) { return 8; }\r\n" };
  it("keeps C declarations and neighboring code byte-for-byte while refreshing their offsets", async () => {
    const updated = await replaceSolutionFunctionBody(c, "abs_diff", "\n    return x < y ? y - x : x - y;\n");
    expect(updated.text).toBe(c.text.replace(" return x - y; ", "\r\n    return x < y ? y - x : x - y;\r\n"));
    expect(updated.after[0].signature).toEqual(updated.before[0].signature);
    expect(updated.after[1].functionCode).toEqual(updated.before[1].functionCode);
    expect(updated.after[1].startOffset).toBeGreaterThan(updated.before[1].startOffset!);
  });

  it("rejects changes crossing C function boundaries or changing file-wide directives", async () => {
    await expect(replaceSolutionFunctionBody(c, "abs_diff", " return 0; } int extra(void) { return 3; "))
      .rejects.toMatchObject({ code: "HOMEWORK_SOLUTION_BODY_ONLY" });
    await expect(replaceSolutionFunctionBody(c, "abs_diff", "\n#define SIZE 9\nreturn x-y;\n"))
      .rejects.toMatchObject({ code: "HOMEWORK_SOLUTION_C_DIRECTIVES" });
    await expect(replaceSolutionFunctionBody(c, "abs_diff", "\nif (x) { return y;\n"))
      .rejects.toMatchObject({ code: "HOMEWORK_SOLUTION_PARSE_FAILED" });
  });

  it("allows valid C line continuations inside the preserved body", async () => {
    const continued = ["", "    return x \\", "      - y;", ""].join("\n");
    const result = await replaceSolutionFunctionBody(c, "abs_diff", continued);
    expect(result.after[0].functionCode).toContain("return x \\\r\n      - y;");
  });

  const python = { path: "src/math.py", text: "@instrument\ndef diff(\n    left: int, right: int = 2\n) -> int:\n    return left - right\n\nCOST = 2\n" };
  it("keeps Python decorators, annotations, defaults and module code intact", async () => {
    const before = await inspectSolutionFunction(python, "diff");
    expect(before.declaration).toBe("@instrument\ndef diff(\n    left: int, right: int = 2\n) -> int:");
    expect(before.body).toBe("\n    return left - right");
    const result = await replaceSolutionFunctionBody(python, "diff", "\n    if left < right:\n        return right - left\n    return left - right\n");
    expect(result.text).toBe(python.text.replace("    return left - right", "    if left < right:\n        return right - left\n    return left - right"));
  });

  it("keeps Python edits inside the function and rejects ambiguous targets", async () => {
    await expect(replaceSolutionFunctionBody(python, "diff", "\n    return 0\nCOST = 100")).rejects.toMatchObject({ code: "HOMEWORK_SOLUTION_BODY_ONLY" });
    await expect(replaceSolutionFunctionBody(python, "diff", "\n")).rejects.toMatchObject({ code: "HOMEWORK_SOLUTION_PARSE_FAILED" });
    await expect(inspectSolutionFunction({ ...python, text: python.text + "\ndef diff(): pass\n" }, "diff"))
      .rejects.toMatchObject({ code: "HOMEWORK_SOLUTION_FUNCTION_UNAVAILABLE" });
  });
});
