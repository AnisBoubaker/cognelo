import { z } from "zod";

export const providedFields = {
  providedFiles: z.array(z.string().min(1).max(500)).max(1000).optional(),
  providedFunctions: z.array(z.object({ filePath: z.string().min(1).max(500), name: z.string().min(1).max(160) })).max(2000).optional()
};
export const providedTargetsSchema = z.object(providedFields);
export type ProvidedTargets = z.infer<typeof providedTargetsSchema>;

export function isProvided(rules: ProvidedTargets, filePath: string, name?: string) {
  return Boolean(rules.providedFiles?.includes(filePath) ||
    rules.providedFunctions?.some(fn => fn.filePath === filePath && fn.name === name));
}
