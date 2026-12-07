import { describe, expect, it, vi } from "vitest";
import { checkGeneratedCases, homeworkCaseFingerprint } from "./function-reference-check";
import type { HomeworkFunctionCase } from "./function-tests";

const first = { title: "first", stdin: "", code: "bad()", expectedOutput: "10" };
const second = { ...first, title: "second", code: "correct()" };
const diagnostic = { status: "Compilation Error", output: "", error: "missing name" };
const signal = () => new AbortController().signal;
function verdict(test: HomeworkFunctionCase) {
  const passed = test.code === "correct()";
  return { revision: "a".repeat(64), fingerprint: homeworkCaseFingerprint({ filePath: "src/main.py", name: "target" }, test),
    passed, diagnostic: passed ? null : diagnostic };
}

describe("generated homework reference checks", () => {
  it("repairs and rechecks only failures, passing the actual diagnostic and original test", async () => {
    const check = vi.fn(async test => verdict(test));
    const repair = vi.fn(async test => ({ ...test, code: "correct()" }));
    const batch = await checkGeneratedCases([second, first], check, repair, signal());
    expect(repair).toHaveBeenCalledExactlyOnceWith(first, diagnostic, undefined);
    expect(check.mock.calls.map(([item]) => item.code)).toEqual(["correct()", "bad()", "correct()"]);
    expect(batch.cases.map(test => [test.title, test.referenceCheck?.passed])).toEqual([["second", true], ["first", true]]);
  });
  it("retains the checked original if correction fails and still checks later cases", async () => {
    const batch = await checkGeneratedCases([first, second], async test => verdict(test), async () => { throw Error("invalid correction"); }, signal());
    expect(batch.cases[0]).toMatchObject({ ...first, referenceCheck: { passed: false, diagnostic } });
    expect(batch.cases[1].referenceCheck?.passed).toBe(true);
  });
  it("retains the latest failed correction with its own diagnostics", async () => {
    const batch = await checkGeneratedCases([first], async test => ({ ...verdict(test), diagnostic: { ...diagnostic, error: test.code } }),
      async test => ({ ...test, code: "still_bad()" }), signal());
    expect(batch.cases[0]).toMatchObject({ code: "still_bad()", referenceCheck: { passed: false, diagnostic: { error: "still_bad()" } } });
  });
  it("keeps a passing reference run when a requirements repair breaks execution", async () => {
    const review = vi.fn().mockResolvedValueOnce({ status: "needs_review" }).mockResolvedValueOnce({ status: "supported" });
    const batch = await checkGeneratedCases([second], async test => verdict(test), async () => first, signal(), review);
    expect(batch.cases[0]).toMatchObject({ ...second, referenceCheck: { passed: true }, conformance: { status: "needs_review" } });
  });
  it("returns already verified tests and all remaining drafts when verification expires", async () => {
    const deadline = new AbortController();
    const check = vi.fn(async (test: HomeworkFunctionCase) => {
      if (test.title === "slow") {
        deadline.abort();
        deadline.signal.throwIfAborted();
      }
      return verdict(test);
    });
    const progress = vi.fn();
    const batch = await checkGeneratedCases([second, { ...first, title: "slow" }, first], check, vi.fn(), signal(), undefined, {
      deadline: deadline.signal, onProgress: progress
    });
    expect(batch.verificationInterrupted).toBe(true);
    expect(batch.cases).toMatchObject([{ title: second.title, referenceCheck: { passed: true } }, { title: "slow" }, { title: first.title }]);
    expect(batch.cases.slice(1).every(test => !test.referenceCheck && test.origin === "ai")).toBe(true);
    expect(progress.mock.calls).toEqual([[1]]);
    expect(check).toHaveBeenCalledTimes(2);
  });
  it("distinguishes unavailable execution and cancellation from a test failure", async () => {
    const repair = vi.fn();
    const batch = await checkGeneratedCases([second, first], async test => {
      if (test === first) throw Error("worker offline");
      return verdict(test);
    }, repair, signal());
    expect(batch.verificationInterrupted).toBe(true);
    expect(batch.cases[0].referenceCheck?.passed).toBe(true);
    expect(batch.cases[1].referenceCheck).toBeUndefined();
    expect(repair).not.toHaveBeenCalled();
    const controller = new AbortController();
    await expect(checkGeneratedCases([first], async test => verdict(test), async () => { controller.abort(); throw Error(); }, controller.signal)).rejects.toThrow();
  });
});
