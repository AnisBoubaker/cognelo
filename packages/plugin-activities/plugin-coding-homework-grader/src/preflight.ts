import { homeworkSourceLanguage } from "./source-language";
import { acquireHomeworkUploadSlot, limitHomeworkUploads, lockHomeworkUploadBudget } from "./upload-budget";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, writeFile, unlink } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { AppError, contentIndexRevision, openStoredMaterial } from "@cognelo/core";
import type { CurrentUser } from "@cognelo/contracts";
import { Prisma, prisma } from "./db-client";
import { normalizeCodingHomeworkSubmissionRequirements, validateCodingHomeworkArchive, codingHomeworkSubmissionReadiness } from "./validation";
import { readCodingHomeworkZip } from "./zip";

const PREVIEW_GROUP_ID = "__course__";
const SAFE_NAME_PATTERN = /[^a-zA-Z0-9._-]/g;

const preflightInputSchema = z.object({
  base64: z.string().min(1),
  fileName: z.string().trim().min(1).max(240),
  mimeType: z.string().trim().max(120).optional()
});

type PreflightScope = {
  activityId: string;
  courseId: string;
  groupId?: string | null;
  user: CurrentUser;
};

export async function runCodingHomeworkPreflight(scope: PreflightScope, input: unknown) {
  const releaseUploadSlot = acquireHomeworkUploadSlot();
  try {
  await limitHomeworkUploads(scope.activityId, scope.user.id);
  const parsed = preflightInputSchema.parse(input);
  if (parsed.mimeType && parsed.mimeType !== "application/zip" && parsed.mimeType !== "application/x-zip-compressed") {
    throw new AppError(400, "CODING_HOMEWORK_ZIP_REQUIRED", "Preflight uploads must be ZIP archives.");
  }
  if (!parsed.fileName.toLowerCase().endsWith(".zip")) {
    throw new AppError(400, "CODING_HOMEWORK_ZIP_REQUIRED", "Preflight uploads must be ZIP archives.");
  }

  const requirements = await getCourseActivityRequirements(scope.activityId);
  const bytes = decodeUploadBytes(parsed.base64, requirements.maxArchiveBytes);
  const zip = readCodingHomeworkZip(bytes, requirements);
  const summary = await validateCodingHomeworkArchive({
    archiveSizeBytes: bytes.length,
    entries: zip.entries,
    requirements,
    zipDiagnostics: zip.diagnostics
  });

  const writtenFiles: string[] = [];
  try {
    return await prisma.$transaction(async (tx) => {
      await lockHomeworkUploadBudget(tx, scope.activityId, scope.user.id, bytes.length);
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  const submission = await tx.pluginCodingHomeworkSubmission.create({
    data: {
      activityId: scope.activityId,
      groupId: scope.groupId ?? PREVIEW_GROUP_ID,
      userId: scope.user.id,
      kind: "preflight",
      status: summary.isValid ? "structure_valid" : "invalid_structure",
      structureValidationSummary: summary as Prisma.InputJsonValue,
      metadata: {
        requirementsFingerprint: contentIndexRevision(requirements),
        expiresAt,
        originalName: parsed.fileName,
        temporary: true
      } as Prisma.InputJsonValue
    }
  });
  const attachment = await createPreflightAttachment(submission.id, {
    bytes,
    mimeType: parsed.mimeType || "application/zip",
    originalName: parsed.fileName
  }, tx, writtenFiles);
  await tx.pluginCodingHomeworkSubmission.update({
    where: { id: submission.id },
    data: {
      zipAttachmentId: attachment.id,
      metadata: {
        requirementsFingerprint: contentIndexRevision(requirements),
        expiresAt,
        originalName: parsed.fileName,
        temporary: true,
        zipAttachmentId: attachment.id
      } as Prisma.InputJsonValue
    }
  });

  return {
    preflight: {
      originalName: parsed.fileName,
      id: submission.id,
      activityId: submission.activityId,
      groupId: submission.groupId,
      userId: submission.userId,
      kind: submission.kind,
      status: summary.isValid ? "structure_valid" : "invalid_structure",
      expiresAt,
      zipAttachmentId: attachment.id,
      createdAt: submission.createdAt.toISOString(),
      updatedAt: submission.updatedAt.toISOString()
    },
    summary
  };
    }, { timeout: 60_000 });
  } catch (error) {
    await Promise.all(writtenFiles.map((file) => unlink(file).catch(() => undefined)));
    throw error;
  }
  } finally { releaseUploadSlot(); }
}
async function getCourseActivityRequirements(activityId: string) {
  const row = await prisma.pluginCodingHomeworkSubmissionRequirementSet.findUnique({ where: { activityId } });
  return normalizeCodingHomeworkSubmissionRequirements(row?.requirements);
}

function decodeUploadBytes(base64: string, maxBytes: number) {
  if (base64.length > Math.ceil(maxBytes / 3) * 4 + 4) throw new AppError(413, "UPLOAD_TOO_LARGE", "Uploaded file is too large.");
  const bytes = Buffer.from(base64, "base64");
  if (!bytes.length) {
    throw new AppError(400, "UPLOAD_EMPTY", "Uploaded file is empty.");
  }
  if (bytes.length > maxBytes) {
    throw new AppError(413, "UPLOAD_TOO_LARGE", "Uploaded file is too large.");
  }
  return bytes;
}

async function createPreflightAttachment(
  submissionId: string,
  input: {
    bytes: Buffer;
    mimeType: string;
    originalName: string;
  },
  db: Pick<typeof prisma, "pluginCodingHomeworkAttachment">,
  writtenFiles: string[]
) {
  const originalName = input.originalName || "preflight.zip";
  const storedName = `${randomUUID()}-${originalName.replace(SAFE_NAME_PATTERN, "_")}`;
  await mkdir(fileStorageDir(), { recursive: true });
  const destination = path.join(fileStorageDir(), storedName);
  writtenFiles.push(destination);
  await writeFile(destination, input.bytes);
  const sha256 = createHash("sha256").update(input.bytes).digest("hex");

  return db.pluginCodingHomeworkAttachment.create({
    data: {
      ownerKind: "submission",
      ownerId: submissionId,
      kind: "submission_zip",
      originalName,
      storedName,
      mimeType: input.mimeType,
      sizeBytes: BigInt(input.bytes.length),
      sha256,
      metadata: { temporary: true } as Prisma.InputJsonValue
    }
  });
}

function fileStorageDir() {
  return path.join(process.cwd(), "../../storage/coding-homework-grader/preflight");
}

/** Teacher simulations can read only that teacher's unexpired course preflight artifact. */
export async function readHomeworkSimulationPreflight(scope: PreflightScope, preflightId: string, acknowledgeIncomplete: boolean) {
  const submission = await prisma.pluginCodingHomeworkSubmission.findFirst({ where: { id: preflightId, activityId: scope.activityId, userId: scope.user.id, groupId: PREVIEW_GROUP_ID, kind: "preflight" } });
  const metadata = submission?.metadata as Record<string, unknown> | undefined;
  if (!submission || !metadata || typeof metadata.expiresAt !== "string" || !Number.isFinite(Date.parse(metadata.expiresAt)) || Date.parse(metadata.expiresAt) <= Date.now()) throw new AppError(409, "HOMEWORK_PREFLIGHT_REQUIRED", "Upload and check a ZIP before simulating its submission.");
  const requirements = await getCourseActivityRequirements(scope.activityId);
  if (metadata.requirementsFingerprint !== contentIndexRevision(requirements)) throw new AppError(409, "HOMEWORK_PREFLIGHT_CHANGED", "The submission requirements changed. Check the ZIP again before simulating submission.");
  const attachment = await prisma.pluginCodingHomeworkAttachment.findFirst({ where: { id: submission.zipAttachmentId ?? "", ownerKind: "submission", ownerId: submission.id, kind: "submission_zip" } });
  if (!attachment || !/^[a-zA-Z0-9._-]+$/.test(attachment.storedName)) throw new AppError(409, "HOMEWORK_PREFLIGHT_REQUIRED", "The checked ZIP is no longer available. Upload it again.");
  const handle = await openStoredMaterial(path.dirname(fileStorageDir()), ["preflight"], attachment.storedName);
  let bytes: Buffer;
  try { if ((await handle.stat()).size > requirements.maxArchiveBytes) throw new AppError(413, "HOMEWORK_FILE_LIMIT", "The ZIP exceeds the configured upload limit."); bytes = await handle.readFile(); }
  finally { await handle.close(); }
  if (BigInt(bytes.length) !== attachment.sizeBytes || createHash("sha256").update(bytes).digest("hex") !== attachment.sha256) throw new AppError(409, "HOMEWORK_FILE_CHANGED", "The checked ZIP could not be verified. Upload it again.");
  const archive = readCodingHomeworkZip(bytes, requirements);
  const summary = await validateCodingHomeworkArchive({ archiveSizeBytes: bytes.length, entries: archive.entries, requirements, zipDiagnostics: archive.diagnostics });
  const readiness = codingHomeworkSubmissionReadiness(summary);
  if (!readiness.canSubmit) throw new AppError(400, "HOMEWORK_FILES_INVALID", "Resolve the file requirements or safety issues before simulating submission.", { issues: readiness.blocking });
  if (readiness.requiresAcknowledgement && !acknowledgeIncomplete) throw new AppError(409, "HOMEWORK_INCOMPLETE_ACKNOWLEDGEMENT_REQUIRED", "Confirm that you want to simulate submission of incomplete work.", { issues: readiness.incomplete });
  return { sources: archive.entries.filter(entry => !entry.isDirectory && entry.content && summary.validFiles.includes(entry.path) && homeworkSourceLanguage(entry.path) === requirements.languageKey)
    .map(entry => ({ path: entry.path, content: entry.content!.toString("utf8"), languageKey: requirements.languageKey })),
    fingerprint: contentIndexRevision({ id: submission.id, sha256: attachment.sha256, requirements }), incomplete: readiness.requiresAcknowledgement };
}
