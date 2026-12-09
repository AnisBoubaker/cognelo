import { describe, expect, it, vi } from "vitest";
import { strFromU8, unzipSync } from "fflate";
import { evaluateFunctionTests, functionTestArchive } from "./function-test-runner";
import { functionSuiteSchema } from "./function-tests";
import { calculateHomeworkFeedback, defaultHomeworkGrading, homeworkFeedbackDraft } from "./rubric";

const testCase = { title: "Example", code: "print(f(2))", stdin: "", expectedOutput: "3" };
const suite = { filePath: "src/functions.py", name: "f", weight: 1, cases: [testCase] };
const teacher = [{ path: suite.filePath, text: "def helper(x): return x+1\n\ndef f(x): return helper(x)\n" }];
const execution = (passed = true) => ({ passed, output: passed ? "3\n" : "0\n", status: "", compileOutput: "", stderr: "" });
describe("isolated homework function tests", () => {
  it("splices only the targeted top-level definition and retains other source files verbatim", async () => {
    const reference = [...teacher, { path: "src/library.py", text: "VALUE = 85" }];
    const student = [{ path: suite.filePath, text: "def helper(x): return 0\n\ndef f(x):\n    def inner(): return helper(x)\n    return inner()\n" }, { path: "src/library.py", text: "VALUE = 0" }];
    const execute = vi.fn().mockResolvedValue(execution());
    const result = await evaluateFunctionTests(reference, student, [suite], execute);
    expect(result.privateTestCases[0]).toMatchObject({ expectedOutput: "3", execution: { output: "3\n", passed: true } });
    expect(execute.mock.calls[1][1]).toEqual([{ path: suite.filePath, text: "def helper(x): return x+1\n\ndef f(x):\n    def inner(): return helper(x)\n    return inner()\n" }, reference[1]]);
  });
  it("awards zero for missing or ambiguous definitions and still checks the reference", async () => {
    for (const [text, reason] of [["def other(): pass", "missing"], ["def f(x): return 1\ndef f(x): return 2", "ambiguous"]]) {
      const execute = vi.fn().mockResolvedValue(execution());
      const result = await evaluateFunctionTests(teacher, [{ path: suite.filePath, text }], [suite], execute);
      expect(execute).toHaveBeenCalledTimes(1);
      expect(result.testScore).toBe(0);
      expect(result.privateTestCases[0]).toMatchObject({ execution: null, skippedReason: reason });
    }
  });
  it("aborts a grade for a failing reference case or runner outage", async () => {
    const compileFailure = { ...execution(false), output: "", status: "Compilation Error", compileOutput: "compiler diagnostic" };
    const cases: Parameters<typeof evaluateFunctionTests>[4] = { cases: [] };
    await expect(evaluateFunctionTests(teacher, [], [suite], async () => compileFailure, cases)).rejects.toMatchObject({ code: "HOMEWORK_TEST_SETUP" });
    expect(cases.cases).toMatchObject([{ expectedOutput: "3", referenceFailure: compileFailure, execution: null }]);
    await expect(evaluateFunctionTests(teacher, teacher, [suite], vi.fn().mockResolvedValueOnce(execution()).mockRejectedValueOnce(new Error("runner unavailable")))).rejects.toThrow("runner unavailable");
  });
  it("defaults a function to weight one and accepts an explicit zero", () => {
    const { weight: _weight, ...fields } = suite;
    expect(functionSuiteSchema.parse(fields).weight).toBe(1);
    expect(functionSuiteSchema.parse({ ...fields, weight: 0 }).weight).toBe(0);
    expect(functionSuiteSchema.safeParse({ ...fields, weight: -1 }).success).toBe(false);
  });
  it("runs and reports zero-weight tests even when their reference fails", async () => {
    const unscored = { ...suite, name: "helper", weight: 0 };
    const execute = vi.fn().mockResolvedValueOnce(execution(false)).mockResolvedValueOnce(execution(false)).mockResolvedValue(execution());
    const result = await evaluateFunctionTests(teacher, teacher, [unscored, suite], execute);
    expect(execute).toHaveBeenCalledTimes(4);
    expect(result).toMatchObject({ testScore: 100,
      testResults: [{ name: "helper", weight: 0, passed: 0, total: 1 }, { name: "f", weight: 1, passed: 1, total: 1 }],
      privateTestCases: [{ name: "helper", weight: 0, passed: false, referencePassed: false }, { name: "f", weight: 1, passed: true, referencePassed: true }]
    });
    const report = await evaluateFunctionTests(teacher, teacher, [unscored], async () => execution());
    expect(report).toMatchObject({ testScore: null, testResults: [{ name: "helper", weight: 0, passed: 1, total: 1 }] });
  });
  it("packages project files separately from infrastructure and refuses traversal", () => {
    const js = functionTestArchive("python", "/bin/python3", teacher, suite, testCase);
    const archive = unzipSync(Buffer.from(js, "base64"));
    expect(strFromU8(archive["project/src/functions.py"])).toBe(teacher[0].text);
    expect(strFromU8(archive.run)).toContain("driver.py");
    expect(() => functionTestArchive("python", "/bin/python3", [...teacher, { path: "../outside.py", text: "" }], suite, testCase)).toThrow();
  });
  it("keeps mixed grades pending until each contributing component is assessed, counting a real zero", () => {
    const policy = { ...defaultHomeworkGrading(false), enabled: true, codeWeightPercent: 40, testWeightPercent: 60,
      code: { instructions: "", criteria: [{ id: "quality", title: "Quality", description: "", weightPercent: 100 }] } };
    const draft = homeworkFeedbackDraft(policy, []);
    draft.code.criteria[0].scorePercent = 80;
    expect(calculateHomeworkFeedback(draft).combinedScore).toBeNull();
    expect(calculateHomeworkFeedback({ ...draft, testScore: 0 }).combinedScore).toBe(32);
    expect(calculateHomeworkFeedback({ ...draft, testScore: 50 }).combinedScore).toBe(62);
  });
});
