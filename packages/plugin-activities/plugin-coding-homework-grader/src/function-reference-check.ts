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
  let execute: Awaited<ReturnType<typeof homeworkJudge0Executor>> | undefined;
  return async (test: HomeworkFunctionCase): Promise<HomeworkReferenceCheck> => {
    signal.throwIfAborted();
    const fingerprint = homeworkCaseFingerprint(target, test);
    try { validateHomeworkMatcher(test); }
    catch (error) {
      return { revision, fingerprint, passed: false, diagnostic: { status: "Invalid output matcher", output: "", error: String(error).slice(0, 4000) } };
    }
    execute ??= await homeworkJudge0Executor(language);
    signal.throwIfAborted();
    const result = await execute(language, project, target, test);
    signal.throwIfAborted();
    return { revision, fingerprint, ...result };
  };
}

/** A repair may replace only its own failed case, and only after it has been checked. */
export async function checkGeneratedCases(cases: HomeworkFunctionCase[],
  check: (test: HomeworkFunctionCase) => Promise<HomeworkReferenceCheck>,
  repair: (test: HomeworkFunctionCase, diagnostic: HomeworkReferenceDiagnostic | null, review?: HomeworkConformance) => Promise<HomeworkFunctionCase>,
  signal: AbortSignal,
  review?: (test: HomeworkFunctionCase) => Promise<HomeworkConformance>) {
  const checked: HomeworkFunctionCase[] = [];
  let verificationInterrupted = false;
  for (const original of cases) {
    signal.throwIfAborted();
    let test = original;
    let conformance = await review?.(test);
    let referenceCheck: HomeworkReferenceCheck | undefined;
    if (!verificationInterrupted) {
      try { referenceCheck = await check(test); }
      catch { signal.throwIfAborted(); verificationInterrupted = true; }
    }
    if (referenceCheck && (!referenceCheck.passed || conformance?.status === "needs_review")) {
      signal.throwIfAborted();
      let candidate: HomeworkFunctionCase | undefined;
      try { candidate = await repair(test, referenceCheck.diagnostic, conformance); }
      catch { signal.throwIfAborted(); }
      if (candidate) {
        try {
          const nextCheck = await check(candidate);
          const nextReview = await review?.(candidate);
          test = candidate;
          referenceCheck = nextCheck;
          conformance = nextReview;
        } catch { signal.throwIfAborted(); verificationInterrupted = true; }
      }
    }
    checked.push({ ...test, origin: "ai", referenceCheck, ...(conformance ? { conformance } : {}) });
  }
  signal.throwIfAborted();
  return { cases: checked, verificationInterrupted };
}
