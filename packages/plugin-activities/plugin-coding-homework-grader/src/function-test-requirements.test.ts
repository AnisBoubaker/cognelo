import { describe, expect, it, vi } from "vitest";
import { assessFunctionCase, extractFunctionRules } from "./function-test-requirements";
import { currentCaseReview } from "./function-test-policy";
import { checkGeneratedCases, homeworkCaseFingerprint } from "./function-reference-check";

const target = { filePath: "maze.c", name: "moves" };
const source = { source: "PDF p. 6", text: "Initialize the stack before calling moves. Return the adjacent open cells in any order." };
const citation = { source: source.source, quote: "Return the adjacent open cells in any order." };
const rule = { rule: "Order is unspecified", ...citation };
const contract = { sources: [source], rules: [rule], revision: "a".repeat(64) };
const test = { title: "Moves", code: "moves();", stdin: "", expectedOutput: "north west" };
const signal = new AbortController().signal;
describe("assignment-grounded homework checks", () => {
  it("rejects invented quotations and private-solution citations", async () => {
    const rules = await extractFunctionRules([source], target, async () => JSON.stringify({ rules: [rule, { ...rule, source: "Private solution" }, { ...rule, quote: "North must be first." }] }), signal);
    expect(rules).toEqual([rule]);
  });
  it("requires a verified citation for each expectation even when the model says the test is fair", async () => {
    const result = await assessFunctionCase(contract, target, test, async () => JSON.stringify({ legalCall: true, fairAssertions: true, reason: "valid", findings: [
      { expectation: "Open cells only", supported: true, evidence: citation },
      { expectation: "Specific ordering", supported: true, evidence: { ...citation, quote: "North first." } }
    ] }), signal);
    expect(result.status).toBe("needs_review");
    expect(result.reason).toContain("Specific ordering");
    expect(result.findings?.[1].evidence).toBeNull();
  });
  it("accepts an indexed setup rule from another page and rejects unknown rule IDs", async () => {
    const setup = { source: "PDF p. 3", quote: "Initialize the stack before calling moves." };
    const withSetup = {
      ...contract,
      sources: [...contract.sources, { source: setup.source, text: setup.quote }],
      rules: [...contract.rules, { rule: "Initialize the stack before use", ...setup }]
    };
    const review = (ruleId: number) => async () => JSON.stringify({
      legalCall: true, fairAssertions: true, reason: "The stack is initialized.",
      findings: [{ expectation: "A stack must be initialized before use.", supported: true, ruleId, evidence: null }]
    });
    await expect(assessFunctionCase(withSetup, target, test, review(2), signal)).resolves.toMatchObject({
      status: "supported", evidence: [setup]
    });
    await expect(assessFunctionCase(withSetup, target, test, review(3), signal)).resolves.toMatchObject({
      status: "needs_review", evidence: []
    });
  });
  it("checks conformance on passing reference cases, repairs once, and rechecks both conditions", async () => {
    const check = vi.fn(async (t: typeof test) => ({ revision: contract.revision, passed: true, diagnostic: null, fingerprint: homeworkCaseFingerprint(target, t) }));
    const base = { revision: contract.revision, fingerprint: "a".repeat(64), reason: "Inspect ordering", evidence: [citation] };
    const review = vi.fn().mockResolvedValueOnce({ ...base, status: "needs_review" }).mockResolvedValueOnce({ ...base, status: "supported" });
    const repair = vi.fn(async () => ({ ...test, expectedOutput: "set matches" }));
    const result = await checkGeneratedCases([test], check, repair, signal, review);
    expect(check).toHaveBeenCalledTimes(2); expect(review).toHaveBeenCalledTimes(2);
    expect(repair).toHaveBeenCalledWith(test, null, expect.objectContaining({ reason: "Inspect ordering" }));
    expect(result.cases[0].conformance?.status).toBe("supported");
  });
  it("trusts manual and unmarked cases while retaining existing reviewed decisions", () => {
    const reviewed = { ...test, conformance: { status: "needs_review" as const, reason: "Unsupported order", evidence: [], revision: contract.revision, fingerprint: homeworkCaseFingerprint(target, test) } };
    expect(currentCaseReview(target, { ...reviewed, origin: "manual" }, contract.revision)).toBeUndefined();
    expect(currentCaseReview(target, test, contract.revision)).toBeUndefined();
    expect(currentCaseReview(target, reviewed, contract.revision)?.status).toBe("needs_review");
    expect(currentCaseReview(target, { ...test, origin: "ai" }, contract.revision)?.status).toBe("needs_review");
  });
  it("opens a review again if the assignment or an approved test changes", () => {
    const approved = { ...test, conformance: { status: "teacher_approved" as const, reason: "", evidence: [], revision: contract.revision, fingerprint: homeworkCaseFingerprint(target, test) } };
    expect(currentCaseReview(target, approved, contract.revision)?.status).toBe("teacher_approved");
    expect(currentCaseReview(target, approved, "b".repeat(64))?.status).toBe("needs_review");
    expect(currentCaseReview(target, { ...approved, stdin: "different" }, contract.revision)?.status).toBe("needs_review");
  });
});
