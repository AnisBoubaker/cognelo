import { createHash } from "node:crypto";
import { homeworkCaseFingerprint } from "./function-reference-check";
import type { HomeworkFunctionCase, HomeworkFunctionSuite, HomeworkConformance } from "./function-tests";
type Target = Pick<HomeworkFunctionSuite, "filePath" | "name">;
export function specificationRevision(prompt: string, pdf: string | null, attachments: Array<{ name: string; hash: string }>) {
  return createHash("sha256").update(JSON.stringify([prompt, pdf, attachments.map(a => [a.name, a.hash]).sort()])).digest("hex");
}
export function authoringSpecRevision(data: { assignmentPdf: { sha256: string } | null; providedFiles: Array<{ sha256: string; metadata: Record<string, unknown>; originalName: string } | null> }, text: string) {
  return specificationRevision(text, data.assignmentPdf?.sha256 ?? null, data.providedFiles.flatMap(f => f ? [{ name: String(f.metadata.providedPath ?? f.originalName), hash: f.sha256 }] : []));
}
export function currentCaseReview(target: Target, test: HomeworkFunctionCase, revision: string): HomeworkConformance | undefined {
  const saved = test.conformance;
  if (!saved || (saved.revision === revision && saved.fingerprint === homeworkCaseFingerprint(target, test))) return saved;
  return { ...saved, status: "needs_review", reason: "The test or student-facing specification changed. Review this case again.", evidence: [], findings: [] };
}
