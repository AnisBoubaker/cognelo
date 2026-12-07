import { studentQuestionContextInclude } from "./question-context";
import { prisma as corePrisma, type Prisma as CorePrisma } from "@cognelo/db";
import { acquireHomeworkUploadSlot, limitHomeworkUploads, lockHomeworkUploadBudget } from "./upload-budget";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, writeFile, rm } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { AppError, startActivityAttempt } from "@cognelo/core";
import type { CurrentUser } from "@cognelo/contracts";
import { Prisma, prisma } from "./db-client";
import { toStudentChallengeQuestionRecord } from "./generation";
import { appendProcessingEvent, buildProcessingEvent, buildProcessingOperationId } from "./processing";
import { isCodingHomeworkSubmissionDeleted } from "./submission-deletion";
import { normalizeCodingHomeworkSubmissionRequirements, validateCodingHomeworkArchive } from "./validation";
import { readCodingHomeworkZip, type CodingHomeworkZipEntry } from "./zip";

const SAFE_NAME_PATTERN = /[^a-zA-Z0-9._-]/g;

const submissionInputSchema = z.object({
  base64: z.string().min(1),
  documentationSnapshotId: z.string().trim().min(1).nullable().optional(),
  fileName: z.string().trim().min(1).max(240),
  idempotencyKey: z.string().trim().min(8).max(120).regex(/^[a-zA-Z0-9._:-]+$/).optional(),
  mimeType: z.string().trim().max(120).optional()
});

type SubmissionScope = {
  activityId: string;
  courseId: string;
  groupId: string;
  user: CurrentUser;
};

type SubmissionRow = {
  id: string;
  activityId: string;
  groupId: string;
  userId: string;
  coreAttemptId: string | null;
  documentationSnapshotId: string | null;
  zipAttachmentId: string | null;
  kind: string;
  status: string;
  structureValidationSummary: unknown;
  processingError: string | null;
  metadata: unknown;
  createdAt: Date;
  updatedAt: Date;
};

type SubmissionFileRow = {
  id: string;
  submissionId: string;
  path: string;
  languageKey: string | null;
  sizeBytes: bigint;
  sha256: string;
  storedName: string;
  metadata: unknown;
  createdAt: Date;
};

type SubmissionQuestionRow = {
  id: string;
  answerSubmittedAt: Date | null;
  orderIndex: number;
  questionText: string;
  studentAnswer: string | null;
  submissionId: string;
};

type SubmissionWithReplayData = SubmissionRow & {
  files: SubmissionFileRow[];
  questions: SubmissionQuestionRow[];
};

export async function getCodingHomeworkStudentAssignment(scope: SubmissionScope) {
  const [assignment, requirementSet, latestSubmission, providedFiles] = await Promise.all([
    prisma.pluginCodingHomeworkAssignment.findUnique({ where: { activityId: scope.activityId } }),
    prisma.pluginCodingHomeworkSubmissionRequirementSet.findUnique({ where: { activityId: scope.activityId } }),
    getLatestCodingHomeworkSubmission(scope),
    prisma.pluginCodingHomeworkAttachment.findMany({
      where: {
        ownerKind: "course_activity",
        ownerId: scope.activityId,
        kind: "provided_file"
      },
      orderBy: [{ originalName: "asc" }, { createdAt: "asc" }]
    })
  ]);
  const assignmentPdf = assignment?.promptPdfAttachmentId
    ? await prisma.pluginCodingHomeworkAttachment.findFirst({
        where: {
          id: assignment.promptPdfAttachmentId,
          ownerKind: "course_activity",
          ownerId: scope.activityId,
          kind: "assignment_pdf"
        }
      })
    : null;

  return {
    assignment: {
      languageKey: assignment?.languageKey ?? "c",
      promptMarkdown: assignment?.promptMarkdown ?? "",
      promptPdf: assignmentPdf
        ? {
            id: assignmentPdf.id,
            originalName: assignmentPdf.originalName,
            sizeBytes: Number(assignmentPdf.sizeBytes)
          }
        : null,
      providedFiles: providedFiles.map((file) => ({
        id: file.id,
        mimeType: file.mimeType,
        originalName: file.originalName,
        sizeBytes: Number(file.sizeBytes)
      }))
    },
    latestSubmission: latestSubmission ? { ...latestSubmission, questions: [] } : null,
    requirements: normalizeCodingHomeworkSubmissionRequirements(requirementSet?.requirements)
  };
}

export async function getLatestCodingHomeworkSubmission(scope: SubmissionScope) {
  const submissions = await prisma.pluginCodingHomeworkSubmission.findMany({
    where: {
      activityId: scope.activityId,
      groupId: scope.groupId,
      kind: "final",
      userId: scope.user.id
    },
    orderBy: { createdAt: "desc" },
    take: 20,
    include: {
      files: { orderBy: { path: "asc" } },
      questions: { orderBy: { orderIndex: "asc" }, include: studentQuestionContextInclude }
    }
  });
  const submission = submissions[0];

  if (!submission || submission.status === "cancelled" || isCodingHomeworkSubmissionDeleted(submission.metadata)) {
    return null;
  }

  if (submission.workspaceId) {
    try { await (await import("./team-submissions")).assertCurrentTeamSubmissionAccess(scope, submission); }
    catch (error) { if (error instanceof AppError && [403, 409].includes(error.status)) return null; throw error; }
  }
  return {
    files: submission.files.map(toSubmissionFileRecord),
    questions: normalizeObject(submission.metadata).workflowVersion === 2 && !normalizeObject(submission.metadata).assessmentStartedAt ? [] : submission.questions.map(toStudentChallengeQuestionRecord),
    submission: toSubmissionRecord(submission)
  };
}

export async function runCodingHomeworkSubmission(scope: SubmissionScope, input: unknown) {
  const [activity] = await corePrisma.$queryRaw<Array<{ metadata: unknown }>>`SELECT metadata FROM "Activity" WHERE id=${scope.activityId}`;
  if (normalizeObject(normalizeObject(activity?.metadata).allGroupsAssignment).teamworkEnabled === true) throw new AppError(409, "HOMEWORK_TEAM_PREPARATION_REQUIRED", "Use your team's prepared workspace to submit this homework.");
  const releaseUploadSlot = acquireHomeworkUploadSlot();
  try {
  await limitHomeworkUploads(scope.activityId, scope.user.id);
  const parsed = submissionInputSchema.parse(input);
  assertZipUpload(parsed.fileName, parsed.mimeType, "Final submissions must be ZIP archives.");

  const requirements = await getCourseActivityRequirements(scope.activityId);
  const bytes = decodeUploadBytes(parsed.base64, requirements.maxArchiveBytes);
  const uploadFingerprint = createHash("sha256").update(bytes).digest("hex");
  const idempotencyKey = parsed.idempotencyKey?.trim() || null;
  const operationId = buildProcessingOperationId("submission", idempotencyKey);
  const existingSubmission = idempotencyKey ? await findIdempotentSubmission(scope, idempotencyKey) : null;
  if (existingSubmission) {
    const metadata = normalizeObject(existingSubmission.metadata);
    if (metadata.uploadFingerprint && metadata.uploadFingerprint !== uploadFingerprint) {
      throw new AppError(409, "CODING_HOMEWORK_IDEMPOTENCY_CONFLICT", "This upload retry key was already used for different file content.");
    }
    return {
      files: existingSubmission.files.map(toSubmissionFileRecord),
      idempotent: true,
      questions: existingSubmission.questions.map(toStudentChallengeQuestionRecord),
      submission: toSubmissionRecord(existingSubmission),
      summary: normalizeCodingHomeworkSubmissionSummary(existingSubmission.structureValidationSummary)
    };
  }

  const zip = readCodingHomeworkZip(bytes, requirements);
  const summary = await validateCodingHomeworkArchive({
    archiveSizeBytes: bytes.length,
    entries: zip.entries,
    requirements,
    zipDiagnostics: zip.diagnostics
  });
  const documentationSnapshotId = await resolveDocumentationSnapshotId(scope, null);

  if (!summary.isValid) {
    const invalidSubmission = await prisma.$transaction(async (tx) => {
      await lockHomeworkUploadBudget(tx, scope.activityId, scope.user.id, Buffer.byteLength(JSON.stringify(summary)) + 4096);
      return tx.pluginCodingHomeworkSubmission.create({
      data: {
        activityId: scope.activityId,
        documentationSnapshotId,
        groupId: scope.groupId,
        kind: "final",
        metadata: appendProcessingEvent(
          {
            idempotencyKey,
            originalName: parsed.fileName,
            rejectedAt: new Date().toISOString(),
            uploadFingerprint
          },
          buildProcessingEvent({
            code: "CODING_HOMEWORK_SUBMISSION_INVALID_STRUCTURE",
            message: "Submission structure validation failed.",
            operationId,
            retryable: false,
            stage: "validation",
            status: "failed"
          })
        ) as Prisma.InputJsonValue,
        status: "invalid_structure",
        structureValidationSummary: summary as Prisma.InputJsonValue,
        userId: scope.user.id
      }
    });
    });

    return {
      files: [],
      submission: toSubmissionRecord(invalidSubmission),
      summary
    };
  }

  const submissionId = randomUUID();
  try {
    return await corePrisma.$transaction(async (tx) => {
      await lockHomeworkUploadBudget(tx, scope.activityId, scope.user.id, bytes.length + zip.entries.reduce((sum, entry) => sum + (entry.content?.length ?? 0), 0));
      // Recheck after the lock: different retry keys must not create parallel
      // question-generation workflows for the same learner and assignment.
      const replay = idempotencyKey ? await findIdempotentSubmission(scope, idempotencyKey) : null;
      if (replay) {
        if (normalizeObject(replay.metadata).uploadFingerprint !== uploadFingerprint) throw new AppError(409, "CODING_HOMEWORK_IDEMPOTENCY_CONFLICT", "This retry key belongs to different file content.");
        return { files: replay.files.map(toSubmissionFileRecord), questions: replay.questions.map(toStudentChallengeQuestionRecord), idempotent: true, submission: toSubmissionRecord(replay), summary: normalizeCodingHomeworkSubmissionSummary(replay.structureValidationSummary) };
      }
      const active = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM "PluginCodingHomeworkSubmission"
        WHERE "activityId" = ${scope.activityId} AND "groupId" = ${scope.groupId} AND "userId" = ${scope.user.id}
        AND kind = 'final' AND status IN ('uploaded', 'validating', 'structure_valid', 'processing', 'challenge_ready', 'answered', 'failed')
        AND NOT (metadata ? 'deletion')
        AND ("coreAttemptId" IS NULL OR EXISTS (SELECT 1 FROM "ActivityAttempt" a WHERE a.id = "PluginCodingHomeworkSubmission"."coreAttemptId" AND a.lifecycle = 'started')) LIMIT 1`;
      if (active.length) throw new AppError(409, "HOMEWORK_SUBMISSION_IN_PROGRESS", "Finish the existing submission before uploading another archive.");
      const attempt = await startActivityAttempt(scope.user, { courseId: scope.courseId, groupId: scope.groupId,
        activityId: scope.activityId, pluginKey: "coding-homework-grader", pluginVersion: "0.1.0", pluginAttemptRef: submissionId,
        metadata: { submissionId, uploadReserved: true } }, tx);
      const metadata = { idempotencyKey, originalName: parsed.fileName, uploadFingerprint, uploadedAt: new Date().toISOString(),
        processingTimeline: [buildProcessingEvent({ operationId, stage: "upload", status: "completed" })] };
      await tx.$executeRaw`INSERT INTO "PluginCodingHomeworkSubmission"
        (id, "activityId", "groupId", "userId", "coreAttemptId", "documentationSnapshotId", kind, status, "structureValidationSummary", metadata, "createdAt", "updatedAt")
        VALUES (${submissionId}, ${scope.activityId}, ${scope.groupId}, ${scope.user.id}, ${attempt.id}, ${documentationSnapshotId},
          'final', 'validating', ${JSON.stringify(summary)}::jsonb, ${JSON.stringify(metadata)}::jsonb, NOW(), NOW())`;
      const zipAttachment = await createSubmissionZipAttachment(submissionId, { bytes, mimeType: parsed.mimeType || "application/zip", originalName: parsed.fileName }, tx);
      const files = await extractSubmissionFiles({ entries: zip.entries, languageKey: requirements.languageKey, submissionId, validFiles: new Set(summary.validFiles) }, tx);
      const completedMetadata = { ...metadata, zipAttachmentId: zipAttachment.id, extractedFileCount: files.length, matchedFunctionCount: summary.validFunctions.length,
        processingTimeline: [...metadata.processingTimeline, buildProcessingEvent({ operationId, stage: "extraction", status: "completed" })] };
      const [updated] = await tx.$queryRaw<SubmissionRow[]>`UPDATE "PluginCodingHomeworkSubmission"
        SET status = 'structure_valid', "zipAttachmentId" = ${zipAttachment.id}, metadata = ${JSON.stringify(completedMetadata)}::jsonb, "updatedAt" = NOW()
        WHERE id = ${submissionId} RETURNING *`;
      return { files: files.map(toSubmissionFileRecord), submission: toSubmissionRecord(updated), summary };
    }, { timeout: 60_000 });
  } catch (error) {
    await rm(path.join(submissionStorageDir(), submissionId), { recursive: true, force: true });
    throw error;
  }
  } finally { releaseUploadSlot(); }
}

async function getCourseActivityRequirements(activityId: string) {
  const row = await prisma.pluginCodingHomeworkSubmissionRequirementSet.findUnique({ where: { activityId } });
  return normalizeCodingHomeworkSubmissionRequirements(row?.requirements);
}

async function findIdempotentSubmission(scope: SubmissionScope, idempotencyKey: string): Promise<SubmissionWithReplayData | null> {
  const submissions = await prisma.pluginCodingHomeworkSubmission.findMany({
    where: {
      activityId: scope.activityId,
      groupId: scope.groupId,
      kind: "final",
      userId: scope.user.id
    },
    orderBy: { createdAt: "desc" },
    take: 20,
    include: {
      files: { orderBy: { path: "asc" } },
      questions: { orderBy: { orderIndex: "asc" }, include: studentQuestionContextInclude }
    }
  });

  return submissions.find((submission) => !isCodingHomeworkSubmissionDeleted(submission.metadata) && normalizeObject(submission.metadata).idempotencyKey === idempotencyKey) ?? null;
}

function normalizeCodingHomeworkSubmissionSummary(value: unknown) {
  const summary = normalizeObject(value);
  return {
    fileCount: typeof summary.fileCount === "number" ? summary.fileCount : 0,
    ignoredFiles: Array.isArray(summary.ignoredFiles) ? summary.ignoredFiles.filter((item): item is string => typeof item === "string") : [],
    issues: Array.isArray(summary.issues) ? summary.issues : [],
    isValid: summary.isValid === true,
    matchedFunctions: Array.isArray(summary.matchedFunctions) ? summary.matchedFunctions : [],
    missingRequired: Array.isArray(summary.missingRequired) ? summary.missingRequired : [],
    parserDiagnostics: Array.isArray(summary.parserDiagnostics) ? summary.parserDiagnostics : [],
    unexpectedItems: Array.isArray(summary.unexpectedItems) ? summary.unexpectedItems : [],
    validFiles: Array.isArray(summary.validFiles) ? summary.validFiles.filter((item): item is string => typeof item === "string") : [],
    validFunctions: Array.isArray(summary.validFunctions) ? summary.validFunctions : []
  };
}

async function resolveDocumentationSnapshotId(scope: SubmissionScope, requestedSnapshotId: string | null) {
  if (requestedSnapshotId) {
    const snapshot = await prisma.pluginCodingHomeworkDocumentationSnapshot.findFirst({
      where: {
        id: requestedSnapshotId,
        activityId: scope.activityId,
        courseId: scope.courseId,
        OR: [{ groupId: scope.groupId }, { groupId: null }],
        status: "ready"
      }
    });
    if (!snapshot) {
      throw new AppError(400, "DOCUMENTATION_SNAPSHOT_NOT_FOUND", "The requested documentation snapshot is not available.");
    }
    return snapshot.id;
  }

  const groupSnapshot = await prisma.pluginCodingHomeworkDocumentationSnapshot.findFirst({
    where: {
      activityId: scope.activityId,
      courseId: scope.courseId,
      groupId: scope.groupId,
      status: "ready"
    },
    orderBy: { createdAt: "desc" }
  });
  if (groupSnapshot) {
    return groupSnapshot.id;
  }

  const courseSnapshot = await prisma.pluginCodingHomeworkDocumentationSnapshot.findFirst({
    where: {
      activityId: scope.activityId,
      courseId: scope.courseId,
      groupId: null,
      status: "ready"
    },
    orderBy: { createdAt: "desc" }
  });
  return courseSnapshot?.id ?? null;
}

function assertZipUpload(fileName: string, mimeType: string | undefined, message: string) {
  if (mimeType && mimeType !== "application/zip" && mimeType !== "application/x-zip-compressed") {
    throw new AppError(400, "CODING_HOMEWORK_ZIP_REQUIRED", message);
  }
  if (!fileName.toLowerCase().endsWith(".zip")) {
    throw new AppError(400, "CODING_HOMEWORK_ZIP_REQUIRED", message);
  }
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

async function createSubmissionZipAttachment(submissionId: string, input: { bytes: Buffer; mimeType: string; originalName: string }, tx: CorePrisma.TransactionClient) {
  const originalName = input.originalName || "submission.zip";
  const storedName = `${submissionId}/${randomUUID()}-${safeFileName(originalName)}`;
  await writeStoredSubmissionFile(storedName, input.bytes);
  const id = randomUUID(), sha256 = createHash("sha256").update(input.bytes).digest("hex");
  await tx.$executeRaw`INSERT INTO "PluginCodingHomeworkAttachment"
    (id, "ownerKind", "ownerId", kind, "originalName", "storedName", "mimeType", "sizeBytes", sha256, metadata, "createdAt", "updatedAt")
    VALUES (${id}, 'submission', ${submissionId}, 'submission_zip', ${originalName}, ${storedName}, ${input.mimeType}, ${BigInt(input.bytes.length)}, ${sha256}, '{"temporary":false}'::jsonb, NOW(), NOW())`;
  return { id };
}

async function extractSubmissionFiles(input: { entries: CodingHomeworkZipEntry[]; languageKey: string; submissionId: string; validFiles: Set<string> }, tx: CorePrisma.TransactionClient) {
  const rows: SubmissionFileRow[] = [];
  for (const entry of input.entries) {
    if (entry.isDirectory || !entry.content || !input.validFiles.has(entry.path)) continue;
    const storedName = `${input.submissionId}/files/${randomUUID()}-${safeFileName(path.posix.basename(entry.path))}`;
    await writeStoredSubmissionFile(storedName, entry.content);
    const id = randomUUID(), sha256 = createHash("sha256").update(entry.content).digest("hex");
    const languageKey = isLikelySourceForLanguage(entry.path, input.languageKey) ? input.languageKey : null;
    const metadata = { compressedSize: entry.compressedSize, originalPath: entry.path, sourceKind: languageKey ? "source" : "non_source", uncompressedSize: entry.uncompressedSize };
    const [row] = await tx.$queryRaw<SubmissionFileRow[]>`INSERT INTO "PluginCodingHomeworkSubmissionFile"
      (id, "submissionId", path, "languageKey", "sizeBytes", sha256, "storedName", metadata, "createdAt")
      VALUES (${id}, ${input.submissionId}, ${entry.path}, ${languageKey}, ${BigInt(entry.content.length)}, ${sha256}, ${storedName}, ${JSON.stringify(metadata)}::jsonb, NOW()) RETURNING *`;
    rows.push(row);
  }
  return rows;
}

async function writeStoredSubmissionFile(storedName: string, bytes: Buffer) {
  const destination = path.join(submissionStorageDir(), ...storedName.split("/"));
  await mkdir(path.dirname(destination), { recursive: true });
  await writeFile(destination, bytes);
}

function submissionStorageDir() {
  return path.join(process.cwd(), "../../storage/coding-homework-grader/submissions");
}

function safeFileName(fileName: string) {
  const safe = fileName.replace(SAFE_NAME_PATTERN, "_").replace(/^_+/, "");
  return safe || "upload";
}

function isLikelySourceForLanguage(filePath: string, languageKey: string) {
  if (languageKey === "python") return /\.py$/i.test(filePath);
  if (languageKey === "c") {
    return /\.(c|h)$/i.test(filePath);
  }
  return true;
}

function toSubmissionRecord(row: SubmissionRow) {
  return {
    id: row.id,
    activityId: row.activityId,
    coreAttemptId: row.coreAttemptId,
    createdAt: row.createdAt.toISOString(),
    documentationSnapshotId: null,
    groupId: row.groupId,
    kind: row.kind,
    metadata: {},
    processingError: row.processingError ? "Processing could not be completed. Contact your course staff." : null,
    status: row.status,
    structureValidationSummary: normalizeObject(row.structureValidationSummary),
    updatedAt: row.updatedAt.toISOString(),
    userId: row.userId,
    zipAttachmentId: row.zipAttachmentId
  };
}

function toSubmissionFileRecord(row: SubmissionFileRow) {
  return {
    id: row.id,
    createdAt: row.createdAt.toISOString(),
    languageKey: row.languageKey,
    metadata: {},
    path: row.path,
    sha256: row.sha256,
    sizeBytes: Number(row.sizeBytes),
    storedName: "",
    submissionId: row.submissionId
  };
}

function normalizeObject(value: unknown) {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}
