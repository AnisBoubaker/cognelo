import { z } from "zod";
import { isSystemErrorCode } from "./system-errors";

export const systemLogTypes = ["server", "database", "storage", "runner", "ai", "email", "session", "worker"] as const;
export const SystemLogTypeSchema = z.enum(systemLogTypes);
export type SystemLogType = z.infer<typeof SystemLogTypeSchema>;
export const SystemLogEventSchema = z.object({
  id: z.union([z.uuid(), z.string().regex(/^[a-f0-9]{64}$/)]),
  occurredAt: z.iso.datetime(),
  type: SystemLogTypeSchema,
  code: z.string().regex(/^[A-Z][A-Z0-9_]{0,95}$/),
  systemCode: z.string().refine(isSystemErrorCode).nullable(),
  httpStatus: z.number().int().min(500).max(599).nullable()
});
export type SystemLogEvent = z.infer<typeof SystemLogEventSchema>;

export const SystemLogQuerySchema = z.object({
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  type: SystemLogTypeSchema.optional(),
  before: z.iso.datetime().optional(),
  beforeId: SystemLogEventSchema.shape.id.optional()
}).strict().refine(q => Boolean(q.before) === Boolean(q.beforeId), "Both cursor fields are required.");
export type SystemLogQuery = z.infer<typeof SystemLogQuerySchema>;
export type SystemLogPage = {
  from: string;
  to: string;
  events: SystemLogEvent[];
  next: { before: string; beforeId: string } | null;
};
