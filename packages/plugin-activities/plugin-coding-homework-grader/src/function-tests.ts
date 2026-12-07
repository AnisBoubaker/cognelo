import { z } from "zod";

export const maxHomeworkCasesPerFunction = 12;
export const maxHomeworkCases = 48;
export const maxHomeworkSuites = 32;
export const maxHomeworkTestDirectivesLength = 4000;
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
export const functionSuiteSchema = z.object({
  filePath: z.string().min(1).max(500),
  name: z.string().regex(/^[\p{L}_][\p{L}\p{N}_]*$/u).max(160),
  weight: z.number().int().min(1).max(100),
  cases: z.array(functionCaseSchema).min(1).max(maxHomeworkCasesPerFunction)
}).strict();
export type HomeworkFunctionSuite = z.infer<typeof functionSuiteSchema>;
export type HomeworkFunctionCase = z.infer<typeof functionCaseSchema>;
export type HomeworkFunctionResult = { filePath: string; name: string; weight: number; passed: number; total: number };

export type HomeworkReferenceDiagnostic = { status: string; output: string; error: string };
