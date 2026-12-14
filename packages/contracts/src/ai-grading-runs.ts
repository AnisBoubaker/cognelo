import { z } from "zod";

export const GradingTeamScopeSchema = z.object({
  groupId: z.string().min(1).max(120),
  teamId: z.string().min(1).max(120)
}).strict();
export type GradingTeamScope = z.infer<typeof GradingTeamScopeSchema>;

export const AiGradingRunCreateSchema = z.object({
  testRun: z.enum(["single", "batch"]).optional(),
  teamScope: GradingTeamScopeSchema.optional(),
  attemptIds: z.array(z.string().min(1)).min(1).max(500),
  instructions: z.string().trim().min(1).max(8000).optional(),
  actionId: z.string().regex(/^[a-z0-9-]+$/).max(80).optional(),
  componentIds: z.array(z.string().regex(/^[a-z0-9-]+$/).max(80)).min(1).max(16).optional(),
  templateAttemptIds: z.array(z.string().min(1)).max(3).optional()
}).strict().refine(value => !value.actionId || !value.componentIds, "Choose either a legacy action or grading components.")
  .refine(value => !value.componentIds || new Set(value.componentIds).size === value.componentIds.length, "Choose each component once.");
const localizedText = z.record(z.string(), z.string().min(1).max(2000)).refine(value => typeof value.en === "string");
export const AiGradingActionSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/).max(80), labels: localizedText, messages: localizedText,
  participantMessages: localizedText.optional(),
  attemptIds: z.array(z.string().min(1)).min(1).max(500)
}).strict();
export type AiGradingAction = z.infer<typeof AiGradingActionSchema>;
export const AutomaticGradingOptionSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/).max(80), labels: localizedText.optional(),
  kind: z.enum(["regrade", "ai", "component"]), standaloneRegrade: z.literal(true).optional(), batchGuidance: z.literal(true).optional(),
  sharedSubmission: z.literal(true).optional(),
  attemptIds: z.array(z.string().min(1)).min(1)
}).strict();
export type AutomaticGradingOption = z.infer<typeof AutomaticGradingOptionSchema>;
export const AiGradingRunActionSchema = z.object({ action: z.enum(["heartbeat", "cancel", "interrupt", "keep", "discard", "finish"]) }).strict();
export type AiGradingRunSummary = {
  testRun?: "single" | "batch";
  testProgress?: Array<TestGradingProgress & { at: string; unit: string }>;
  id: string;
  activityId: string;
  status: "running" | "review" | "completed" | "discarded";
  stopReason: string | null;
  completed: number;
  total: number;
  students: Array<{ attemptId: string; name: string; status: "pending" | "processing" | "completed" | "failed"; error: string | null }>;
};

export type TestGradingProgress = {
  functionName: string; test: string; index: number; total: number;
  stage: "starting" | "passed" | "failed" | "skipped";
};
