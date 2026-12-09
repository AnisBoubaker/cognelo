import { createHash } from "node:crypto";
import { validateHomeworkMatcher } from "./output-matcher";
import { homeworkJudge0Executor, type HomeworkTestFile } from "./function-test-runner";
import type { HomeworkConformance, HomeworkFunctionCase, HomeworkFunctionSuite, HomeworkReferenceCheck, HomeworkReferenceDiagnostic } from "./function-tests";

type Target = Pick<HomeworkFunctionSuite, "filePath" | "name">;

export function homeworkCaseFingerprint(target: Target, test: HomeworkFunctionCase) {
  return createHash("sha256").update(JSON.stringify([target.filePath, target.name, test.code.trim(), test.stdin,
    test.expectedOutput, test.outputMatchMode ?? "exact", test.outputMatchMode === "contains_lines" && !!test.containsLinesOrderMatters])).digest("hex");
}

export function referenceCaseChecker(language: "c" | "python", project: HomeworkTestFile[], revision: string, target: Target, signal: AbortSignal) {
  let executor: ReturnType<typeof homeworkJudge0Executor> | undefined;
  return async (test: HomeworkFunctionCase): Promise<HomeworkReferenceCheck> => {
    signal.throwIfAborted();
    const fingerprint = homeworkCaseFingerprint(target, test);
    try { validateHomeworkMatcher(test); }
    catch (error) {
      return { revision, fingerprint, passed: false, diagnostic: { status: "Invalid output matcher", output: "", error: String(error).slice(0, 4000) } };
    }
    const execute = await (executor ??= homeworkJudge0Executor(language, signal));
    signal.throwIfAborted();
    const result = await execute(language, project, target, test);
    signal.throwIfAborted();
    return { revision, fingerprint, passed: result.passed, diagnostic: result.passed ? null : {
      status: result.status, output: result.output, error: result.compileOutput || result.stderr
    } };
  };
}

/** Only an executed repair can replace its original. Preserve the batch when verification runs out of time. */
export async function checkGeneratedCases(cases: HomeworkFunctionCase[],
  check: (test: HomeworkFunctionCase) => Promise<HomeworkReferenceCheck>,
  repair: (test: HomeworkFunctionCase, diagnostic: HomeworkReferenceDiagnostic | null, review?: HomeworkConformance) => Promise<HomeworkFunctionCase>,
  signal: AbortSignal,
  review?: (test: HomeworkFunctionCase) => Promise<HomeworkConformance>,
  options: { deadline?: AbortSignal; concurrency?: number; onProgress?: (completed: number) => void } = {}) {
  const checked: HomeworkFunctionCase[] = [];
  let verificationInterrupted = false, completed = 0;
  async function verify(original: HomeworkFunctionCase): Promise<HomeworkFunctionCase> {
    signal.throwIfAborted();
    const originalDraft = { ...original, origin: "ai" as const };
    if (options.deadline?.aborted) return originalDraft;
    let draft: HomeworkFunctionCase = originalDraft;
    try {
      const conformance = await review?.(original);
      draft = { ...originalDraft, conformance };
      if (verificationInterrupted) return draft;
      const referenceCheck = await check(original);
      draft = { ...draft, referenceCheck };
      if (referenceCheck.passed && conformance?.status !== "needs_review") return draft;
      let candidate: HomeworkFunctionCase;
      try {
        candidate = await repair(original, referenceCheck.diagnostic, conformance);
      } catch {
        signal.throwIfAborted();
        if (options.deadline?.aborted) verificationInterrupted = true;
        return draft;
      }
      const recheck = await check(candidate);
      const rereview = await review?.(candidate);
      // Do not replace a checked case with a repair that breaks a previously passing check.
      if ((referenceCheck.passed && !recheck.passed) || (conformance?.status === "supported" && rereview?.status === "needs_review")) return draft;
      return { ...candidate, origin: "ai", referenceCheck: recheck, conformance: rereview };
    } catch {
      signal.throwIfAborted();
      verificationInterrupted = true;
      return draft;
    }
  }

  const lanes = options.concurrency ?? 1;
  for (let offset = 0; offset < cases.length; offset += lanes) {
    const wave = cases.slice(offset, offset + lanes);
    checked.push(...await Promise.all(wave.map(async original => {
      const draft = await verify(original);
      if (!signal.aborted && !options.deadline?.aborted) options.onProgress?.(++completed);
      return draft;
    })));
  }
  signal.throwIfAborted();
  return { cases: checked, verificationInterrupted: verificationInterrupted || Boolean(options.deadline?.aborted) };
}
