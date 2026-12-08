import { providedFields, isProvided } from "./provided-targets";
import { authoringSpecRevision, currentCaseReview } from "./function-test-policy";
import { homeworkCaseFingerprint } from "./function-reference-check";
import { assertValidTestMatchers } from "./test-matcher-validation";
import { homeworkGradingPolicy } from "./rubric";
import { updateCourseActivitySubmissionStage } from "@cognelo/core";
import { homeworkWorkflowDraftSchema } from "./workflow-contract";
import { selectedComponents } from "./grading-components";
import { homeworkQuestionsEnabled } from "./question-policy";
import { codingHomeworkAttachmentPath } from "./attachment-storage";
export { codingHomeworkAttachmentPath } from "./attachment-storage";
import { getHomeworkReferenceSelection, lockHomeworkSettings, workflowSettingKeys, prepareHomeworkWorkflowUpdate, applyHomeworkWorkflowUpdate, type HomeworkTeacherScope } from "./workflow-settings";
import { copyHomeworkTeacherSolution, lockHomeworkTeacherSolution } from "./teacher-solution";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { AppError, contentIndexRevision, lockActivityTeamwork, teamworkTransaction } from "@cognelo/core";
import { Prisma, prisma } from "./db-client";

const MAX_ASSIGNMENT_PDF_BYTES = 25 * 1024 * 1024;
const MAX_PROVIDED_FILE_BYTES = 25 * 1024 * 1024;
const MAX_REQUIREMENTS_UPLOAD_BYTES = 2 * 1024 * 1024;
const SAFE_NAME_PATTERN = /[^a-zA-Z0-9._-]/g;

const pathRequirementSchema = z.object({
  path: z.string().trim().min(1).max(500),
  description: z.string().trim().max(1000).optional()
});

const functionRequirementSchema = z.object({
  name: z.string().trim().min(1).max(160),
  returnType: z.string().trim().min(1).max(500).optional(),
  parameterTypes: z.array(z.string().trim().min(1).max(500)).max(100).optional(),
  filePath: z.string().trim().min(1).max(500).optional(),
  description: z.string().trim().max(1000).optional(),
  required: z.boolean().default(true)
});

export const codingHomeworkSubmissionRequirementsSchema = z.object({
  ...providedFields,
  allowedExtensions: z.array(z.string().trim().min(1).max(24)).default([".c", ".h"]),
  ignoredPaths: z.array(z.string().trim().min(1).max(500)).default([]),
  languageKey: z.string().trim().min(1).max(40).default("c"),
  maxArchiveBytes: z.number().int().min(1).max(25 * 1024 * 1024).default(25 * 1024 * 1024),
  maxFileCount: z.number().int().min(1).max(1000).default(200),
  requiredFiles: z.array(pathRequirementSchema).default([]),
  requiredFolders: z.array(pathRequirementSchema).default([]),
  requiredFunctions: z.array(functionRequirementSchema).default([])
});

const assignmentInputSchema = z.object({
  candidateLimit: z.number().int().min(1).max(50).default(5),
  generationInstructions: z.string().max(12000).default(""),
  languageKey: z.string().trim().min(1).max(40).default("c"),
  promptMarkdown: z.string().max(50000).default(""),
  promptPdfAttachmentId: z.string().nullable().optional(),
  questionCount: z.number().int().min(1).max(20).default(3),
  retrievedExampleCount: z.number().int().min(1).max(20).default(3),
  settings: z.record(z.string(), z.unknown()).prefault({})
});

export const codingHomeworkAuthoringInputSchema = z.object({
  assignment: assignmentInputSchema,
  requirements: codingHomeworkSubmissionRequirementsSchema,
  workflow: homeworkWorkflowDraftSchema.optional()
});

export const codingHomeworkFileUploadInputSchema = z.object({
  base64: z.string().min(1),
  fileName: z.string().trim().min(1).max(240),
  mimeType: z.string().trim().max(120).optional()
});

export type CodingHomeworkAuthoringRecord = Awaited<ReturnType<typeof getCodingHomeworkAuthoring>>;
export type CodingHomeworkSubmissionRequirements = z.infer<typeof codingHomeworkSubmissionRequirementsSchema>;

type OwnerContext =
  | {
      ownerKind: "course_activity";
      ownerId: string;
    }
  | {
      ownerKind: "bank_activity";
      ownerId: string;
    };

type AssignmentRow = {
  id: string;
  promptMarkdown: string;
  promptPdfAttachmentId: string | null;
  languageKey: string;
  candidateLimit: number;
  retrievedExampleCount: number;
  questionCount: number;
  generationInstructions: string;
  settings: unknown;
  createdAt: Date;
  updatedAt: Date;
};

type RequirementSetRow = {
  id: string;
  languageKey: string;
  requirements: unknown;
  sourceAttachmentId: string | null;
  metadata: unknown;
  createdAt: Date;
  updatedAt: Date;
};

type AttachmentRow = {
  id: string;
  ownerKind: "course_activity" | "bank_activity" | "submission";
  ownerId: string;
  kind: "assignment_pdf" | "provided_file" | "requirements_upload" | "submission_zip" | "extracted_source" | "extracted_non_source";
  originalName: string;
  storedName: string;
  mimeType: string | null;
  sizeBytes: bigint;
  sha256: string;
  metadata: unknown;
  createdAt: Date;
  updatedAt: Date;
};

export async function getCodingHomeworkAuthoring(owner: OwnerContext) {
  const [assignment, requirementSet] = await Promise.all([findAssignment(owner), findRequirementSet(owner)]);
  const attachmentIds = [assignment?.promptPdfAttachmentId, requirementSet?.sourceAttachmentId].filter(Boolean) as string[];
  const attachments = attachmentIds.length
    ? await prisma.pluginCodingHomeworkAttachment.findMany({
        where: {
          id: { in: attachmentIds },
          ownerKind: owner.ownerKind,
          ownerId: owner.ownerId
        }
      })
    : [];

  const providedFiles = await prisma.pluginCodingHomeworkAttachment.findMany({
    where: {
      ownerKind: owner.ownerKind,
      ownerId: owner.ownerId,
      kind: "provided_file"
    },
    orderBy: [{ originalName: "asc" }, { createdAt: "asc" }]
  });

  const data = {
    assignment: toAssignmentRecord(assignment),
    assignmentPdf: assignment?.promptPdfAttachmentId ? toAttachmentRecord(attachments.find((attachment) => attachment.id === assignment.promptPdfAttachmentId)) : null,
    requirements: toRequirementRecord(requirementSet),
    requirementsUpload: requirementSet?.sourceAttachmentId
      ? toAttachmentRecord(attachments.find((attachment) => attachment.id === requirementSet.sourceAttachmentId))
      : null,
    providedFiles: providedFiles.map((attachment) => toAttachmentRecord(attachment)).filter(Boolean)
  };
  if ("grading" in data.assignment.settings && data.assignment.settings.grading) {
    const policy = homeworkGradingPolicy(data.assignment.settings);
    const revision = authoringSpecRevision(data, data.assignment.promptMarkdown);
    let changed = false;
    for (const suite of policy.functionTests ?? []) for (const test of suite.cases) {
      const review = currentCaseReview(suite, test, revision);
      if (review !== test.conformance) { test.conformance = review; changed = true; }
    }
    if (changed) data.assignment.settings = { ...data.assignment.settings, grading: policy };
  }
  return data;
}

export async function saveCodingHomeworkAuthoring(owner: OwnerContext, input: unknown, scope?: HomeworkTeacherScope) {
  const parsed = codingHomeworkAuthoringInputSchema.parse(input);
  if (parsed.workflow && (!scope || owner.ownerKind !== "course_activity" || scope.activityId !== owner.ownerId)) throw new AppError(400, "COURSE_CONTEXT_REQUIRED", "Workflow settings require a matching course activity.");
  const workflow = parsed.workflow && scope ? await prepareHomeworkWorkflowUpdate(scope, parsed.workflow, typeof parsed.assignment.settings.questionGenerationEnabled === "boolean" ? parsed.assignment.settings.questionGenerationEnabled : undefined) : null;
  const assignment = parsed.assignment;
  const requirements = parsed.requirements;
  if (assignment.settings.questionGenerationEnabled !== undefined && typeof assignment.settings.questionGenerationEnabled !== "boolean") throw new AppError(400, "HOMEWORK_QUESTION_POLICY_INVALID", "Choose whether to generate challenge questions.");
  if (assignment.settings.separateTeamQuestions !== undefined && typeof assignment.settings.separateTeamQuestions !== "boolean") throw new AppError(400, "HOMEWORK_QUESTION_POLICY_INVALID", "Choose whether team members receive separate challenge questions.");

  await prisma.$transaction(async (transaction) => {
    if (owner.ownerKind === "course_activity") await lockActivityTeamwork(transaction, owner.ownerId);
    await lockHomeworkTeacherSolution(transaction, owner);
    if (owner.ownerKind === "course_activity") {
      await lockHomeworkSettings(transaction, owner.ownerId);
      const current = await transaction.pluginCodingHomeworkAssignment.findUnique({ where: { activityId: owner.ownerId } });
      const protectedSettings = normalizeObject(current?.settings);
      if (assignment.settings.grading === undefined && protectedSettings.grading !== undefined) assignment.settings.grading = protectedSettings.grading;
      if (assignment.settings.questionGenerationEnabled === undefined && protectedSettings.questionGenerationEnabled !== undefined) assignment.settings.questionGenerationEnabled = protectedSettings.questionGenerationEnabled;
      const questionModeChanged = homeworkQuestionsEnabled(assignment.settings) !== homeworkQuestionsEnabled(protectedSettings);
      if (questionModeChanged || (assignment.settings.separateTeamQuestions === true) !== (protectedSettings.separateTeamQuestions === true)) {
        const { homeworkTeamworkService } = await import("./team-workspaces");
        if (await homeworkTeamworkService.hasActiveSubmissions({ activityId: owner.ownerId, transaction: teamworkTransaction(transaction) })) throw new AppError(409, "HOMEWORK_QUESTION_POLICY_LOCKED", "Cancel active submissions before changing question generation or team question sharing.");
      }
      if (questionModeChanged || parsed.workflow?.enabled === false) { protectedSettings.submissionsEnabled = false; protectedSettings.questionsStageEnabled = false; }
      if (questionModeChanged && scope) {
        await updateCourseActivitySubmissionStage(scope, "files", { enabled: false }, transaction);
        await updateCourseActivitySubmissionStage(scope, "questions", { enabled: false }, transaction);
      }
      for (const key of [...workflowSettingKeys, "gradingRubricGuidance", "gradingBatchInstructions"]) { delete assignment.settings[key]; if (protectedSettings[key] !== undefined) assignment.settings[key] = protectedSettings[key]; }
      await validateTestTargets(transaction, owner, assignment, requirements);
      validateHomeworkGradingSettings(assignment.settings);
      if (protectedSettings.submissionsEnabled) {
        const currentRequirements = await transaction.pluginCodingHomeworkSubmissionRequirementSet.findUnique({ where: { activityId: owner.ownerId } });
        if (contentIndexRevision(currentRequirements?.requirements) !== contentIndexRevision(requirements)) throw new AppError(409, "HOMEWORK_REQUIREMENTS_LOCKED", "Disable submissions before changing requirements.");
      }
      await transaction.pluginCodingHomeworkAssignment.upsert({
        where: { activityId: owner.ownerId },
        create: {
          activityId: owner.ownerId,
          ...assignment,
          promptPdfAttachmentId: assignment.promptPdfAttachmentId ?? null,
          settings: assignment.settings as Prisma.InputJsonValue
        },
        update: {
          ...assignment,
          promptPdfAttachmentId: assignment.promptPdfAttachmentId ?? null,
          settings: assignment.settings as Prisma.InputJsonValue
        }
      });
      await transaction.pluginCodingHomeworkSubmissionRequirementSet.upsert({
        where: { activityId: owner.ownerId },
        create: {
          activityId: owner.ownerId,
          languageKey: requirements.languageKey,
          requirements: requirements as Prisma.InputJsonValue
        },
        update: {
          languageKey: requirements.languageKey,
          requirements: requirements as Prisma.InputJsonValue
        }
      });
      if (workflow && scope) await applyHomeworkWorkflowUpdate(scope, workflow, transaction);
      return;
    }

    if (assignment.settings.questionGenerationEnabled === undefined) {
      const current = await transaction.pluginBankCodingHomeworkAssignment.findUnique({ where: { bankActivityId: owner.ownerId }, select: { settings: true } });
      const saved = normalizeObject(current?.settings).questionGenerationEnabled;
      if (typeof saved === "boolean") assignment.settings.questionGenerationEnabled = saved;
    }
    const previousBank = await transaction.pluginBankCodingHomeworkAssignment.findUnique({ where: { bankActivityId: owner.ownerId }, select: { settings: true } });
    if (assignment.settings.grading === undefined && normalizeObject(previousBank?.settings).grading !== undefined) assignment.settings.grading = normalizeObject(previousBank?.settings).grading;
    for (const key of ["gradingRubricGuidance", "gradingBatchInstructions"]) if (normalizeObject(previousBank?.settings)[key] !== undefined) assignment.settings[key] = normalizeObject(previousBank?.settings)[key];
    await validateTestTargets(transaction, owner, assignment, requirements);
    validateHomeworkGradingSettings(assignment.settings);
    await transaction.pluginBankCodingHomeworkAssignment.upsert({
      where: { bankActivityId: owner.ownerId },
      create: {
        bankActivityId: owner.ownerId,
        ...assignment,
        promptPdfAttachmentId: assignment.promptPdfAttachmentId ?? null,
        settings: assignment.settings as Prisma.InputJsonValue
      },
      update: {
        ...assignment,
        promptPdfAttachmentId: assignment.promptPdfAttachmentId ?? null,
        settings: assignment.settings as Prisma.InputJsonValue
      }
    });
    await transaction.pluginBankCodingHomeworkSubmissionRequirementSet.upsert({
      where: { bankActivityId: owner.ownerId },
      create: {
        bankActivityId: owner.ownerId,
        languageKey: requirements.languageKey,
        requirements: requirements as Prisma.InputJsonValue
      },
      update: {
        languageKey: requirements.languageKey,
        requirements: requirements as Prisma.InputJsonValue
      }
    });
  }, { timeout: 30_000 });

  return getCodingHomeworkAuthoring(owner);
}

async function validateTestTargets(tx: Prisma.TransactionClient, owner: OwnerContext, assignment: z.infer<typeof assignmentInputSchema>, requirements: CodingHomeworkSubmissionRequirements) {
  const policy = homeworkGradingPolicy(assignment.settings);
  let staleChecks = false;
  for (const suite of policy.functionTests ?? []) {
    for (const test of suite.cases) {
      if (test.origin === "manual" && test.conformance) {
        delete test.conformance;
        staleChecks = true;
      }
      if (test.referenceCheck && test.referenceCheck.fingerprint !== homeworkCaseFingerprint(suite, test)) {
        delete test.referenceCheck;
        staleChecks = true;
      }
    }
  }
  if (staleChecks) assignment.settings.grading = policy;
  if (!selectedComponents(policy, homeworkQuestionsEnabled(assignment.settings)).tests) return;
  const active = (policy.functionTests ?? []).filter(suite => !isProvided(requirements, suite.filePath, suite.name));
  // A checked failure can be saved for teacher review. Grading independently validates and executes the reference.
  for (const suite of active) assertValidTestMatchers(suite.cases.filter(test => test.referenceCheck?.passed !== false && test.conformance?.status !== "needs_review"));
  const runnable = active.filter(suite => policy.testWeightPercent > 0 || suite.weight === 0);
  if (!runnable.length) return;
  const solution = await tx.pluginCodingHomeworkTeacherSolution.findUnique({ where: { ownerKind_ownerId: owner } });
  const functions = Array.isArray(solution?.functions) ? solution.functions.map(normalizeObject) : [];
  for (const suite of runnable) {
    const required = requirements.requiredFunctions.some(fn => fn.required !== false && fn.name === suite.name && (!fn.filePath || fn.filePath === suite.filePath));
    const matches = functions.filter(fn => fn.sourcePath === suite.filePath && fn.functionName === suite.name && fn.languageKey === assignment.languageKey);
    if (!required || matches.length !== 1) throw new AppError(400, "HOMEWORK_TEST_TARGET", `Select ${suite.filePath}: ${suite.name} as a required reference function or remove its tests.`);
  }
}

function validateHomeworkGradingSettings(settings: Record<string, unknown>) {
  const grading = homeworkGradingPolicy(settings);
  if (grading.enabled && settings.questionGenerationEnabled === false && grading.questionsWeightPercent !== 0) throw new AppError(400, "HOMEWORK_GRADING_WEIGHTS_INVALID", "Question-answer points must be zero when questions are disabled.");
  if (grading.enabled && grading.assessQuestions && grading.questionWarning.enabled && settings.questionGenerationEnabled === false) throw new AppError(400, "HOMEWORK_QUESTION_WARNING_INVALID", "Enable challenge questions before enabling their review warning.");
}

export async function uploadCodingHomeworkAssignmentPdf(owner: OwnerContext, input: unknown) {
  const parsed = codingHomeworkFileUploadInputSchema.parse(input);
  if (parsed.mimeType && parsed.mimeType !== "application/pdf") {
    throw new AppError(400, "ASSIGNMENT_PDF_REQUIRED", "Assignment files must be PDFs.");
  }
  const bytes = decodeUploadBytes(parsed.base64, MAX_ASSIGNMENT_PDF_BYTES);
  const attachment = await createAttachment(owner, {
    bytes,
    kind: "assignment_pdf",
    mimeType: parsed.mimeType || "application/pdf",
    originalName: parsed.fileName
  });

  await upsertAssignmentPdfAttachment(owner, attachment.id);

  return getCodingHomeworkAuthoring(owner);
}

export async function uploadCodingHomeworkProvidedFile(owner: OwnerContext, input: unknown) {
  const parsed = codingHomeworkFileUploadInputSchema.parse(input);
  const bytes = decodeUploadBytes(parsed.base64, MAX_PROVIDED_FILE_BYTES);
  await prisma.$transaction(async tx => {
    if (owner.ownerKind === "course_activity") await lockHomeworkSettings(tx, owner.ownerId);
    else await lockHomeworkTeacherSolution(tx, owner);
    await createAttachment(owner, { bytes, kind: "provided_file", mimeType: parsed.mimeType || "application/octet-stream", originalName: parsed.fileName }, tx);
  });
  return getCodingHomeworkAuthoring(owner);
}

export async function deleteCodingHomeworkProvidedFile(owner: OwnerContext, attachmentId: string) {
  await prisma.$transaction(async tx => {
    if (owner.ownerKind === "course_activity") await lockHomeworkSettings(tx, owner.ownerId);
    else await lockHomeworkTeacherSolution(tx, owner);
    const attachment = await tx.pluginCodingHomeworkAttachment.findFirst({
      where: {
        id: attachmentId,
        ownerKind: owner.ownerKind,
        ownerId: owner.ownerId,
        kind: "provided_file"
      }
    });
    if (!attachment) {
      throw new AppError(404, "CODING_HOMEWORK_PROVIDED_FILE_NOT_FOUND", "The provided activity file was not found.");
    }
    await tx.pluginCodingHomeworkAttachment.delete({ where: { id: attachment.id } });
  });
  return getCodingHomeworkAuthoring(owner);
}

export async function getCodingHomeworkActivityAttachment(owner: OwnerContext, attachmentId: string) {
  const assignment = await findAssignment(owner);
  const attachment = await prisma.pluginCodingHomeworkAttachment.findFirst({
    where: {
      id: attachmentId,
      ownerKind: owner.ownerKind,
      ownerId: owner.ownerId,
      OR: [
        { kind: "provided_file" },
        ...(assignment?.promptPdfAttachmentId === attachmentId ? [{ kind: "assignment_pdf" as const }] : [])
      ]
    }
  });
  if (!attachment) {
    throw new AppError(404, "CODING_HOMEWORK_ATTACHMENT_NOT_FOUND", "The activity attachment was not found.");
  }
  return {
    attachment: toAttachmentRecord(attachment),
    filePath: codingHomeworkAttachmentPath(attachment.storedName)
  };
}

export async function importCodingHomeworkRequirements(owner: OwnerContext, input: unknown) {
  const parsed = codingHomeworkFileUploadInputSchema.parse(input);
  const bytes = decodeUploadBytes(parsed.base64, MAX_REQUIREMENTS_UPLOAD_BYTES);
  let decodedRequirements: unknown;
  try {
    decodedRequirements = JSON.parse(bytes.toString("utf8"));
  } catch {
    throw new AppError(400, "REQUIREMENTS_UPLOAD_INVALID_JSON", "Requirements uploads must be valid JSON.");
  }
  const requirements = codingHomeworkSubmissionRequirementsSchema.parse(decodedRequirements);
  const attachment = await createAttachment(owner, {
    bytes,
    kind: "requirements_upload",
    mimeType: parsed.mimeType || "application/json",
    originalName: parsed.fileName
  });

  await upsertRequirementUpload(owner, attachment.id, requirements);

  return getCodingHomeworkAuthoring(owner);
}

export async function copyBankCodingHomeworkAuthoringToCourseActivity(params: { bankActivityId: string; activityId: string }) {
  const [assignment, requirementSet] = await Promise.all([
    prisma.pluginBankCodingHomeworkAssignment.findUnique({ where: { bankActivityId: params.bankActivityId } }),
    prisma.pluginBankCodingHomeworkSubmissionRequirementSet.findUnique({ where: { bankActivityId: params.bankActivityId } })
  ]);
  const attachmentIds = [assignment?.promptPdfAttachmentId, requirementSet?.sourceAttachmentId].filter(Boolean) as string[];
  const sourceAttachments = await prisma.pluginCodingHomeworkAttachment.findMany({
    where: {
      ownerKind: "bank_activity",
      ownerId: params.bankActivityId,
      OR: [{ id: { in: attachmentIds } }, { kind: "provided_file" }]
    }
  });

  await prisma.$transaction(async (transaction) => {
    await copyHomeworkTeacherSolution({ ownerKind: "bank_activity", ownerId: params.bankActivityId }, { ownerKind: "course_activity", ownerId: params.activityId }, transaction);
    await transaction.pluginCodingHomeworkAssignment.deleteMany({ where: { activityId: params.activityId } });
    await transaction.pluginCodingHomeworkSubmissionRequirementSet.deleteMany({ where: { activityId: params.activityId } });
    await transaction.pluginCodingHomeworkAttachment.deleteMany({
      where: {
        ownerKind: "course_activity",
        ownerId: params.activityId,
        kind: { in: ["assignment_pdf", "provided_file", "requirements_upload"] }
      }
    });

    let copiedPdfAttachmentId: string | null = null;
    let copiedRequirementsAttachmentId: string | null = null;

    for (const sourceAttachment of sourceAttachments) {
      const copied = await transaction.pluginCodingHomeworkAttachment.create({
        data: {
          ownerKind: "course_activity",
          ownerId: params.activityId,
          kind: sourceAttachment.kind,
          originalName: sourceAttachment.originalName,
          storedName: sourceAttachment.storedName,
          mimeType: sourceAttachment.mimeType,
          sizeBytes: sourceAttachment.sizeBytes,
          sha256: sourceAttachment.sha256,
          metadata: normalizeObject(sourceAttachment.metadata) as Prisma.InputJsonValue
        }
      });
      if (sourceAttachment.id === assignment?.promptPdfAttachmentId) {
        copiedPdfAttachmentId = copied.id;
      }
      if (sourceAttachment.id === requirementSet?.sourceAttachmentId) {
        copiedRequirementsAttachmentId = copied.id;
      }
    }

    if (assignment) {
      await transaction.pluginCodingHomeworkAssignment.create({
        data: {
          activityId: params.activityId,
          promptMarkdown: assignment.promptMarkdown,
          promptPdfAttachmentId: copiedPdfAttachmentId,
          languageKey: assignment.languageKey,
          candidateLimit: assignment.candidateLimit,
          retrievedExampleCount: assignment.retrievedExampleCount,
          questionCount: assignment.questionCount,
          generationInstructions: assignment.generationInstructions,
          settings: copiedBankHomeworkSettings(assignment.settings) as Prisma.InputJsonValue
        }
      });
    }

    if (requirementSet) {
      await transaction.pluginCodingHomeworkSubmissionRequirementSet.create({
        data: {
          activityId: params.activityId,
          languageKey: requirementSet.languageKey,
          requirements: normalizeRequirements(requirementSet.requirements) as Prisma.InputJsonValue,
          sourceAttachmentId: copiedRequirementsAttachmentId,
          metadata: normalizeObject(requirementSet.metadata) as Prisma.InputJsonValue
        }
      });
    }
  });
}

export async function copyBankCodingHomeworkAuthoring(params: { sourceBankActivityId: string; bankActivityId: string }) {
  const [assignment, requirementSet, attachments] = await Promise.all([
    prisma.pluginBankCodingHomeworkAssignment.findUnique({ where: { bankActivityId: params.sourceBankActivityId } }),
    prisma.pluginBankCodingHomeworkSubmissionRequirementSet.findUnique({ where: { bankActivityId: params.sourceBankActivityId } }),
    prisma.pluginCodingHomeworkAttachment.findMany({ where: { ownerKind: "bank_activity", ownerId: params.sourceBankActivityId } })
  ]);
  await prisma.$transaction(async (transaction) => {
    await copyHomeworkTeacherSolution({ ownerKind: "bank_activity", ownerId: params.sourceBankActivityId }, { ownerKind: "bank_activity", ownerId: params.bankActivityId }, transaction);
    const attachmentIdMap = new Map<string, string>();
    for (const source of attachments) {
      const copied = await transaction.pluginCodingHomeworkAttachment.create({
        data: {
          ownerKind: "bank_activity",
          ownerId: params.bankActivityId,
          kind: source.kind,
          originalName: source.originalName,
          storedName: source.storedName,
          mimeType: source.mimeType,
          sizeBytes: source.sizeBytes,
          sha256: source.sha256,
          metadata: normalizeObject(source.metadata) as Prisma.InputJsonValue
        }
      });
      attachmentIdMap.set(source.id, copied.id);
    }
    if (assignment) {
      await transaction.pluginBankCodingHomeworkAssignment.create({
        data: {
          bankActivityId: params.bankActivityId,
          promptMarkdown: assignment.promptMarkdown,
          promptPdfAttachmentId: assignment.promptPdfAttachmentId ? attachmentIdMap.get(assignment.promptPdfAttachmentId) ?? null : null,
          languageKey: assignment.languageKey,
          candidateLimit: assignment.candidateLimit,
          retrievedExampleCount: assignment.retrievedExampleCount,
          questionCount: assignment.questionCount,
          generationInstructions: assignment.generationInstructions,
          settings: copiedBankHomeworkSettings(assignment.settings) as Prisma.InputJsonValue
        }
      });
    }
    if (requirementSet) {
      await transaction.pluginBankCodingHomeworkSubmissionRequirementSet.create({
        data: {
          bankActivityId: params.bankActivityId,
          languageKey: requirementSet.languageKey,
          requirements: normalizeRequirements(requirementSet.requirements) as Prisma.InputJsonValue,
          sourceAttachmentId: requirementSet.sourceAttachmentId ? attachmentIdMap.get(requirementSet.sourceAttachmentId) ?? null : null,
          metadata: normalizeObject(requirementSet.metadata) as Prisma.InputJsonValue
        }
      });
    }
  });
}

export async function copyCourseCodingHomeworkAuthoringToBankActivity(params: { activityId: string; bankActivityId: string }) {
  const [assignment, requirementSet, attachments] = await Promise.all([
    prisma.pluginCodingHomeworkAssignment.findUnique({ where: { activityId: params.activityId } }),
    prisma.pluginCodingHomeworkSubmissionRequirementSet.findUnique({ where: { activityId: params.activityId } }),
    prisma.pluginCodingHomeworkAttachment.findMany({
      where: { ownerKind: "course_activity", ownerId: params.activityId, kind: { in: ["assignment_pdf", "provided_file", "requirements_upload"] } }
    })
  ]);
  await prisma.$transaction(async (transaction) => {
    await copyHomeworkTeacherSolution({ ownerKind: "course_activity", ownerId: params.activityId }, { ownerKind: "bank_activity", ownerId: params.bankActivityId }, transaction);
    await transaction.pluginBankCodingHomeworkAssignment.deleteMany({ where: { bankActivityId: params.bankActivityId } });
    await transaction.pluginBankCodingHomeworkSubmissionRequirementSet.deleteMany({ where: { bankActivityId: params.bankActivityId } });
    await transaction.pluginCodingHomeworkAttachment.deleteMany({
      where: { ownerKind: "bank_activity", ownerId: params.bankActivityId, kind: { in: ["assignment_pdf", "provided_file", "requirements_upload"] } }
    });
    const attachmentIdMap = new Map<string, string>();
    for (const source of attachments) {
      const copied = await transaction.pluginCodingHomeworkAttachment.create({ data: {
        ownerKind: "bank_activity", ownerId: params.bankActivityId, kind: source.kind,
        originalName: source.originalName, storedName: source.storedName, mimeType: source.mimeType,
        sizeBytes: source.sizeBytes, sha256: source.sha256, metadata: normalizeObject(source.metadata) as Prisma.InputJsonValue
      } });
      attachmentIdMap.set(source.id, copied.id);
    }
    if (assignment) await transaction.pluginBankCodingHomeworkAssignment.create({ data: {
      bankActivityId: params.bankActivityId, promptMarkdown: assignment.promptMarkdown,
      promptPdfAttachmentId: assignment.promptPdfAttachmentId ? attachmentIdMap.get(assignment.promptPdfAttachmentId) ?? null : null,
      languageKey: assignment.languageKey, candidateLimit: assignment.candidateLimit,
      retrievedExampleCount: assignment.retrievedExampleCount, questionCount: assignment.questionCount,
      generationInstructions: assignment.generationInstructions, settings: copiedBankHomeworkSettings(assignment.settings) as Prisma.InputJsonValue
    } });
    if (requirementSet) await transaction.pluginBankCodingHomeworkSubmissionRequirementSet.create({ data: {
      bankActivityId: params.bankActivityId, languageKey: requirementSet.languageKey,
      requirements: normalizeRequirements(requirementSet.requirements) as Prisma.InputJsonValue,
      sourceAttachmentId: requirementSet.sourceAttachmentId ? attachmentIdMap.get(requirementSet.sourceAttachmentId) ?? null : null,
      metadata: normalizeObject(requirementSet.metadata) as Prisma.InputJsonValue
    } });
  });
}

export async function copyCourseCodingHomeworkAuthoring(params: HomeworkTeacherScope & { sourceActivityId: string }) {
  await prisma.$transaction(async (transaction) => {
    await lockHomeworkTeacherSolution(transaction, { ownerKind: "course_activity", ownerId: params.sourceActivityId });
    const [assignment, requirementSet, attachments] = await Promise.all([
      transaction.pluginCodingHomeworkAssignment.findUnique({ where: { activityId: params.sourceActivityId } }),
      transaction.pluginCodingHomeworkSubmissionRequirementSet.findUnique({ where: { activityId: params.sourceActivityId } }),
      transaction.pluginCodingHomeworkAttachment.findMany({
        where: { ownerKind: "course_activity", ownerId: params.sourceActivityId }
      })
    ]);
    await copyHomeworkTeacherSolution({ ownerKind: "course_activity", ownerId: params.sourceActivityId }, { ownerKind: "course_activity", ownerId: params.activityId }, transaction);
    const attachmentIdMap = new Map<string, string>();
    for (const source of attachments) {
      const copied = await transaction.pluginCodingHomeworkAttachment.create({
        data: {
          ownerKind: "course_activity",
          ownerId: params.activityId,
          kind: source.kind,
          originalName: source.originalName,
          storedName: source.storedName,
          mimeType: source.mimeType,
          sizeBytes: source.sizeBytes,
          sha256: source.sha256,
          metadata: normalizeObject(source.metadata) as Prisma.InputJsonValue
        }
      });
      attachmentIdMap.set(source.id, copied.id);
    }
    const sourceSettings = normalizeObject(assignment?.settings);
    const settings: Record<string, unknown> = {
      ...sourceSettings,
      submissionsEnabled: false,
      questionsStageEnabled: false,
      referenceMaterialIds: await getHomeworkReferenceSelection({ ...params, activityId: params.sourceActivityId }, sourceSettings)
    };
    delete settings.submissionPolicy;
    if (typeof sourceSettings.preparedSnapshotId === "string") {
      const snapshot = await transaction.pluginCodingHomeworkDocumentationSnapshot.findFirst({
        where: { id: sourceSettings.preparedSnapshotId, activityId: params.sourceActivityId, courseId: params.courseId, groupId: null }
      });
      if (!snapshot) throw new AppError(409, "HOMEWORK_COPY_REFERENCES_UNAVAILABLE", "The homework's prepared references are unavailable. Prepare its references again before duplicating it.");
      // Copy only the active authoring snapshot. Immutable core index IDs remain
      // shared; historical/student snapshots, submissions and jobs are not copied.
      const copied = await transaction.pluginCodingHomeworkDocumentationSnapshot.create({ data: {
        activityId: params.activityId,
        courseId: params.courseId,
        contentTreeFingerprint: snapshot.contentTreeFingerprint,
        status: snapshot.status,
        metadata: { ...normalizeObject(snapshot.metadata), preparedByUserId: params.user.id } as Prisma.InputJsonValue
      } });
      settings.preparedSnapshotId = copied.id;
    }
    await transaction.pluginCodingHomeworkAssignment.create({
      data: {
        activityId: params.activityId,
        promptMarkdown: assignment?.promptMarkdown,
        promptPdfAttachmentId: assignment?.promptPdfAttachmentId ? attachmentIdMap.get(assignment.promptPdfAttachmentId) ?? null : null,
        languageKey: assignment?.languageKey,
        candidateLimit: assignment?.candidateLimit,
        retrievedExampleCount: assignment?.retrievedExampleCount,
        questionCount: assignment?.questionCount,
        generationInstructions: assignment?.generationInstructions,
        settings: settings as Prisma.InputJsonValue
      }
    });
    if (requirementSet) {
      await transaction.pluginCodingHomeworkSubmissionRequirementSet.create({
        data: {
          activityId: params.activityId,
          languageKey: requirementSet.languageKey,
          requirements: normalizeRequirements(requirementSet.requirements) as Prisma.InputJsonValue,
          sourceAttachmentId: requirementSet.sourceAttachmentId ? attachmentIdMap.get(requirementSet.sourceAttachmentId) ?? null : null,
          metadata: normalizeObject(requirementSet.metadata) as Prisma.InputJsonValue
        }
      });
    }
  }, { timeout: 30_000 });
}

export async function deleteBankCodingHomeworkAuthoring(params: { bankActivityId: string }) {
  await prisma.$transaction(async (transaction) => {
    await transaction.pluginCodingHomeworkTeacherSolution.deleteMany({ where: { ownerKind: "bank_activity", ownerId: params.bankActivityId } });
    await transaction.pluginBankCodingHomeworkAssignment.deleteMany({
      where: { bankActivityId: params.bankActivityId }
    });
    await transaction.pluginBankCodingHomeworkSubmissionRequirementSet.deleteMany({
      where: { bankActivityId: params.bankActivityId }
    });
    await transaction.pluginCodingHomeworkAttachment.deleteMany({
      where: {
        ownerKind: "bank_activity",
        ownerId: params.bankActivityId
      }
    });
  });
}

export async function deleteCourseCodingHomeworkData(params: { activityId: string }) {
  await prisma.$transaction(async (transaction) => {
    await transaction.pluginCodingHomeworkTeacherSolution.deleteMany({ where: { ownerKind: "course_activity", ownerId: params.activityId } });
    const submissions = await transaction.pluginCodingHomeworkSubmission.findMany({
      where: { activityId: params.activityId },
      select: { id: true }
    });
    const submissionIds = submissions.map(({ id }) => id);
    await transaction.pluginCodingHomeworkSubmission.deleteMany({ where: { activityId: params.activityId } });
    await transaction.pluginCodingHomeworkDocumentationSnapshot.deleteMany({ where: { activityId: params.activityId } });
    await transaction.pluginCodingHomeworkAssignment.deleteMany({ where: { activityId: params.activityId } });
    await transaction.pluginCodingHomeworkSubmissionRequirementSet.deleteMany({ where: { activityId: params.activityId } });
    await transaction.pluginCodingHomeworkAttachment.deleteMany({
      where: {
        OR: [
          { ownerKind: "course_activity", ownerId: params.activityId },
          ...(submissionIds.length ? [{ ownerKind: "submission" as const, ownerId: { in: submissionIds } }] : [])
        ]
      }
    });
  });
}

function fileStorageDir() {
  return path.join(process.cwd(), "../../storage/coding-homework-grader");
}


function decodeUploadBytes(base64: string, maxBytes: number) {
  const bytes = Buffer.from(base64, "base64");
  if (!bytes.length) {
    throw new AppError(400, "UPLOAD_EMPTY", "Uploaded file is empty.");
  }
  if (bytes.length > maxBytes) {
    throw new AppError(413, "UPLOAD_TOO_LARGE", "Uploaded file is too large.");
  }
  return bytes;
}

async function createAttachment(
  owner: OwnerContext,
  input: {
    bytes: Buffer;
    kind: "assignment_pdf" | "provided_file" | "requirements_upload";
    mimeType: string;
    originalName: string;
  },
  database: Pick<Prisma.TransactionClient, "pluginCodingHomeworkAttachment"> = prisma
) {
  const originalName = input.originalName || "upload";
  const storedName = `${randomUUID()}-${originalName.replace(SAFE_NAME_PATTERN, "_")}`;
  await mkdir(fileStorageDir(), { recursive: true });
  await writeFile(path.join(fileStorageDir(), storedName), input.bytes);
  const sha256 = createHash("sha256").update(input.bytes).digest("hex");

  return database.pluginCodingHomeworkAttachment.create({
    data: {
      ownerKind: owner.ownerKind,
      ownerId: owner.ownerId,
      kind: input.kind,
      originalName,
      storedName,
      mimeType: input.mimeType,
      sizeBytes: BigInt(input.bytes.length),
      sha256,
      metadata: {} as Prisma.InputJsonValue
    }
  });
}

async function upsertAssignmentPdfAttachment(owner: OwnerContext, attachmentId: string) {
  if (owner.ownerKind === "course_activity") {
    await prisma.pluginCodingHomeworkAssignment.upsert({
      where: { activityId: owner.ownerId },
      create: {
        activityId: owner.ownerId,
        promptPdfAttachmentId: attachmentId
      },
      update: {
        promptPdfAttachmentId: attachmentId
      }
    });
    return;
  }

  await prisma.pluginBankCodingHomeworkAssignment.upsert({
    where: { bankActivityId: owner.ownerId },
    create: {
      bankActivityId: owner.ownerId,
      promptPdfAttachmentId: attachmentId
    },
    update: {
      promptPdfAttachmentId: attachmentId
    }
  });
}

async function upsertRequirementUpload(owner: OwnerContext, attachmentId: string, requirements: CodingHomeworkSubmissionRequirements) {
  if (owner.ownerKind === "course_activity") {
    await prisma.$transaction(async tx => {
    await lockHomeworkSettings(tx, owner.ownerId);
    const current = await tx.pluginCodingHomeworkAssignment.findUnique({ where: { activityId: owner.ownerId } });
    if (normalizeObject(current?.settings).submissionsEnabled) throw new AppError(409, "HOMEWORK_REQUIREMENTS_LOCKED", "Disable submissions before changing requirements.");
    await tx.pluginCodingHomeworkSubmissionRequirementSet.upsert({
      where: { activityId: owner.ownerId },
      create: {
        activityId: owner.ownerId,
        languageKey: requirements.languageKey,
        requirements: requirements as Prisma.InputJsonValue,
        sourceAttachmentId: attachmentId
      },
      update: {
        languageKey: requirements.languageKey,
        requirements: requirements as Prisma.InputJsonValue,
        sourceAttachmentId: attachmentId
      }
    });
    });
    return;
  }

  await prisma.pluginBankCodingHomeworkSubmissionRequirementSet.upsert({
    where: { bankActivityId: owner.ownerId },
    create: {
      bankActivityId: owner.ownerId,
      languageKey: requirements.languageKey,
      requirements: requirements as Prisma.InputJsonValue,
      sourceAttachmentId: attachmentId
    },
    update: {
      languageKey: requirements.languageKey,
      requirements: requirements as Prisma.InputJsonValue,
      sourceAttachmentId: attachmentId
    }
  });
}

async function findAssignment(owner: OwnerContext) {
  return owner.ownerKind === "course_activity"
    ? prisma.pluginCodingHomeworkAssignment.findUnique({ where: { activityId: owner.ownerId } })
    : prisma.pluginBankCodingHomeworkAssignment.findUnique({ where: { bankActivityId: owner.ownerId } });
}

async function findRequirementSet(owner: OwnerContext) {
  return owner.ownerKind === "course_activity"
    ? prisma.pluginCodingHomeworkSubmissionRequirementSet.findUnique({ where: { activityId: owner.ownerId } })
    : prisma.pluginBankCodingHomeworkSubmissionRequirementSet.findUnique({ where: { bankActivityId: owner.ownerId } });
}

function defaultAssignment() {
  const now = new Date().toISOString();
  return {
    id: null,
    candidateLimit: 5,
    createdAt: now,
    generationInstructions: "",
    languageKey: "c",
    promptMarkdown: "",
    promptPdfAttachmentId: null,
    questionCount: 3,
    retrievedExampleCount: 3,
    settings: {},
    updatedAt: now
  };
}

function toAssignmentRecord(row: AssignmentRow | null) {
  if (!row) {
    return defaultAssignment();
  }

  return {
    id: row.id,
    candidateLimit: row.candidateLimit,
    createdAt: row.createdAt.toISOString(),
    generationInstructions: row.generationInstructions,
    languageKey: row.languageKey,
    promptMarkdown: row.promptMarkdown,
    promptPdfAttachmentId: row.promptPdfAttachmentId,
    questionCount: row.questionCount,
    retrievedExampleCount: row.retrievedExampleCount,
    settings: normalizeObject(row.settings),
    updatedAt: row.updatedAt.toISOString()
  };
}

function toRequirementRecord(row: RequirementSetRow | null) {
  const now = new Date().toISOString();
  const requirements = normalizeRequirements(row?.requirements);
  return {
    id: row?.id ?? null,
    createdAt: row?.createdAt.toISOString() ?? now,
    languageKey: row?.languageKey ?? requirements.languageKey,
    metadata: normalizeObject(row?.metadata),
    requirements,
    sourceAttachmentId: row?.sourceAttachmentId ?? null,
    updatedAt: row?.updatedAt.toISOString() ?? now
  };
}

function toAttachmentRecord(row: AttachmentRow | undefined) {
  if (!row) {
    return null;
  }

  return {
    id: row.id,
    createdAt: row.createdAt.toISOString(),
    kind: row.kind,
    metadata: normalizeObject(row.metadata),
    mimeType: row.mimeType,
    originalName: row.originalName,
    ownerId: row.ownerId,
    ownerKind: row.ownerKind,
    sha256: row.sha256,
    sizeBytes: Number(row.sizeBytes),
    storedName: row.storedName,
    updatedAt: row.updatedAt.toISOString()
  };
}

function normalizeRequirements(value: unknown): CodingHomeworkSubmissionRequirements {
  return codingHomeworkSubmissionRequirementsSchema.parse(value ?? {});
}

function normalizeObject(value: unknown) {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function copiedBankHomeworkSettings(value: unknown) {
  const { submissionPolicy: _submissionPolicy, questionsStageEnabled: _questionsEnabled, submissionsEnabled: _enabled, preparedSnapshotId: _snapshot, referenceMaterialIds: _materials, embeddingConnectionId: _embeddingConnection, embeddingAi: _embeddingAi, questionGenerationAi: _questionAi, ...settings } = normalizeObject(value);
  return { ...settings, submissionsEnabled: false, questionsStageEnabled: false };
}
