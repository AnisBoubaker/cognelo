import { z } from "zod";

export const functionCaseSchema = z.object({
  title: z.string().trim().min(1).max(160),
  code: z.string().trim().min(1).max(8000),
  stdin: z.string().max(8000).default(""),
  expectedOutput: z.string().max(8000)
}).strict();
export const functionSuiteSchema = z.object({
  filePath: z.string().min(1).max(500),
  name: z.string().regex(/^[\p{L}_][\p{L}\p{N}_]*$/u).max(160),
  weight: z.number().int().min(1).max(100),
  cases: z.array(functionCaseSchema).min(1).max(12)
}).strict();
export type HomeworkFunctionSuite = z.infer<typeof functionSuiteSchema>;
export type HomeworkFunctionCase = z.infer<typeof functionCaseSchema>;
export type HomeworkFunctionResult = { filePath: string; name: string; weight: number; passed: number; total: number };
