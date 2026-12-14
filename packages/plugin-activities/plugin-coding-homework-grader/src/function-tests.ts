import { z } from "zod";

export const maxHomeworkCasesPerFunction = 12;
export const maxHomeworkCases = 48;
export const maxHomeworkSuites = 32;
export const maxHomeworkTestDirectivesLength = 4000;
export const maxHomeworkTestContextLength = 8000;
export type HomeworkTestContext = { code: string; revision: string | null };
export const homeworkGenerationOptions = z.object({
  minTests: z.number().int().min(1).max(maxHomeworkCasesPerFunction).default(1),
  maxTests: z.number().int().min(1).max(maxHomeworkCasesPerFunction).default(6),
  directives: z.string().trim().max(maxHomeworkTestDirectivesLength).default("")
}).strict().refine(options => options.minTests <= options.maxTests, {
  path: ["maxTests"], message: "The maximum must be at least the minimum."
});
export type HomeworkGenerationOptions = z.infer<typeof homeworkGenerationOptions>;

export const functionCaseSchema = z.object({
  title: z.string().trim().min(1).max(160),
  code: z.string().trim().min(1).max(8000),
  stdin: z.string().max(8000).default(""),
  outputMatchMode: z.enum(["exact", "contains_lines", "regex"]).optional(),
  containsLinesOrderMatters: z.boolean().optional(),
  expectedOutput: z.string().max(8000)
}).strict().superRefine((test, context) => {
  if (test.outputMatchMode === "contains_lines" && !test.expectedOutput.trim()) context.addIssue({ code: "custom", path: ["expectedOutput"], message: "Enter at least one expected line." });
  if (test.outputMatchMode === "regex" && (!test.expectedOutput || test.expectedOutput.length > 4000)) context.addIssue({ code: "custom", path: ["expectedOutput"], message: "Enter a pattern of 1 to 4000 characters." });
});
const referenceDiagnosticSchema = z.object({ status: z.string().max(200), output: z.string().max(4000), error: z.string().max(4000) }).strict();
export type HomeworkReferenceDiagnostic = z.infer<typeof referenceDiagnosticSchema>;
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const referenceCheckSchema = z.object({
  revision: digest, fingerprint: digest, passed: z.boolean(), diagnostic: referenceDiagnosticSchema.nullable()
}).strict();
export type HomeworkReferenceCheck = z.infer<typeof referenceCheckSchema>;
export const homeworkRequirementEvidence = z.object({
  source: z.string().min(1).max(600), quote: z.string().trim().min(1).max(600)
}).strict();
export const homeworkConformance = z.object({
  status: z.enum(["supported", "needs_review", "teacher_approved"]),
  reason: z.string().max(1500), evidence: z.array(homeworkRequirementEvidence).max(6),
  findings: z.array(z.object({ expectation: z.string().min(1).max(500), supported: z.boolean(),
    evidence: homeworkRequirementEvidence.nullable() }).strict()).max(12).optional(),
  revision: digest, fingerprint: digest
}).strict();
export type HomeworkConformance = z.infer<typeof homeworkConformance>;
export const authoredFunctionCaseSchema = functionCaseSchema.safeExtend({ origin: z.enum(["manual", "ai"]).optional(), referenceCheck: referenceCheckSchema.optional(), conformance: homeworkConformance.optional() });
export const functionSuiteSchema = z.object({
  filePath: z.string().min(1).max(500),
  name: z.string().regex(/^[\p{L}_][\p{L}\p{N}_]*$/u).max(160),
  weight: z.number().int().min(0).max(100).default(1),
  cases: z.array(authoredFunctionCaseSchema).min(1).max(maxHomeworkCasesPerFunction)
}).strict();
export type HomeworkFunctionSuite = z.infer<typeof functionSuiteSchema>;
export type HomeworkFunctionCase = z.infer<typeof authoredFunctionCaseSchema>;
/** Older records have no origin. Preserve recorded reviews, and trust unmarked cases. */
export function usesGenerationReview(test: HomeworkFunctionCase) {
  return test.origin === "ai" || (test.origin === undefined && test.conformance !== undefined);
}
export type HomeworkFunctionResult = { filePath: string; name: string; weight: number; passed: number; total: number };
export type HomeworkTestExecution = { passed: boolean; output: string; status: string; compileOutput: string; stderr: string };
export type HomeworkTestResult = {
  filePath: string; name: string; title: string; passed: boolean; weight?: number; referencePassed?: boolean;
  expectedOutput?: string;
  outputMatchMode?: HomeworkFunctionCase["outputMatchMode"];
  execution?: HomeworkTestExecution | null;
  referenceFailure?: HomeworkTestExecution;
  skippedReason?: "missing" | "ambiguous" | "signature";
};

export type HomeworkPlannedTest = Pick<HomeworkTestResult, "filePath" | "name" | "title" | "weight" | "expectedOutput" | "outputMatchMode">;
export type HomeworkTestRun = { finishedAt: string; cases: HomeworkTestResult[]; plannedCases?: HomeworkPlannedTest[];
  testContextRevision?: string | null; assignmentVersion?: string; interrupted?: true; error?: string };

export type HomeworkManualTestReview = {
  version: string;
  outcomes: HomeworkTestOverrides;
  hasSavedDecisions: boolean;
  canShareExistingOutcomes?: boolean;
  cases: Array<{ test: HomeworkTestResult; assessed: boolean }>;
};
export type HomeworkScoredTests = { testScore: number | null; testResults: HomeworkFunctionResult[]; privateTestCases: HomeworkTestResult[] };

export function homeworkTestPlan(suites: HomeworkFunctionSuite[]): HomeworkPlannedTest[] {
  return suites.flatMap(({ filePath, name, weight, cases }) => cases.map(({ title, expectedOutput, outputMatchMode }) =>
    ({ filePath, name, weight, title, expectedOutput, outputMatchMode })));
}

export type HomeworkTestOverrides = Record<string, "passed" | "failed">;

export function homeworkTestPassed(test: HomeworkTestResult, override?: HomeworkTestOverrides[string]) {
  return override === undefined ? test.passed : override === "passed";
}

export function homeworkTestCounts(results: HomeworkFunctionResult[], cases: HomeworkTestResult[], overrides: HomeworkTestOverrides) {
  return results.map(fn => {
    const matches = cases.flatMap((test, index) => test.filePath === fn.filePath && test.name === fn.name ? [{ test, index }] : []);
    return matches.length === fn.total ? { ...fn, passed: matches.filter(({ test, index }) => homeworkTestPassed(test, overrides[index])).length } : fn;
  });
}

export function homeworkFunctionTestScore(results: HomeworkFunctionResult[]) {
  const scored = results.filter(fn => fn.total > 0 && fn.weight > 0);
  const weight = scored.reduce((sum, fn) => sum + fn.weight, 0);
  if (!weight) return null;
  return Math.round(scored.reduce((sum, fn) => sum + fn.weight * fn.passed / fn.total, 0) * 1_000_000 / weight) / 10_000;
}

export type HomeworkTestGenerationProgress =
  | { stage: "requirements" | "drafting" }
  | { stage: "checking"; completed: number; total: number };

export const homeworkTestGenerationTimeoutMs = 195_000;
