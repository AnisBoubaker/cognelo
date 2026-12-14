import { assertActivityIpCanStart, recordActivityIp } from "./activity-ip";
import { activityAssessmentStageAssignment, assertActivitySubmissionStageEnabled } from "./activity-submission-stages";
import { getGradebookEvaluationFlagStates, evaluationFlagRowKey } from "./evaluation-flags";
import { studentTestFeedback } from "./student-test-feedback";
import { escapeCsvCell } from "./csv";
import { getActivityDefinition, getActivityPlugin, getActivityPluginForActivityType } from "@cognelo/activity-sdk";
import { resolveAttemptContinuationHandler, resolvePluginAiFeedbackTeacherReviewHandler, resolvePluginSharedGrading } from "@cognelo/activity-sdk/server";
import { Prisma, prisma } from "@cognelo/db";
import type { CurrentUser, FinalOverrideDecision, FinalOverridePreview, GradingReviewRequest } from "@cognelo/contracts";
import {
  assertCanGradeGroup,
  assertCanManageGroupRoster,
  assertCanReleaseCourseGrades,
  assertCanViewCourse,
  assertCanViewCourseGradebook,
  canManageCourse,
  isAdmin
} from "./authorization";
import { AppError, forbidden, notFound } from "./errors";
import { gradeChallengeTargetForGrade } from "./grade-challenge-targets";
import { assignmentAllowsGradeChallenges, assignmentTimeLimitMinutes, courseActivityHidesAfterAttempts } from "./activity-assignment-policy";
import { getActivityContentAccess } from "./activity-content-access";
import { activityTeamAssignment, activityTeamworkEnabled } from "./activity-teamwork";
import { applyAssignmentExceptions, applyGradebookExceptions, exceptionsForParticipant, loadAssignmentExceptions } from "./activity-assignment-exceptions";
import { recoverExpiredTestAttempts } from "./test-timeout-recovery";
import { getTeacherAttemptAiFeedbackReview, hashAiFeedbackValue, reviseTeacherAttemptAiFeedback } from "./ai-feedback";
import { assertNoRequiredGradingReview, getActivityGradingReviews, getGradebookGradingReviews, gradingReviewRevision, resolveGradebookGradingReviews, requestActivityGradingReview, withdrawActivityGradingReviews } from "./grading-review";

type JsonInput = Prisma.InputJsonValue;
export type ActivityAttemptAssessmentMode = "formative" | "summative";
type ActivityAttemptSource = {
  courseId: string;
  groupId: string;
  activityId: string;
};

type GradebookPluginActivityRecord = {
  id: string;
  bankActivityId?: string | null;
  activityVersionId?: string | null;
  title: string;
  description: string;
  lifecycle: string;
  config?: Record<string, unknown>;
  metadata?: Record<string, unknown>;
  assignment?: {
    id: string;
    availableFrom?: Date | string | null;
    availableUntil?: Date | string | null;
    config?: Record<string, unknown>;
    metadata?: Record<string, unknown>;
    position?: number;
  };
  activityType: {
    key: string;
    name: string;
    description: string;
  };
};

export type StartActivityAttemptInput = ActivityAttemptSource & {
  participantId?: string;
  pluginKey: string;
  pluginVersion: string;
  pluginAttemptRef?: string | null;
  activityConfigFingerprint?: string | null;
  testRevisionId?: string | null;
  metadata?: JsonInput;
  assessmentMode?: ActivityAttemptAssessmentMode;
  now?: Date;
};

export type SubmitActivityAttemptInput = {
  reviewRequired?: GradingReviewRequest;
  attemptId: string;
  pluginAttemptRef?: string | null;
  metadata?: JsonInput;
  now?: Date;
};

export type ActivityAttemptAvailabilityInput = ActivityAttemptSource & {
  participantId?: string;
  now?: Date;
};

export type RecordActivityAttemptGradingResultInput = {
  expectedVersions?: { attemptUpdatedAt: string; gradeUpdatedAt: string | null };
  attemptId: string;
  rawScore: number;
  rawMaxScore: number;
  normalizedScore?: number;
  normalizedMaxScore?: number;
  source: "auto" | "manual" | "override" | "regrade";
  isPass?: boolean | null;
  rawResult?: JsonInput;
  normalizedResult?: JsonInput;
  metadata?: JsonInput;
  reason?: string | null;
  now?: Date;
};

export type DeleteActivitySubmissionInput = {
  attemptId: string;
  reason: string;
  now?: Date;
};

export type OverrideGradebookGradeInput = {
  gradebookItemId: string;
  participantId: string;
  score: number;
  maxScore?: number;
  isPass?: boolean | null;
  reason?: string | null;
  feedbackText?: string | null;
  expectedGradeUpdatedAt?: string | null;
  expectedGradingReviewRevision?: string | null;
  metadata?: JsonInput;
  now?: Date;
};

export type ActivityAttemptRegradeContext = {
  attemptId: string;
  attemptNumber: number;
  lifecycle: string;
  courseId: string;
  groupId: string;
  activityId: string;
  pluginAttemptRef: string | null;
  activityTypeKey: string;
  activity: GradebookPluginActivityRecord;
};

export type DeletedSubmissionAudit = {
  eventId: string;
  attemptId: string | null;
  attemptNumber: number | null;
  lifecycle: string | null;
  submittedAt: string | null;
  gradedAt: string | null;
  deletedAt: string;
  reason: string | null;
  actor: {
    id: string;
    name: string | null;
    email: string;
  } | null;
  pluginKey: string | null;
  pluginAttemptRef: string | null;
  metadata: Record<string, unknown>;
  gradeSnapshot: Record<string, unknown> | null;
};

export async function startActivityAttempt(user: CurrentUser, input: StartActivityAttemptInput, transaction?: Prisma.TransactionClient) {
  return startActivityAttemptInternal(user, input, transaction);
}

async function startActivityAttemptInternal(user: CurrentUser, input: StartActivityAttemptInput, transaction?: Prisma.TransactionClient, completedDeferredSubmission = false) {
  const now = input.now ?? new Date();
  const context = await resolveAssignedActivityAttemptContext(user, input, transaction);
  const assessmentMode = assignmentAssessmentMode(context.groupActivity.metadata);
  if (input.assessmentMode && input.assessmentMode !== assessmentMode) {
    throw new AppError(409, "ATTEMPT_MODE_MISMATCH", "The attempt mode no longer matches the activity assignment mode.");
  }
  const create = async (tx: Prisma.TransactionClient) => {
    // Serialize allowance checks and numbering even when no attempt exists yet.
    await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${JSON.stringify([context.gradebookItem.id, context.participant.id])}, 0))`;
    const resumableAttempt = await findResumableAttempt(context.groupActivity.id, context.participant.id, false, tx);
    if (resumableAttempt) {
      if (!completedDeferredSubmission) await recordActivityIp(tx, context.groupActivity.id, context.participant.id, context.groupActivity.activity.metadata);
      return tx.activityAttempt.update({
        where: { id: resumableAttempt.id },
        data: {
          pluginKey: input.pluginKey,
          pluginVersion: input.pluginVersion,
          pluginAttemptRef: input.pluginAttemptRef ?? resumableAttempt.pluginAttemptRef,
          activityConfigFingerprint: asJsonObject(resumableAttempt.metadata)?.continuation
            ? resumableAttempt.activityConfigFingerprint : input.activityConfigFingerprint ?? resumableAttempt.activityConfigFingerprint,
          testRevisionId: asJsonObject(resumableAttempt.metadata)?.continuation
            ? resumableAttempt.testRevisionId : input.testRevisionId ?? resumableAttempt.testRevisionId,
          metadata: {
            ...(asJsonObject(resumableAttempt.metadata) ?? {}),
            ...attemptInputMetadata(input.metadata)
          } as JsonInput
        }
      });
    }
    if (!completedDeferredSubmission) assertActivityIpCanStart(context.groupActivity.activity.metadata);
    const assessmentStage = getActivityDefinition(context.groupActivity.activity.activityType?.key ?? "")?.submissionStages?.find(stage => stage.assessment);
    if (!completedDeferredSubmission && assessmentStage) await assertActivitySubmissionStageEnabled(context.groupActivity.activity, context.groupActivity, assessmentStage.id);
    await assertAttemptCanStart(context, now, assessmentMode, tx, completedDeferredSubmission);
    const latestAttempt = await tx.activityAttempt.findFirst({
      where: {
        gradebookItemId: context.gradebookItem.id,
        participantId: context.participant.id
      },
      orderBy: { attemptNumber: "desc" },
      select: { attemptNumber: true, id: true, lifecycle: true, metadata: true }
    });

    const attemptNumber = (latestAttempt?.attemptNumber ?? 0) + 1;
    const attempt = await tx.activityAttempt.create({
      data: {
        courseId: context.courseId,
        groupId: input.groupId,
        groupActivityId: context.groupActivity.id,
        activityId: input.activityId,
        gradebookItemId: context.gradebookItem.id,
        participantId: context.participant.id,
        userId: context.participant.userId,
        attemptNumber,
        startedAt: now,
        activityVersionId: context.groupActivity.activity.activityVersionId,
        testRevisionId: input.testRevisionId ?? null,
        activityConfigFingerprint: input.activityConfigFingerprint ?? null,
        pluginKey: input.pluginKey,
        pluginVersion: input.pluginVersion,
        pluginAttemptRef: input.pluginAttemptRef ?? null,
        assessmentMode,
        metadata: {
          ...attemptInputMetadata(input.metadata),
          ...(latestAttempt?.lifecycle === "deleted" && asJsonObject(latestAttempt.metadata)?.replacementAllowed ? { replacementOfAttemptId: latestAttempt.id } : {}),
          knowledgeSkillSnapshot: (context.groupActivity.activity.knowledgeConcepts ?? []).flatMap((link) => {
            const selectedIds = new Set(stringArray(link.selectedSkillIds));
            const selectedTitles = new Set(stringArray(link.selectedSkills));
            const skills = link.selectsAllSkills
              ? link.concept.skillRecords
              : link.concept.skillRecords.filter((skill) => selectedIds.has(skill.id) || selectedTitles.has(skill.title));
            return skills.map((skill) => ({
              conceptId: link.conceptId,
              conceptTitle: link.concept.title,
              skillId: skill.id,
              skillTitle: skill.title
            }));
          }),
          knowledgeMisconceptionSnapshot: (context.groupActivity.activity.knowledgeConcepts ?? []).flatMap((link) => {
            const selectedIds = new Set(stringArray(link.selectedMisconceptionIds));
            const selectedTitles = new Set(stringArray(link.selectedMisconceptions));
            const misconceptions = link.selectsAllSkills
              ? link.concept.misconceptionRecords
              : link.concept.misconceptionRecords.filter((item) => selectedIds.has(item.id) || selectedTitles.has(item.title));
            return misconceptions.map((item) => ({
              conceptId: link.conceptId,
              conceptTitle: link.concept.title,
              misconceptionId: item.id,
              misconceptionTitle: item.title
            }));
          })
        } as JsonInput
      }
    });
    if (!completedDeferredSubmission) await recordActivityIp(tx, context.groupActivity.id, context.participant.id, context.groupActivity.activity.metadata);
    return attempt;
  };
  return transaction ? create(transaction) : prisma.$transaction(create);
}

/** Trusted plugin completion of already-frozen deferred work, including deadline recovery and late team membership.
 * The plugin authorizes/freezes its evidence before calling; core retains enrollment, attempt and release policy.
 * No answering session or timer is started and both lifecycle writes share the caller's transaction.
 */
export async function recordDeferredActivitySubmission(input: {
  userId: string; courseId: string; groupId: string; activityId: string; pluginKey: string;
  pluginVersion: string; pluginAttemptRef: string; submittedAt: string; metadata?: Record<string, unknown>;
}, tx: Prisma.TransactionClient) {
  const now = new Date(input.submittedAt);
  if (!Number.isFinite(now.getTime()) || now.getTime() > Date.now() + 1000) throw new AppError(400, "SUBMISSION_TIME_INVALID", "The saved submission time is invalid.");
  const activity = await tx.activity.findFirst({ where: { id: input.activityId, courseId: input.courseId }, include: { activityType: true } });
  if (!activity || getActivityDefinition(activity.activityType.key)?.assessmentFlow !== "deferred" || getActivityPluginForActivityType(activity.activityType.key)?.key !== input.pluginKey) throw new AppError(409, "DEFERRED_SUBMISSION_UNSUPPORTED", "This activity cannot record a deferred submission.");
  const stored = await tx.user.findUnique({ where: { id: input.userId }, include: { roles: { include: { role: true } } } });
  if (!stored?.isActive) throw forbidden();
  const participant = await tx.courseGroupParticipant.findFirst({ where: { groupId: input.groupId, userId: stored.id, role: "student", group: { courseId: input.courseId } } });
  if (!participant) throw forbidden();
  const user: CurrentUser = { id: stored.id, email: stored.email, name: stored.name, firstName: stored.firstName, lastName: stored.lastName, roles: stored.roles.map(value => value.role.key) as CurrentUser["roles"] };
  await assertCanViewCourse(user, input.courseId);
  const metadata = { ...input.metadata, completedWithoutAnswering: true } as JsonInput;
  const existing = await tx.activityAttempt.findFirst({ where: { activityId: input.activityId, groupId: input.groupId, userId: input.userId, pluginKey: input.pluginKey, pluginAttemptRef: input.pluginAttemptRef, lifecycle: { in: ["submitted", "graded"] } } });
  if (existing) return { id: existing.id };
  const attempt = await startActivityAttemptInternal(user, { ...input, metadata, now }, tx, true);
  await submitActivityAttempt(user, { attemptId: attempt.id, pluginAttemptRef: input.pluginAttemptRef, metadata, now }, tx);
  return { id: attempt.id };
}

export async function getActivityAttemptAvailability(user: CurrentUser, input: ActivityAttemptAvailabilityInput) {
  const context = await resolveAssignedActivityAttemptContext(user, {
    ...input,
    pluginKey: "availability-check",
    pluginVersion: "0"
  });
  const assessmentMode = assignmentAssessmentMode(context.groupActivity.metadata);
  const details = await activityAttemptAvailabilityDetails(context, assessmentMode);
  const resumableAttempt = await findResumableAttempt(context.groupActivity.id, context.participant.id, true);
  if (resumableAttempt) {
    return { ...details, canStart: true as const, reason: null, activeAttemptId: resumableAttempt.id };
  }

  try {
    await assertAttemptCanStart(context, input.now ?? new Date(), assessmentMode);
    return { ...details, canStart: true as const, reason: null };
  } catch (error) {
    if (
      error instanceof AppError &&
      (error.code === "ATTEMPT_LIMIT_REACHED" || error.code === "ATTEMPT_DUE_DATE_PASSED" || error.code === "GRADES_RELEASED")
    ) {
      return { ...details, canStart: false as const, reason: error.code };
    }
    throw error;
  }
}

export function activityAttemptTimeLimitMinutes(value: unknown): number | null {
  const metadata = asJsonObject(value);
  const timeLimitMinutes = metadata?.timeLimitSnapshotMinutes;
  return typeof timeLimitMinutes === "number" && Number.isInteger(timeLimitMinutes) && timeLimitMinutes > 0 && timeLimitMinutes <= 1440
    ? timeLimitMinutes
    : null;
}

async function findResumableAttempt(groupActivityId: string, participantId: string, includeTestAttempts = false, db: Pick<typeof prisma, "activityAttempt"> = prisma) {
  const attempts = await db.activityAttempt.findMany({
    where: { groupActivityId, participantId, lifecycle: "started" },
    orderBy: [{ attemptNumber: "desc" }]
  });
  return attempts.find((attempt) => (
    (includeTestAttempts && attempt.pluginKey === "core:test")
    || activityAttemptTimeLimitMinutes(attempt.metadata) !== null
    || asJsonObject(attempt.metadata)?.continuation
    || asJsonObject(attempt.metadata)?.uploadReserved === true
    || typeof asJsonObject(attempt.metadata)?.assessmentStartedAt === "string"
  )) ?? null;
}

async function activityAttemptAvailabilityDetails(
  context: Awaited<ReturnType<typeof resolveAssignedActivityAttemptContext>>,
  assessmentMode: ActivityAttemptAssessmentMode
) {
  const item = context.gradebookItem;
  if (assessmentMode === "formative") {
    return {
      attemptLimitMode: "unlimited" as const,
      gradesReleased: false,
      maxAttempts: null,
      usedAttempts: null,
      attemptsRemaining: null
    };
  }
  const gradesReleased = item.gradesReleased && !(await getGradebookGradingReviews(item.id, context.participant.id)).length;
  if (item.attemptLimitMode !== "max_attempts" || item.maxAttempts === null) {
    return {
      attemptLimitMode: item.attemptLimitMode,
      gradesReleased,
      maxAttempts: item.maxAttempts,
      usedAttempts: null,
      attemptsRemaining: null
    };
  }

  const usedAttempts = await prisma.activityAttempt.count({
    where: {
      gradebookItemId: item.id,
      participantId: context.participant.id,
      assessmentMode: "summative",
      lifecycle: { not: "deleted" }
    }
  });

  return {
    attemptLimitMode: item.attemptLimitMode,
    gradesReleased,
    maxAttempts: item.maxAttempts,
    usedAttempts,
    attemptsRemaining: Math.max(0, item.maxAttempts - usedAttempts)
  };
}

export async function submitActivityAttempt(user: CurrentUser, input: SubmitActivityAttemptInput, transaction?: Prisma.TransactionClient) {
  const db = transaction ?? prisma;
  const now = input.now ?? new Date();
  const attempt = await db.activityAttempt.findUnique({
    where: { id: input.attemptId },
    include: {
      gradebookItem: true,
      groupActivity: { include: { activity: { select: { id: true, metadata: true, activityType: { select: { key: true } } } } } },
      participant: true
    }
  });

  if (!attempt) {
    throw notFound("Activity attempt");
  }
  await assertCanUseAttempt(user, attempt.courseId, attempt.participant);

  // Retrying a completed submission must not apply a subsequently edited policy.
  if (attempt.lifecycle === "submitted") {
    const { gradebookItem: _item, groupActivity: _assignment, participant: _participant, ...submittedAttempt } = attempt;
    return submittedAttempt;
  }

  if (attempt.lifecycle === "deleted") throw new AppError(409, "SUBMISSION_DELETED", "A deleted attempt cannot be submitted.");

  const exceptions = await loadAssignmentExceptions([attempt.groupActivityId], db);
  const exceptionAssignment = applyAssignmentExceptions(attempt.groupActivity, exceptionsForParticipant(exceptions, attempt.groupActivityId, attempt.participantId));
  const effectiveAssignment = attempt.groupActivity.activity ? await activityAssessmentStageAssignment(attempt.groupActivity.activity, exceptionAssignment) : exceptionAssignment;

  if (attempt.assessmentMode !== "formative" && attempt.gradebookItem.gradesReleased && !asJsonObject(attempt.metadata)?.continuation && !asJsonObject(attempt.metadata)?.replacementOfAttemptId) {
    throw new AppError(400, "GRADES_RELEASED", "No more submissions are allowed after grades have been released.");
  }

  if (attempt.lifecycle === "graded") {
    throw new AppError(400, "ACTIVITY_ATTEMPT_ALREADY_GRADED", "This attempt has already been graded.");
  }

  const stageMetadata = asJsonObject(effectiveAssignment.metadata);
  const due = stageMetadata?.submissionAssessmentStage
    ? typeof stageMetadata.submissionStageDeadline === "string" ? new Date(stageMetadata.submissionStageDeadline) : null
    : effectiveAssignment.availableUntil;
  const lateness = computeAttemptLateness(due, attempt.gradebookItem.lateGracePeriodMinutes, now);
  const durationSeconds = Math.max(0, Math.round((now.getTime() - attempt.startedAt.getTime()) / 1000));

  const write = async (tx: Prisma.TransactionClient) => {
    const submitted = await tx.activityAttempt.update({
      where: { id: attempt.id },
      data: {
        lifecycle: "submitted",
        submittedAt: now,
        durationSeconds,
        isLate: lateness.isLate,
        lateBySeconds: lateness.lateBySeconds,
        pluginAttemptRef: input.pluginAttemptRef ?? attempt.pluginAttemptRef,
        metadata: {
          ...(asJsonObject(attempt.metadata) ?? {}),
          ...attemptInputMetadata(input.metadata),
          // Preserve the original attempt/manifest; record final timing separately.
          submittedTimeLimitMinutes: assignmentTimeLimitMinutes(effectiveAssignment.metadata),
          submittedAvailableUntil: effectiveAssignment.availableUntil?.toISOString() ?? null,
          ...(stageMetadata?.submissionAssessmentStage ? { submittedStageDeadline: due?.toISOString() ?? null, submittedStageId: stageMetadata.submissionAssessmentStage } : {})
        } as JsonInput
      }
    });
    if (input.reviewRequired) await requestActivityGradingReview(user, { attemptId: attempt.id, review: input.reviewRequired }, tx);
    return submitted;
  };
  return transaction ? write(transaction) : prisma.$transaction(write);
}

export async function recordActivityAttemptGradingResult(user: CurrentUser, input: RecordActivityAttemptGradingResultInput, transaction?: Prisma.TransactionClient, synchronizeShared = true) {
  const now = input.now ?? new Date();
  const attempt = await (transaction ?? prisma).activityAttempt.findUnique({
    where: { id: input.attemptId },
    include: {
      participant: true,
      gradebookItem: true
    }
  });

  if (!attempt) {
    throw notFound("Activity attempt");
  }
  await assertCanUseAttempt(user, attempt.courseId, attempt.participant);
  if (attempt.assessmentMode === "formative") {
    throw new AppError(409, "FORMATIVE_ATTEMPT_NOT_GRADEABLE", "Formative attempts cannot contribute to a grade.");
  }

  if (attempt.lifecycle === "started" || attempt.lifecycle === "deleted") {
    throw new AppError(409, "SUBMISSION_NOT_COMPLETED", "Submit the attempt before grading it.");
  }

  const exceptions = await loadAssignmentExceptions([attempt.groupActivityId], transaction);
  const overrides = exceptionsForParticipant(exceptions, attempt.groupActivityId, attempt.participantId);
  const effectiveAttempt = { ...attempt, gradebookItem: applyGradebookExceptions(attempt.gradebookItem, overrides) };

  const record = async (tx: Prisma.TransactionClient) => {
    await tx.$queryRaw`SELECT id FROM "ActivityAttempt" WHERE id=${attempt.id} FOR UPDATE`;
    await assertNoRequiredGradingReview(attempt.id, tx);
    if (input.expectedVersions) {
      await tx.$queryRaw`SELECT id FROM "Grade" WHERE "gradebookItemId"=${attempt.gradebookItemId} AND "participantId"=${attempt.participantId} FOR UPDATE`;
    }
    const previousGrade = await tx.grade.findUnique({
      where: {
        gradebookItemId_participantId: {
          gradebookItemId: attempt.gradebookItemId,
          participantId: attempt.participantId
        }
      },
      include: { selectedAttempt: { select: { assessmentMode: true } } }
    });
    if (input.expectedVersions) {
      const current = await tx.activityAttempt.findUniqueOrThrow({ where: { id: attempt.id }, select: { updatedAt: true } });
      if (current.updatedAt.toISOString() !== input.expectedVersions.attemptUpdatedAt ||
          (previousGrade?.updatedAt.toISOString() ?? null) !== input.expectedVersions.gradeUpdatedAt) {
        throw new AppError(409, "GRADING_CONFLICT", "The submission or grade changed during grading. Refresh and retry.");
      }
    }
    const eventCandidates = await recordedGradeCandidates(tx, attempt.gradebookItemId, attempt.participantId);
    const normalizedResult = asJsonObject(input.normalizedResult) ?? {};
    const attemptTeacherFeedback = readAttemptTeacherFeedback(attempt.metadata);
    const gradingInput = attemptTeacherFeedback && !asJsonObject(normalizedResult.studentFeedback)
      ? {
          ...input,
          normalizedResult: {
            ...normalizedResult,
            studentFeedback: attemptTeacherFeedback
          } as JsonInput
        }
      : input;
    const gradedCandidate = buildGradedAttemptCandidate({
      ...gradingInput,
      ...(overrides.gradebookSettings?.pointsPossible !== undefined ? { normalizedMaxScore: undefined, normalizedScore: undefined } : {}),
      ...(overrides.gradebookSettings?.gradingMode !== undefined ? { isPass: undefined } : {})
    }, effectiveAttempt);
    const selectedGrade = selectGradebookGrade({
      gradebookItem: effectiveAttempt.gradebookItem,
      candidates: [
        ...eventCandidates,
        ...(eventCandidates.length === 0 && previousGrade?.isActive && previousGrade?.selectedAttemptId && previousGrade.selectedAttempt?.assessmentMode !== "formative"
          ? [gradeCandidateFromCurrentGrade(previousGrade)]
          : []),
        gradedCandidate
      ]
    });

    const grade = await tx.grade.upsert({
      where: {
        gradebookItemId_participantId: {
          gradebookItemId: attempt.gradebookItemId,
          participantId: attempt.participantId
        }
      },
      update: {
        selectedAttemptId: selectedGrade.attemptId,
        rawScore: selectedGrade.rawScore,
        rawMaxScore: selectedGrade.rawMaxScore,
        normalizedScore: selectedGrade.normalizedScore,
        normalizedMaxScore: selectedGrade.normalizedMaxScore,
        isPass: selectedGrade.isPass,
        latePenaltyApplied: selectedGrade.latePenaltyApplied,
        latePenaltyPercent: selectedGrade.latePenaltyPercent,
        gradedByUserId: user.id,
        gradedAt: now,
        source: input.source,
        isActive: true,
        rawResult: (input.rawResult ?? {}) as JsonInput,
        normalizedResult: selectedGrade.normalizedResult as JsonInput,
        metadata: (input.metadata ?? {}) as JsonInput
      },
      create: {
        gradebookItemId: attempt.gradebookItemId,
        participantId: attempt.participantId,
        userId: attempt.userId,
        selectedAttemptId: selectedGrade.attemptId,
        rawScore: selectedGrade.rawScore,
        rawMaxScore: selectedGrade.rawMaxScore,
        normalizedScore: selectedGrade.normalizedScore,
        normalizedMaxScore: selectedGrade.normalizedMaxScore,
        isPass: selectedGrade.isPass,
        latePenaltyApplied: selectedGrade.latePenaltyApplied,
        latePenaltyPercent: selectedGrade.latePenaltyPercent,
        gradedByUserId: user.id,
        gradedAt: now,
        source: input.source,
        isActive: true,
        rawResult: (input.rawResult ?? {}) as JsonInput,
        normalizedResult: selectedGrade.normalizedResult as JsonInput,
        metadata: (input.metadata ?? {}) as JsonInput
      }
    });
    const gradedAttempt = await tx.activityAttempt.update({
      where: { id: attempt.id, ...(attempt.updatedAt ? { updatedAt: attempt.updatedAt } : {}) },
      data: {
        lifecycle: "graded",
        submittedAt: attempt.submittedAt ?? now,
        gradedAt: now
      }
    });

    await tx.gradeEvent.create({
      data: {
        gradeId: grade.id,
        gradebookItemId: attempt.gradebookItemId,
        participantId: attempt.participantId,
        attemptId: attempt.id,
        actorUserId: user.id,
        eventType: gradeEventTypeForSource(input.source, Boolean(previousGrade)),
        previousValue: previousGrade ? (gradeSnapshot(previousGrade) as JsonInput) : undefined,
        nextValue: gradedAttemptSnapshot(gradedCandidate) as JsonInput,
        reason: input.reason ?? null,
        metadata: {
          ...attemptInputMetadata(input.metadata),
          selectedGrade: gradeSnapshot(grade)
        } as JsonInput,
        createdAt: now
      }
    });

    if (synchronizeShared && resolvePluginSharedGrading(attempt.pluginKey)) await synchronizeActivitySharedGrading(user, attempt.courseId, attempt.id, tx);
    return { attempt: gradedAttempt, grade };
  };
  return transaction ? record(transaction) : prisma.$transaction(record);
}

function sharedFeedbackHash(feedback: Record<string, unknown>) {
  const { feedbackHash: _hash, ...content } = feedback;
  return hashAiFeedbackValue(content);
}

/** Related grade updates stay capability-scoped and atomic with their originating grade. */
export async function synchronizeActivitySharedGrading(user: CurrentUser, courseId: string, attemptId: string, tx: Prisma.TransactionClient,
  teacherFeedback?: Record<string, unknown>) {
  const attempt = await tx.activityAttempt.findFirst({ where: { id: attemptId, courseId } });
  if (!attempt?.pluginAttemptRef) return;
  const service = resolvePluginSharedGrading(attempt.pluginKey);
  if (!service) return;
  await assertCanGradeGroup(user, courseId, attempt.groupId);
  const ownGrade = await tx.grade.findUnique({ where: { gradebookItemId_participantId: { gradebookItemId: attempt.gradebookItemId, participantId: attempt.participantId } } });
  if (!teacherFeedback && (ownGrade?.selectedAttemptId !== attemptId || ["manual", "override"].includes(ownGrade.source))) return;
  if (teacherFeedback) {
    const latest = await tx.activityAttempt.findFirst({ where: { groupActivityId: attempt.groupActivityId, participantId: attempt.participantId,
      assessmentMode: "summative", lifecycle: { not: "deleted" } }, orderBy: { attemptNumber: "desc" }, select: { id: true } });
    if (latest?.id !== attemptId || !["submitted", "graded"].includes(attempt.lifecycle)) {
      throw new AppError(409, "SHARED_REVIEW_CHANGED", "Open the latest submitted attempt before editing the shared rubric.");
    }
  }
  const feedback = teacherFeedback ?? asJsonObject(asJsonObject(ownGrade?.normalizedResult)?.studentFeedback);
  if (!feedback) return;
  const peers = await service.synchronize({ activityId: attempt.activityId, groupId: attempt.groupId, pluginAttemptRef: attempt.pluginAttemptRef, feedback,
    ...(teacherFeedback && { teacherReview: true }),
    transaction: { query: (query, ...values) => tx.$queryRaw(query, ...values), execute: (query, ...values) => tx.$executeRaw(query, ...values) } });
  if (teacherFeedback && !peers.some(target => target.attemptId === attemptId)) {
    throw new AppError(409, "SHARED_REVIEW_CHANGED", "The shared hand-in changed. Reopen the review before saving.");
  }
  let originatingFeedback = teacherFeedback;
  for (const target of peers) {
    if (target.attemptId === attemptId) {
      const own = service.mergeFeedback(feedback, target.component, target.revision, target.policyHash);
      if (teacherFeedback) originatingFeedback = own.feedback;
      else if (ownGrade) {
        own.feedback.feedbackHash = sharedFeedbackHash(own.feedback);
        await tx.grade.update({ where: { id: ownGrade.id }, data: { normalizedResult: { ...asJsonObject(ownGrade.normalizedResult), studentFeedback: own.feedback } as JsonInput } });
      }
      continue;
    }
    const peer = await tx.activityAttempt.findFirst({ where: { id: target.attemptId, courseId, groupId: attempt.groupId, activityId: attempt.activityId,
      assessmentMode: "summative", lifecycle: { in: ["submitted", "graded"] }, pluginKey: attempt.pluginKey } });
    if (!peer) continue;
    const latest = await tx.activityAttempt.findFirst({ where: { groupActivityId: peer.groupActivityId, participantId: peer.participantId,
      assessmentMode: "summative", lifecycle: { not: "deleted" } }, orderBy: { attemptNumber: "desc" }, select: { id: true } });
    if (latest?.id !== peer.id) continue;
    const grade = await tx.grade.findUnique({ where: { gradebookItemId_participantId: { gradebookItemId: peer.gradebookItemId, participantId: peer.participantId } } });
    const preserve = grade?.isActive && ["manual", "override"].includes(grade.source);
    const peerReview = teacherFeedback ? await getTeacherAttemptAiFeedbackReview(user, courseId, peer.id, tx) : undefined;
    const previous = peerReview ? peerReview.feedback ?? target.draftFeedback
      : grade && (grade.selectedAttemptId === peer.id || preserve && grade.selectedAttemptId === null) ? asJsonObject(asJsonObject(grade.normalizedResult)?.studentFeedback) : null;
    if (!previous) continue;
    const merged = service.mergeFeedback(previous, target.component, target.revision, target.policyHash);
    if (peerReview) {
      const expectedHash = peerReview.feedback
        ? typeof peerReview.feedback.feedbackHash === "string" ? peerReview.feedback.feedbackHash : hashAiFeedbackValue(peerReview.feedback)
        : null;
      const revised = await reviseTeacherAttemptAiFeedback(user, courseId, peer.id, merged.feedback, expectedHash, tx);
      merged.feedback = revised.feedback;
      if (revised.hasFinalOverride || peerReview.gradingReviews.length > 0) continue;
      const result = merged.gradingResult;
      if (result && !grade?.isActive && result.metadata?.gradingComplete === false) continue;
      if (grade?.isActive && grade.selectedAttemptId === peer.id && result?.rawScore === grade.rawScore &&
          result.rawMaxScore === grade.rawMaxScore && Object.entries(result.metadata ?? {}).every(([key, value]) =>
            hashAiFeedbackValue(asJsonObject(grade.normalizedResult)?.[key]) === hashAiFeedbackValue(value))) continue;
    } else merged.feedback.feedbackHash = sharedFeedbackHash(merged.feedback);
    if (!merged.gradingResult) continue;
    if (preserve) {
      const nextResult = { ...asJsonObject(grade.normalizedResult), studentFeedback: merged.feedback } as JsonInput;
      await tx.grade.update({ where: { id: grade.id, updatedAt: grade.updatedAt }, data: { normalizedResult: nextResult } });
      await tx.gradeEvent.create({ data: { gradeId: grade.id, gradebookItemId: peer.gradebookItemId, participantId: peer.participantId,
        attemptId: peer.id, actorUserId: user.id, eventType: "ai_feedback_recorded", reason: "Shared submission rubric updated; individual grade retained",
        previousValue: { normalizedResult: grade.normalizedResult }, nextValue: { normalizedResult: nextResult }, metadata: { sharedGradingOriginAttemptId: attemptId } } });
      continue;
    }
    await recordActivityAttemptGradingResult(user, { attemptId: peer.id,
      rawScore: merged.gradingResult.rawScore, rawMaxScore: merged.gradingResult.rawMaxScore,
      source: "regrade", reason: "Shared submission rubric updated",
      normalizedResult: { ...asJsonObject(grade?.normalizedResult), ...merged.gradingResult.metadata, studentFeedback: merged.feedback } as JsonInput,
      rawResult: { feedback: merged.feedback } as JsonInput, metadata: { ...asJsonObject(grade?.metadata), sharedGradingOriginAttemptId: attemptId } as JsonInput
    }, tx, false);
  }
  return originatingFeedback;
}

export async function reopenActivitySubmission(user: CurrentUser, courseId: string, attemptId: string) {
  await assertCanViewCourseGradebook(user, courseId);
  const scopedAttempt = await prisma.activityAttempt.findFirst({ where: { id: attemptId, courseId } });
  if (!scopedAttempt) throw notFound("Activity attempt");
  await assertCanGradeGroup(user, courseId, scopedAttempt.groupId);

  try {
    return await prisma.$transaction(async (tx) => {
      const attempt = await tx.activityAttempt.findUnique({
        where: { id: attemptId },
        include: { gradebookItem: true, groupActivity: true, activity: { include: { activityType: true } }, testItemAttempts: true }
      });
      if (!attempt || !attempt.submittedAt || !["submitted", "graded"].includes(attempt.lifecycle)) {
        throw new AppError(409, "SUBMISSION_NOT_COMPLETED", "Only a submitted attempt can be reopened.");
      }
      const latest = await tx.activityAttempt.findFirst({
        where: { groupActivityId: attempt.groupActivityId, participantId: attempt.participantId, lifecycle: { not: "deleted" } },
        orderBy: { attemptNumber: "desc" },
        select: { id: true }
      });
      if (latest?.id !== attempt.id) {
        throw new AppError(409, "SUBMISSION_NOT_LATEST", "Only the latest attempt can be reopened. A newer attempt already exists.");
      }
      if (assignmentAssessmentMode(attempt.groupActivity.metadata) !== attempt.assessmentMode) {
        throw new AppError(409, "ATTEMPT_MODE_MISMATCH", "The attempt mode no longer matches the activity assignment mode.");
      }
      await tx.$queryRaw`SELECT id FROM "ActivityAttempt" WHERE id=${attempt.id} FOR UPDATE`;
      await withdrawActivityGradingReviews(tx, { attemptId: attempt.id, courseId, userId: user.id });
      const metadata = { ...(asJsonObject(attempt.metadata) ?? {}) };
      const now = new Date();
      let restored: { responseState?: Record<string, unknown>; audit?: Record<string, unknown> } = {};
      if (attempt.pluginKey === "core:test") {
        const claim = await tx.testSubmissionClaim.findUnique({ where: { parentAttemptId: attempt.id } });
        if (claim?.status === "processing") {
          throw new AppError(409, "SUBMISSION_PROCESSING", "Wait for submission processing to finish before reopening it.");
        }
        for (const item of attempt.testItemAttempts) {
          await tx.testItemAttempt.update({
            where: { id: item.id },
            data: {
              lifecycle: "started", submittedAt: null, gradedAt: null,
              rawScore: null, rawMaxScore: null, normalizedScore: null, normalizedMaxScore: null,
              pluginAttemptRef: null, feedback: {}, result: { state: asJsonObject(asJsonObject(item.result)?.state) ?? {} } as JsonInput
            }
          });
        }
        await tx.testSubmissionClaim.deleteMany({ where: { parentAttemptId: attempt.id } });
      } else {
        const handler = resolveAttemptContinuationHandler(attempt.activity.activityType.key);
        if (!handler) throw new AppError(409, "SUBMISSION_REOPEN_UNSUPPORTED", "This activity does not support reopening submissions.");
        restored = await handler({
          activityId: attempt.activityId, userId: attempt.userId, pluginAttemptRef: attempt.pluginAttemptRef, metadata,
          transaction: {
            query: (query, ...values) => tx.$queryRaw(query, ...values),
            execute: (query, ...values) => tx.$executeRaw(query, ...values)
          }
        });
        const responseState = restored.responseState ?? asJsonObject(metadata.savedResponse);
        if (responseState) {
          await tx.activityResponseDraft.upsert({
            where: { groupActivityId_participantId: { groupActivityId: attempt.groupActivityId, participantId: attempt.participantId } },
            create: { groupActivityId: attempt.groupActivityId, participantId: attempt.participantId, state: responseState as JsonInput },
            update: { state: responseState as JsonInput }
          });
        }
      }
      // Submission evidence is archived in the event before clearing completion state.
      delete metadata.submittedTimeLimitMinutes;
      delete metadata.submittedAvailableUntil;
      delete metadata.submittedStageDeadline;
      delete metadata.submittedStageId;
      delete metadata.teacherFeedback;
      delete metadata.timedOut;
      delete metadata.savedResponse;
      metadata.continuation = { reopenedAt: now.toISOString(), reopenedByUserId: user.id };
      const reopened = await tx.activityAttempt.update({
        where: { id: attempt.id },
        data: { lifecycle: "started", submittedAt: null, gradedAt: null, durationSeconds: null, isLate: false, lateBySeconds: null, metadata: metadata as JsonInput }
      });
      const previousGrade = await tx.grade.findUnique({
        where: { gradebookItemId_participantId: { gradebookItemId: attempt.gradebookItemId, participantId: attempt.participantId } }
      });
      const events = await tx.gradeEvent.findMany({
        where: {
          gradebookItemId: attempt.gradebookItemId, participantId: attempt.participantId,
          attempt: { assessmentMode: "summative", lifecycle: { in: ["submitted", "graded"] } }
        },
        orderBy: { createdAt: "asc" }
      });
      const exceptions = await loadAssignmentExceptions([attempt.groupActivityId], tx);
      const item = applyGradebookExceptions(attempt.gradebookItem, exceptionsForParticipant(exceptions, attempt.groupActivityId, attempt.participantId));
      const candidates = gradeCandidatesFromEvents(events);
      const selected = candidates.length ? selectGradebookGrade({ gradebookItem: item, candidates }) : null;
      let grade = previousGrade;
      if (previousGrade && attempt.assessmentMode === "summative") {
        grade = await tx.grade.update({
          where: { id: previousGrade.id },
          data: selected ? {
            selectedAttemptId: selected.attemptId, rawScore: selected.rawScore, rawMaxScore: selected.rawMaxScore,
            normalizedScore: selected.normalizedScore, normalizedMaxScore: selected.normalizedMaxScore,
            isPass: selected.isPass, latePenaltyApplied: selected.latePenaltyApplied, latePenaltyPercent: selected.latePenaltyPercent,
            normalizedResult: selected.normalizedResult as JsonInput, rawResult: {}, metadata: {},
            source: "auto", isActive: true, gradedAt: now, gradedByUserId: user.id
          } : { isActive: false }
        });
      }
      await tx.gradeEvent.create({
        data: {
          gradeId: grade?.id, gradebookItemId: attempt.gradebookItemId, participantId: attempt.participantId,
          attemptId: attempt.id, actorUserId: user.id, eventType: "submission_reopened",
          previousValue: {
            attempt: activityAttemptSnapshot(attempt), grade: previousGrade ? gradeSnapshot(previousGrade) : null,
            testItems: JSON.parse(JSON.stringify(attempt.testItemAttempts)), plugin: restored.audit ?? {}
          } as JsonInput,
          nextValue: { attempt: activityAttemptSnapshot(reopened), grade: grade ? gradeSnapshot(grade) : null } as JsonInput,
          createdAt: now
        }
      });
      return { attempt: reopened };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError &&
      (error.code === "P2034" || (error.code === "P2010" && error.meta?.code === "40001"))) {
      throw new AppError(409, "SUBMISSION_CHANGED", "The attempt changed. Refresh the results and try again.");
    }
    throw error;
  }
}

export async function deleteActivitySubmission(user: CurrentUser, courseId: string, input: DeleteActivitySubmissionInput, internal: {
  allowStartedReplacement?: boolean; transaction?: Prisma.TransactionClient;
  /** Only core's authorized membership mutation supplies this; never accepted from an HTTP body. */
  membershipChange?: { groupId: string; participantIds: string[] };
} = {}) {
  if (!internal.membershipChange) await assertCanViewCourseGradebook(user, courseId);
  const reason = input.reason.trim();
  if (!reason) {
    throw new AppError(400, "SUBMISSION_DELETE_REASON_REQUIRED", "A deletion reason is required.");
  }

  const now = input.now ?? new Date();
  const attempt = await (internal.membershipChange ? internal.transaction ?? prisma : prisma).activityAttempt.findFirst({
    where: { id: input.attemptId, courseId },
    include: {
      participant: true,
      gradebookItem: true
    }
  });

  if (!attempt) {
    throw notFound("Activity attempt");
  }
  if (internal.membershipChange) {
    if (!internal.transaction || internal.membershipChange.groupId !== attempt.groupId || !internal.membershipChange.participantIds.includes(attempt.participantId)) throw forbidden();
    if (attempt.userId !== user.id) await assertCanManageGroupRoster(user, courseId, attempt.groupId);
  } else await assertCanGradeGroup(user, courseId, attempt.groupId);
  if (!internal.allowStartedReplacement && asJsonObject(attempt.metadata)?.teamwork) throw new AppError(409, "TEAM_SUBMISSION_MANAGEMENT_REQUIRED", "Use Reset student challenges or Cancel submission in the activity to manage this team hand-in.");
  if (attempt.lifecycle === "deleted") {
    throw new AppError(400, "SUBMISSION_ALREADY_DELETED", "This submission has already been deleted.");
  }
  if (attempt.lifecycle !== "submitted" && attempt.lifecycle !== "graded" && !(internal.allowStartedReplacement && attempt.lifecycle === "started")) {
    throw new AppError(409, "SUBMISSION_NOT_SUBMITTED", "Only a submitted attempt can be deleted. Refresh the results and try again.");
  }

  const exceptions = await loadAssignmentExceptions([attempt.groupActivityId]);
  const effectiveItem = applyGradebookExceptions(attempt.gradebookItem, exceptionsForParticipant(exceptions, attempt.groupActivityId, attempt.participantId));

  const apply = async (tx: Prisma.TransactionClient) => {
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${JSON.stringify([attempt.gradebookItemId, attempt.participantId])}, 0))`;
    const previousGrade = await tx.grade.findUnique({
      where: {
        gradebookItemId_participantId: {
          gradebookItemId: attempt.gradebookItemId,
          participantId: attempt.participantId
        }
      }
    });
    const previousEvents = await tx.gradeEvent.findMany({
      where: {
        gradebookItemId: attempt.gradebookItemId,
        participantId: attempt.participantId,
        attemptId: { not: null },
        attempt: { assessmentMode: "summative", lifecycle: { in: ["submitted", "graded"] } },
        eventType: { not: "submission_deleted" }
      },
      orderBy: [{ createdAt: "asc" }]
    });
    const remainingCandidates = gradeCandidatesFromEvents(previousEvents.filter((event) => event.attemptId !== attempt.id));
    const selectedGrade = remainingCandidates.length
      ? selectGradebookGrade({
          gradebookItem: effectiveItem,
          candidates: remainingCandidates
        })
      : null;
    const gradeSnapshotBeforeDelete = previousGrade ? gradeSnapshot(previousGrade) : null;
    const attemptSnapshot = activityAttemptSnapshot(attempt);

    const deletedAttempt = await tx.activityAttempt.update({
      where: { id: attempt.id },
      data: {
        lifecycle: "deleted",
        metadata: {
          ...(asJsonObject(attempt.metadata) ?? {}),
          ...(internal.allowStartedReplacement ? { replacementAllowed: true } : {}),
          deletion: {
            deletedAt: now.toISOString(),
            deletedByUserId: user.id,
            reason
          }
        } as JsonInput
      }
    });

    let grade = previousGrade;
    const shouldReplacePreviousGrade =
      previousGrade &&
      (previousGrade.source !== "override" || internal.allowStartedReplacement) &&
      (previousGrade.selectedAttemptId === attempt.id || previousGrade.selectedAttemptId === null || !remainingCandidates.length);
    if (shouldReplacePreviousGrade) {
      if (selectedGrade) {
        grade = await tx.grade.update({
          where: { id: previousGrade.id },
          data: {
            selectedAttemptId: selectedGrade.attemptId,
            rawScore: selectedGrade.rawScore,
            rawMaxScore: selectedGrade.rawMaxScore,
            normalizedScore: selectedGrade.normalizedScore,
            normalizedMaxScore: selectedGrade.normalizedMaxScore,
            isPass: selectedGrade.isPass,
            latePenaltyApplied: selectedGrade.latePenaltyApplied,
            latePenaltyPercent: selectedGrade.latePenaltyPercent,
            gradedByUserId: user.id,
            gradedAt: now,
            source: "manual",
            normalizedResult: selectedGrade.normalizedResult as JsonInput,
            metadata: {
              ...(asJsonObject(previousGrade.metadata) ?? {}),
              selectedAfterSubmissionDeletion: true
            } as JsonInput
          }
        });
      } else {
        await tx.grade.delete({ where: { id: previousGrade.id } });
        grade = null;
      }
    }

    await tx.gradeEvent.create({
      data: {
        gradeId: grade?.id ?? null,
        gradebookItemId: attempt.gradebookItemId,
        participantId: attempt.participantId,
        attemptId: attempt.id,
        actorUserId: user.id,
        eventType: "submission_deleted",
        previousValue: {
          attempt: attemptSnapshot,
          grade: gradeSnapshotBeforeDelete
        } as JsonInput,
        nextValue: {
          attempt: activityAttemptSnapshot(deletedAttempt),
          restoredGrade: grade ? gradeSnapshot(grade) : null
        } as JsonInput,
        reason,
        metadata: {
          deletedSubmission: attemptSnapshot
        } as JsonInput,
        createdAt: now
      }
    });

    return { attempt: deletedAttempt, grade };
  };
  return internal.transaction ? apply(internal.transaction) : prisma.$transaction(apply);
}

async function recordedGradeCandidates(tx: Prisma.TransactionClient, gradebookItemId: string, participantId: string) {
  const events = await tx.gradeEvent.findMany({ where: { gradebookItemId, participantId, attemptId: { not: null },
    attempt: { assessmentMode: "summative", lifecycle: { in: ["submitted", "graded"] } } }, orderBy: { createdAt: "asc" } });
  return gradeCandidatesFromEvents(events);
}

type OverrideTarget = { gradebookItemId: string; participantId: string };

async function finalOverrideState(user: CurrentUser, courseId: string, target: OverrideTarget, tx: Prisma.TransactionClient) {
  await assertCanViewCourseGradebook(user, courseId);
  const item = await tx.gradebookItem.findFirst({ where: { id: target.gradebookItemId, courseId,
    group: { participants: { some: { id: target.participantId, role: "student" } } } },
    include: { groupActivity: true, activity: { include: { activityType: true } } } });
  if (!item) throw notFound("Gradebook item");
  await assertCanGradeGroup(user, courseId, item.groupId);
  const calculate = resolvePluginAiFeedbackTeacherReviewHandler(item.activity.activityType.key)?.calculateFinalGrade;
  if (!calculate || assignmentAssessmentMode(item.groupActivity.metadata) !== "summative") throw notFound("Final grade override");
  const grade = await tx.grade.findUnique({ where: { gradebookItemId_participantId: target } });
  if (!grade?.isActive || grade.selectedAttemptId !== null || !["manual", "override"].includes(grade.source)) {
    throw new AppError(409, "FINAL_OVERRIDE_CHANGED", "There is no longer an individual final grade override. Refresh the results.");
  }
  const [attempt, earlierAttempt] = await tx.activityAttempt.findMany({ where: { ...target, assessmentMode: "summative", lifecycle: { in: ["submitted", "graded"] } },
    orderBy: [{ attemptNumber: "desc" }, { id: "desc" }], take: 2, select: {
      id: true, pluginAttemptRef: true, attemptNumber: true, updatedAt: true, metadata: true, isLate: true, lateBySeconds: true
    } });
  const reviews = await getGradebookGradingReviews(item.id, target.participantId, tx);
  const reviewRevision = gradingReviewRevision(reviews);
  const effective = applyGradebookExceptions(item, exceptionsForParticipant(await loadAssignmentExceptions([item.groupActivityId], tx), item.groupActivityId, target.participantId));
  const gradeFeedback = asJsonObject(asJsonObject(grade.normalizedResult)?.studentFeedback);
  const attemptFeedback = readAttemptTeacherFeedback(attempt?.metadata);
  let savedFeedback = gradeFeedback ?? attemptFeedback;
  // A manual grade can carry feedback from an older hand-in. Confirm ownership before reusing it.
  if (earlierAttempt && gradeFeedback && (!gradeFeedback.feedbackRef || gradeFeedback.feedbackRef !== attemptFeedback?.feedbackRef)) {
    const reference = gradeFeedback.feedbackRef;
    const matchingEvent = typeof reference === "string" && await tx.gradeEvent.findFirst({
      where: { ...target, attemptId: attempt.id, OR: [
        { metadata: { path: ["feedbackRef"], equals: reference } },
        { nextValue: { path: ["normalizedResult", "studentFeedback", "feedbackRef"], equals: reference } }
      ] }, select: { id: true }
    });
    if (!matchingEvent) savedFeedback = null;
  }
  const calculation = !reviews.length && attempt?.pluginAttemptRef ? await calculate({ activityId: item.activityId,
    attemptId: attempt.id, pluginAttemptRef: attempt.pluginAttemptRef, feedback: savedFeedback ?? {},
    transaction: { query: (query, ...args) => tx.$queryRaw(query, ...args) } }) : null;
  let calculatedScore: number | null = null;
  let calculatedMax = effective.pointsPossible;
  if (calculation && attempt) {
    const { rawScore, rawMaxScore, isPass } = calculation.gradingResult;
    const candidate = buildGradedAttemptCandidate({ rawScore, rawMaxScore, isPass, attemptId: attempt.id, source: "regrade" }, { ...attempt, gradebookItem: effective });
    const selected = selectGradebookGrade({ gradebookItem: effective, candidates: [...await recordedGradeCandidates(tx, item.id, target.participantId), candidate] });
    calculatedScore = selected.normalizedScore;
    calculatedMax = selected.normalizedMaxScore;
  }
  const preview: FinalOverridePreview = { score: grade.normalizedScore, maxScore: grade.normalizedMaxScore,
    calculatedScore, calculatedMax, reviewRequired: reviews.length > 0,
    version: hashAiFeedbackValue([grade.id, grade.updatedAt.toISOString(), attempt?.id, attempt?.updatedAt.toISOString(), reviewRevision, calculation, calculatedScore, calculatedMax]) };
  return { grade, attempt, calculation, preview, reviewRevision };
}

export function previewFinalOverride(user: CurrentUser, courseId: string, target: OverrideTarget) {
  return prisma.$transaction(async tx => (await finalOverrideState(user, courseId, target, tx)).preview, { isolationLevel: "RepeatableRead" });
}

export async function changeFinalOverride(user: CurrentUser, courseId: string, target: OverrideTarget, decision: FinalOverrideDecision) {
  try {
    return await prisma.$transaction(async tx => {
      const { grade, attempt, calculation, preview, reviewRevision } = await finalOverrideState(user, courseId, target, tx);
      if (decision.version !== preview.version) throw gradeEditConflict();
      if (decision.mode === "override") {
        const updated = await overrideGradebookGrade(user, courseId, { ...target, score: decision.score, maxScore: preview.maxScore,
          expectedGradeUpdatedAt: grade.updatedAt.toISOString(), expectedGradingReviewRevision: reviewRevision, reason: "Teacher changed individual final grade override" }, tx);
        return { score: updated.normalizedScore, source: updated.source, updatedAt: updated.updatedAt.toISOString() };
      }
      if (!calculation || !attempt || preview.calculatedScore === null) throw new AppError(409, "CALCULATED_GRADE_UNAVAILABLE", "A complete, reviewed calculation is required to restore this grade.");
      const revised = await reviseTeacherAttemptAiFeedback(user, courseId, attempt.id, calculation.feedback, undefined, tx);
      const result = calculation.gradingResult;
      const { grade: restored } = await recordActivityAttemptGradingResult(user, {
        attemptId: attempt.id, source: "regrade", rawScore: result.rawScore, rawMaxScore: result.rawMaxScore, isPass: result.isPass,
        rawResult: { feedback: revised.feedback } as JsonInput,
        normalizedResult: { ...result.metadata, studentFeedback: revised.feedback } as JsonInput, reason: "Teacher restored calculated final grade"
      }, tx, false);
      if (restored.normalizedScore !== preview.calculatedScore || restored.normalizedMaxScore !== preview.calculatedMax) throw gradeEditConflict();
      return { score: restored.normalizedScore, source: restored.source, updatedAt: restored.updatedAt.toISOString() };
    }, { isolationLevel: "Serializable" });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && (error.code === "P2034" || (error.code === "P2010" && error.meta?.code === "40001"))) throw gradeEditConflict();
    throw error;
  }
}

export async function overrideGradebookGrade(user: CurrentUser, courseId: string, input: OverrideGradebookGradeInput, transaction?: Prisma.TransactionClient) {
  await assertCanViewCourseGradebook(user, courseId);
  const now = input.now ?? new Date();
  const item = await (transaction ?? prisma).gradebookItem.findFirst({
    where: {
      id: input.gradebookItemId,
      courseId,
      group: {
        participants: {
          some: {
            id: input.participantId,
            role: "student"
          }
        }
      }
    },
    include: {
      groupActivity: { select: { metadata: true } },
      group: {
        select: {
          participants: {
            where: { id: input.participantId },
            select: { id: true, userId: true }
          }
        }
      }
    }
  });

  if (!item) {
    throw notFound("Gradebook item");
  }
  await assertCanGradeGroup(user, courseId, item.groupId);
  if (assignmentAssessmentMode(item.groupActivity?.metadata) !== "summative") {
    throw new AppError(409, "FORMATIVE_GRADE_NOT_ALLOWED", "Formative activity attempts can be reviewed but not graded.");
  }

  const participant = item.group.participants[0];
  if (!participant) {
    throw notFound("Participant");
  }

  const exceptions = await loadAssignmentExceptions([item.groupActivityId], transaction);
  const effectiveItem = applyGradebookExceptions(item, exceptionsForParticipant(exceptions, item.groupActivityId, participant.id));
  const maxScore = input.maxScore ?? effectiveItem.pointsPossible;
  if (maxScore <= 0) {
    throw new AppError(400, "GRADE_NORMALIZED_MAX_INVALID", "Max score must be greater than zero.");
  }
  if (input.score < 0 || input.score > maxScore) {
    throw new AppError(400, "GRADE_SCORE_OUT_OF_RANGE", "Score must be between zero and the max score.");
  }

  const isPass = computePassStatus({
    explicit: input.isPass,
    gradebookItem: effectiveItem,
    normalizedScore: input.score,
    normalizedMaxScore: maxScore
  });
  try {
    const override = async (tx: Prisma.TransactionClient) => {
    await resolveGradebookGradingReviews(tx, { gradebookItemId: item.id, participantId: participant.id,
      courseId, userId: user.id, expectedRevision: input.expectedGradingReviewRevision });
    const previousGrade = await tx.grade.findUnique({
      where: {
        gradebookItemId_participantId: {
          gradebookItemId: item.id,
          participantId: participant.id
        }
      }
    });
    if (input.expectedGradeUpdatedAt !== undefined) {
      const actualUpdatedAt = previousGrade?.updatedAt.toISOString() ?? null;
      if (actualUpdatedAt !== input.expectedGradeUpdatedAt) {
        throw gradeEditConflict();
      }
    }
    const latestAttempt = await tx.activityAttempt.findFirst({
      where: {
        gradebookItemId: item.id,
        participantId: participant.id,
        lifecycle: { in: ["submitted", "graded"] }
      },
      orderBy: { attemptNumber: "desc" },
      select: { metadata: true }
    });
    const previousFeedback = asJsonObject(asJsonObject(previousGrade?.normalizedResult)?.studentFeedback);
    const attemptTeacherFeedback = readAttemptTeacherFeedback(latestAttempt?.metadata);
    const existingFeedback = previousFeedback ?? attemptTeacherFeedback;
    const feedbackText = typeof input.feedbackText === "string" ? input.feedbackText.trim() : "";
    const nextSnapshot = {
      attemptId: null,
      rawScore: input.score,
      rawMaxScore: maxScore,
      normalizedScore: input.score,
      normalizedMaxScore: maxScore,
      isPass,
      latePenaltyApplied: false,
      latePenaltyPercent: null,
      source: "override",
      ...(existingFeedback
        ? { studentFeedback: { ...existingFeedback, ...(feedbackText ? { feedbackText } : {}) } }
        : buildManualStudentFeedbackResult(input.feedbackText))
    };

    const grade = await tx.grade.upsert({
      where: {
        gradebookItemId_participantId: {
          gradebookItemId: item.id,
          participantId: participant.id
        }
      },
      update: {
        selectedAttemptId: null,
        rawScore: input.score,
        rawMaxScore: maxScore,
        normalizedScore: input.score,
        normalizedMaxScore: maxScore,
        isPass,
        latePenaltyApplied: false,
        latePenaltyPercent: null,
        gradedByUserId: user.id,
        gradedAt: now,
        source: "override",
        isActive: true,
        rawResult: nextSnapshot as JsonInput,
        normalizedResult: nextSnapshot as JsonInput,
        metadata: (input.metadata ?? {}) as JsonInput
      },
      create: {
        gradebookItemId: item.id,
        participantId: participant.id,
        userId: participant.userId,
        selectedAttemptId: null,
        rawScore: input.score,
        rawMaxScore: maxScore,
        normalizedScore: input.score,
        normalizedMaxScore: maxScore,
        isPass,
        latePenaltyApplied: false,
        latePenaltyPercent: null,
        gradedByUserId: user.id,
        gradedAt: now,
        source: "override",
        isActive: true,
        rawResult: nextSnapshot as JsonInput,
        normalizedResult: nextSnapshot as JsonInput,
        metadata: (input.metadata ?? {}) as JsonInput
      }
    });

    await tx.gradeEvent.create({
      data: {
        gradeId: grade.id,
        gradebookItemId: item.id,
        participantId: participant.id,
        actorUserId: user.id,
        eventType: "overridden",
        previousValue: previousGrade ? (gradeSnapshot(previousGrade) as JsonInput) : undefined,
        nextValue: nextSnapshot as JsonInput,
        reason: input.reason ?? null,
        metadata: (input.metadata ?? {}) as JsonInput,
        createdAt: now
      }
    });

      return grade;
    };
    return transaction ? await override(transaction) : await prisma.$transaction(override, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  } catch (error) {
    if (
      input.expectedGradeUpdatedAt !== undefined &&
      error instanceof Prisma.PrismaClientKnownRequestError &&
      (error.code === "P2002" || error.code === "P2034")
    ) {
      throw gradeEditConflict();
    }
    throw error;
  }
}

export async function recordActivityAttemptAiFeedback(
  user: CurrentUser,
  courseId: string,
  input: {
    attemptId: string;
    feedback: Record<string, unknown>;
    feedbackRef: string;
    feedbackVersion: number;
    feedbackHash: string;
    allowUngradedFeedback?: boolean;
    preserveFinalGradeOverride?: boolean;
  },
  transaction?: Prisma.TransactionClient
) {
  await assertCanViewCourseGradebook(user, courseId);
  const attempt = await (transaction ?? prisma).activityAttempt.findFirst({
    where: { id: input.attemptId, courseId },
    select: { id: true, gradebookItemId: true, participantId: true, groupId: true, assessmentMode: true, metadata: true, lifecycle: true }
  });
  if (!attempt) throw notFound("Activity attempt");
  await assertCanGradeGroup(user, courseId, attempt.groupId);
  if (attempt.assessmentMode === "formative") {
    throw new AppError(409, "FORMATIVE_ATTEMPT_NOT_GRADEABLE", "Formative attempts cannot receive gradebook feedback.");
  }
  const current = await (transaction ?? prisma).grade.findUnique({
    where: {
      gradebookItemId_participantId: {
        gradebookItemId: attempt.gradebookItemId,
        participantId: attempt.participantId
      }
    }
  });
  const studentFeedback = {
    ...input.feedback,
    feedbackRef: input.feedbackRef,
    feedbackVersion: input.feedbackVersion,
    feedbackHash: input.feedbackHash,
    challengeAllowed: false
  };
  if ((!current || current.isActive === false) && input.allowUngradedFeedback) {
    if (!["submitted", "graded"].includes(attempt.lifecycle)) throw new AppError(409, "SUBMISSION_NOT_COMPLETED", "A submitted attempt is required for assessment feedback.");
    const savePending = async (tx: Prisma.TransactionClient) => {
      const previous = asJsonObject(attempt.metadata) ?? {};
      await tx.activityAttempt.update({ where: { id: attempt.id }, data: { metadata: { ...previous, teacherFeedback: studentFeedback } as JsonInput } });
      await tx.gradeEvent.create({ data: { gradebookItemId: attempt.gradebookItemId, participantId: attempt.participantId, attemptId: attempt.id, actorUserId: user.id,
        eventType: "ai_feedback_recorded", previousValue: { feedback: previous.teacherFeedback ?? null } as JsonInput,
        nextValue: { feedback: studentFeedback } as JsonInput, metadata: { feedbackRef: input.feedbackRef, feedbackVersion: input.feedbackVersion, feedbackHash: input.feedbackHash, gradePending: true } } });
      return null;
    };
    return transaction ? savePending(transaction) : prisma.$transaction(savePending);
  }
  if (!current || current.isActive === false) {
    throw new AppError(409, "GRADE_REQUIRED_FOR_FEEDBACK", "A deterministic grade must exist before feedback-only AI feedback can be recorded.");
  }
  if (current.selectedAttemptId !== attempt.id) {
    const latest = input.preserveFinalGradeOverride && current.selectedAttemptId === null && ["manual", "override"].includes(current.source)
      ? await (transaction ?? prisma).activityAttempt.findFirst({ where: { gradebookItemId: attempt.gradebookItemId, participantId: attempt.participantId, assessmentMode: "summative", lifecycle: { in: ["submitted", "graded"] } }, orderBy: { attemptNumber: "desc" }, select: { id: true } }) : null;
    if (latest?.id !== attempt.id) throw new AppError(409, "GRADE_ATTEMPT_NOT_SELECTED", "AI feedback can only be attached to the attempt currently selected for this grade.");
  }
  const currentNormalized = asJsonObject(current.normalizedResult) ?? {};
  const save = async (tx: Prisma.TransactionClient) => {
    const grade = await tx.grade.update({
      where: { id: current.id },
      data: {
        normalizedResult: {
          ...currentNormalized,
          studentFeedback
        } as JsonInput,
        metadata: {
          ...(asJsonObject(current.metadata) ?? {}),
          aiFeedbackRef: input.feedbackRef,
          aiFeedbackVersion: input.feedbackVersion
        } as JsonInput
      }
    });
    await tx.gradeEvent.create({
      data: {
        gradeId: grade.id,
        gradebookItemId: attempt.gradebookItemId,
        participantId: attempt.participantId,
        attemptId: attempt.id,
        actorUserId: user.id,
        eventType: "ai_feedback_recorded",
        previousValue: gradeSnapshot(current) as JsonInput,
        nextValue: gradeSnapshot(grade) as JsonInput,
        metadata: {
          feedbackRef: input.feedbackRef,
          feedbackVersion: input.feedbackVersion,
          feedbackHash: input.feedbackHash
        } as JsonInput
      }
    });
    return grade;
  };
  return transaction ? save(transaction) : prisma.$transaction(save);
}

export async function getActivityAttemptRegradeContext(
  user: CurrentUser,
  courseId: string,
  attemptId: string
): Promise<ActivityAttemptRegradeContext> {
  await assertCanViewCourseGradebook(user, courseId);
  const attempt = await prisma.activityAttempt.findFirst({
    where: { id: attemptId, courseId },
    include: {
      activity: {
        include: {
          activityType: true
        }
      },
      groupActivity: true
    }
  });
  if (!attempt) throw notFound("Activity attempt");
  await assertCanGradeGroup(user, courseId, attempt.groupId);
  if (attempt.assessmentMode === "formative") {
    throw new AppError(409, "FORMATIVE_ATTEMPT_NOT_GRADEABLE", "Formative attempts cannot be regraded.");
  }
  const exceptions = await loadAssignmentExceptions([attempt.groupActivityId]);
  attempt.groupActivity = applyAssignmentExceptions(attempt.groupActivity, exceptionsForParticipant(exceptions, attempt.groupActivityId, attempt.participantId));
  const activity = attempt.activity;
  return {
    attemptId: attempt.id,
    attemptNumber: attempt.attemptNumber,
    lifecycle: attempt.lifecycle,
    courseId: attempt.courseId,
    groupId: attempt.groupId,
    activityId: attempt.activityId,
    pluginAttemptRef: attempt.pluginAttemptRef,
    activityTypeKey: activity.activityType.key,
    activity: {
      id: activity.id,
      bankActivityId: activity.bankActivityId,
      activityVersionId: activity.activityVersionId,
      title: activity.title,
      description: activity.description,
      lifecycle: activity.lifecycle,
      config: (activity.config as Record<string, unknown> | null) ?? undefined,
      metadata: (activity.metadata as Record<string, unknown> | null) ?? undefined,
      assignment: {
        id: attempt.groupActivity.id,
        availableFrom: attempt.groupActivity.availableFrom,
        availableUntil: attempt.groupActivity.availableUntil,
        config: (attempt.groupActivity.config as Record<string, unknown> | null) ?? undefined,
        metadata: (attempt.groupActivity.metadata as Record<string, unknown> | null) ?? undefined,
        position: attempt.groupActivity.position
      },
      activityType: {
        key: activity.activityType.key,
        name: activity.activityType.name,
        description: activity.activityType.description
      }
    }
  };
}

export async function getActivityAttemptRegradeContexts(
  user: CurrentUser,
  courseId: string,
  attemptIds: readonly string[]
): Promise<ActivityAttemptRegradeContext[]> {
  await assertCanViewCourseGradebook(user, courseId);
  const uniqueAttemptIds = [...new Set(attemptIds)];
  const attempts = await prisma.activityAttempt.findMany({
    where: { id: { in: uniqueAttemptIds }, courseId },
    include: {
      activity: {
        include: {
          activityType: true
        }
      },
      groupActivity: true
    }
  });
  await Promise.all(attempts.map((attempt) => assertCanGradeGroup(user, courseId, attempt.groupId)));
  const exceptions = await loadAssignmentExceptions(attempts.map((attempt) => attempt.groupActivityId));
  for (const attempt of attempts) {
    attempt.groupActivity = applyAssignmentExceptions(attempt.groupActivity, exceptionsForParticipant(exceptions, attempt.groupActivityId, attempt.participantId));
  }
  const byId = new Map(attempts.map((attempt) => [attempt.id, attempt]));
  return uniqueAttemptIds.map((attemptId) => {
    const attempt = byId.get(attemptId);
    if (!attempt) throw notFound("Activity attempt");
    if (attempt.assessmentMode === "formative") {
      throw new AppError(409, "FORMATIVE_ATTEMPT_NOT_GRADEABLE", "Formative attempts cannot be regraded.");
    }
    const activity = attempt.activity;
    return {
      attemptId: attempt.id,
      attemptNumber: attempt.attemptNumber,
      lifecycle: attempt.lifecycle,
      courseId: attempt.courseId,
      groupId: attempt.groupId,
      activityId: attempt.activityId,
      pluginAttemptRef: attempt.pluginAttemptRef,
      activityTypeKey: activity.activityType.key,
      activity: {
        id: activity.id,
        bankActivityId: activity.bankActivityId,
        activityVersionId: activity.activityVersionId,
        title: activity.title,
        description: activity.description,
        lifecycle: activity.lifecycle,
        config: (activity.config as Record<string, unknown> | null) ?? undefined,
        metadata: (activity.metadata as Record<string, unknown> | null) ?? undefined,
        assignment: {
          id: attempt.groupActivity.id,
          availableFrom: attempt.groupActivity.availableFrom,
          availableUntil: attempt.groupActivity.availableUntil,
          config: (attempt.groupActivity.config as Record<string, unknown> | null) ?? undefined,
          metadata: (attempt.groupActivity.metadata as Record<string, unknown> | null) ?? undefined,
          position: attempt.groupActivity.position
        },
        activityType: {
          key: activity.activityType.key,
          name: activity.activityType.name,
          description: activity.activityType.description
        }
      }
    };
  });
}

export type CourseGradebookStatusFilter = "all" | "missing" | "late" | "needs_grading" | "graded";

export type CourseGradebookFilters = {
  groupId?: string | null;
  activityId?: string | null;
  status?: CourseGradebookStatusFilter | null;
  assessmentMode?: "summative" | null;
  query?: string | null;
  conceptId?: string | null;
};

export type CourseActivityInProgressAttempt = {
  participantId: string;
  groupId: string;
  attemptNumber: number;
  startedAt: string;
};

export async function listCourseActivityInProgressAttempts(
  user: CurrentUser,
  courseId: string,
  activityId: string,
  groupId?: string | null
): Promise<CourseActivityInProgressAttempt[]> {
  const capabilities = await assertCanViewCourseGradebook(user, courseId);
  if (groupId && capabilities.gradingGroupIds !== null && !capabilities.gradingGroupIds.includes(groupId)) {
    throw forbidden();
  }

  await recoverExpiredTestAttempts({ courseId, activityId,
    ...(groupId ? { groupId } : capabilities.gradingGroupIds !== null ? { groupId: { in: capabilities.gradingGroupIds } } : {})
  }, user.id);

  const attempts = await prisma.activityAttempt.findMany({
    where: {
      courseId,
      activityId,
      lifecycle: "started",
      ...(groupId
        ? { groupId }
        : capabilities.gradingGroupIds !== null
          ? { groupId: { in: capabilities.gradingGroupIds } }
          : {})
    },
    select: {
      id: true,
      participantId: true,
      groupId: true,
      attemptNumber: true,
      assessmentMode: true,
      startedAt: true,
      groupActivity: { select: { metadata: true } }
    },
    orderBy: [{ startedAt: "desc" }, { id: "desc" }]
  });

  const seenParticipants = new Set<string>();
  return attempts.flatMap((attempt) => {
    const attemptAssessmentMode = attempt.assessmentMode === "formative" ? "formative" : "summative";
    if (attemptAssessmentMode !== assignmentAssessmentMode(attempt.groupActivity.metadata)) {
      return [];
    }
    const participantKey = `${attempt.groupId}:${attempt.participantId}`;
    if (seenParticipants.has(participantKey)) {
      return [];
    }
    seenParticipants.add(participantKey);
    return [{
      participantId: attempt.participantId,
      groupId: attempt.groupId,
      attemptNumber: attempt.attemptNumber,
      startedAt: attempt.startedAt.toISOString()
    }];
  });
}

export type SetGradebookItemReleaseInput = {
  released: boolean;
  now?: Date;
};

type GradebookContentPlacement = {
  id: string;
  parentId: string | null;
  groupId: string | null;
  kind: string;
  titleSnapshot: string | null;
  position: number;
  activityId: string | null;
  courseGroupActivityId: string | null;
  createdAt: Date;
};

function buildGradebookActivityOrder<
  T extends { activityId: string; groupId: string; groupActivity: { id: string } }
>(items: T[], contentItems: GradebookContentPlacement[]) {
  const childrenByParent = new Map<string, GradebookContentPlacement[]>();
  for (const contentItem of contentItems) {
    const parentId = contentItem.parentId ?? "root";
    const children = childrenByParent.get(parentId) ?? [];
    children.push(contentItem);
    childrenByParent.set(parentId, children);
  }

  const compareContentItems = (left: GradebookContentPlacement, right: GradebookContentPlacement) => (
    left.position - right.position ||
    (left.titleSnapshot ?? "").localeCompare(right.titleSnapshot ?? "") ||
    left.createdAt.getTime() - right.createdAt.getTime() ||
    left.id.localeCompare(right.id)
  );
  for (const children of childrenByParent.values()) {
    children.sort(compareContentItems);
  }

  const flattened: GradebookContentPlacement[] = [];
  const visited = new Set<string>();
  const walk = (parentId: string) => {
    for (const contentItem of childrenByParent.get(parentId) ?? []) {
      if (visited.has(contentItem.id)) continue;
      visited.add(contentItem.id);
      flattened.push(contentItem);
      walk(contentItem.id);
    }
  };
  walk("root");
  for (const contentItem of [...contentItems].sort(compareContentItems)) {
    if (!visited.has(contentItem.id)) {
      flattened.push(contentItem);
    }
  }

  const sharedPlacementByActivityId = new Map<string, number>();
  const placementByGroupActivityId = new Map<string, number>();
  const placementByGroupAndActivity = new Map<string, number>();
  flattened.forEach((contentItem, index) => {
    if (contentItem.kind !== "activity" || !contentItem.activityId) return;
    if (contentItem.groupId === null && !sharedPlacementByActivityId.has(contentItem.activityId)) {
      sharedPlacementByActivityId.set(contentItem.activityId, index);
    }
    if (contentItem.courseGroupActivityId && !placementByGroupActivityId.has(contentItem.courseGroupActivityId)) {
      placementByGroupActivityId.set(contentItem.courseGroupActivityId, index);
    }
    if (contentItem.groupId) {
      const key = `${contentItem.groupId}:${contentItem.activityId}`;
      if (!placementByGroupAndActivity.has(key)) {
        placementByGroupAndActivity.set(key, index);
      }
    }
  });

  const orderByActivityId = new Map<string, number>();
  for (const item of items) {
    const order = sharedPlacementByActivityId.get(item.activityId)
      ?? placementByGroupActivityId.get(item.groupActivity.id)
      ?? placementByGroupAndActivity.get(`${item.groupId}:${item.activityId}`);
    if (order !== undefined) {
      const existing = orderByActivityId.get(item.activityId);
      orderByActivityId.set(item.activityId, existing === undefined ? order : Math.min(existing, order));
    }
  }
  return orderByActivityId;
}

export async function getCourseGradebook(user: CurrentUser, courseId: string, filters: CourseGradebookFilters = {}) {
  const capabilities = await assertCanViewCourseGradebook(user, courseId);
  if (
    filters.groupId &&
    capabilities.gradingGroupIds !== null &&
    !capabilities.gradingGroupIds.includes(filters.groupId)
  ) {
    throw forbidden();
  }
  await recoverExpiredTestAttempts({ courseId,
    ...(filters.activityId ? { activityId: filters.activityId } : {}),
    ...(filters.groupId ? { groupId: filters.groupId } : capabilities.gradingGroupIds !== null ? { groupId: { in: capabilities.gradingGroupIds } } : {})
  }, user.id);
  await ensureCourseGradebookItems(courseId);
  const statusFilter = filters.status ?? "all";
  const [unorderedItems, contentItems, availableGroups] = await Promise.all([
    prisma.gradebookItem.findMany({
      where: {
        courseId,
        ...(filters.groupId
          ? { groupId: filters.groupId }
          : capabilities.gradingGroupIds !== null
            ? { groupId: { in: capabilities.gradingGroupIds } }
            : {}),
        ...(filters.activityId ? { activityId: filters.activityId } : {})
      },
      include: {
        group: {
          select: {
            id: true,
            title: true,
            participants: {
              where: { role: "student" },
              orderBy: [{ lastName: "asc" }, { firstName: "asc" }, { email: "asc" }],
              include: {
                user: { select: { id: true, email: true, name: true, firstName: true, lastName: true } }
              }
            }
          }
        },
        activity: {
          select: {
            id: true,
            title: true,
            description: true,
            metadata: true,
            knowledgeConcepts: { select: { conceptId: true, concept: { select: { id: true, title: true } } } },
            activityType: { select: { key: true, name: true } }
          }
        },
        groupActivity: {
          select: {
            id: true,
            availableFrom: true,
            availableUntil: true,
            metadata: true
          }
        },
        grades: {
          include: {
            selectedAttempt: true
          }
        },
        attempts: {
          orderBy: [{ attemptNumber: "asc" }]
        },
        events: {
          where: { eventType: "submission_deleted" },
          include: {
            actor: { select: { id: true, name: true, email: true } }
          },
          orderBy: [{ createdAt: "desc" }]
        }
      }
    }),
    prisma.courseContentItem.findMany({
      where: { courseId },
      select: {
        id: true,
        parentId: true,
        groupId: true,
        kind: true,
        titleSnapshot: true,
        position: true,
        activityId: true,
        courseGroupActivityId: true,
        createdAt: true
      }
    }),
    // Filter choices follow the grader's scope, not the currently filtered results.
    prisma.courseGroup.findMany({
      where: { courseId, ...(capabilities.gradingGroupIds !== null ? { id: { in: capabilities.gradingGroupIds } } : {}) },
      select: {
        id: true,
        title: true,
        activities: filters.activityId ? { where: { activityId: filters.activityId }, select: { id: true }, take: 1 } : false
      },
      orderBy: [{ title: "asc" }, { id: "asc" }]
    })
  ]);
  const eligibleItems = unorderedItems.filter((item) => !filters.assessmentMode || assignmentAssessmentMode(item.groupActivity.metadata) === filters.assessmentMode);
  const activityOrder = buildGradebookActivityOrder(eligibleItems, contentItems);
  const orderedItems = [...eligibleItems].sort((left, right) => {
    const leftOrder = activityOrder.get(left.activityId) ?? Number.POSITIVE_INFINITY;
    const rightOrder = activityOrder.get(right.activityId) ?? Number.POSITIVE_INFINITY;
    return leftOrder - rightOrder
      || (left.titleSnapshot || left.activity.title).localeCompare(right.titleSnapshot || right.activity.title)
      || left.activityId.localeCompare(right.activityId)
      || left.group.title.localeCompare(right.group.title)
      || left.groupId.localeCompare(right.groupId);
  });

  const activities = new Map<string, { id: string; title: string }>();
  const concepts = new Map<string, { id: string; title: string }>();
  for (const item of orderedItems) {
    activities.set(item.activity.id, { id: item.activity.id, title: item.activity.title });
    for (const link of item.activity.knowledgeConcepts ?? []) concepts.set(link.conceptId, link.concept);
  }
  const query = filters.query?.trim().toLocaleLowerCase() ?? "";
  const items = orderedItems.filter((item) => (
    !query || `${item.activity.title}\n${item.titleSnapshot ?? ""}\n${item.activity.description ?? ""}`.toLocaleLowerCase().includes(query)
  ) && (!filters.conceptId || item.activity.knowledgeConcepts?.some((link) => link.conceptId === filters.conceptId)));

  const teamItems = filters.activityId ? items.filter(item => activityTeamworkEnabled(item.activity.metadata)) : [];
  const teamGroupingByItem = new Map(teamItems.map(item => [item.id, activityTeamAssignment(item.groupActivity.metadata)?.groupingId]));
  const teamScopes = teamItems.flatMap<Prisma.StudentTeamMemberWhereInput>(item => {
    const groupingId = teamGroupingByItem.get(item.id);
    return groupingId ? [{
      groupingId,
      team: { grouping: { groupId: item.groupId } },
      participant: { groupId: item.groupId, role: "student" }
    }] : [];
  });
  const memberships = teamScopes.length ? await prisma.studentTeamMember.findMany({
    where: { OR: teamScopes },
    select: { groupingId: true, participantId: true, team: { select: { id: true, title: true } } }
  }) : [];
  const teamsByMember = new Map(memberships.map(member => [`${member.groupingId}:${member.participantId}`, member.team]));
  const exceptions = await loadAssignmentExceptions(items.map((item) => item.groupActivity.id));
  const requiredReviews = await getActivityGradingReviews(items.flatMap(item => item.attempts.filter(attempt =>
    ["submitted", "graded"].includes(attempt.lifecycle)).map(attempt => attempt.id)));
  const rows = items.flatMap((baseItem) => {

    return baseItem.group.participants.flatMap((participant) => {
      const participantNames = gradebookParticipantNames(participant);
      const item = applyGradebookExceptions(baseItem, exceptionsForParticipant(exceptions, baseItem.groupActivity.id, participant.id));
      const grade = item.grades.find((candidate) => candidate.participantId === participant.id) ?? null;
      const attempts = item.attempts.filter((attempt) => attempt.participantId === participant.id);
      const activeAttempts = attempts.filter((attempt) => attempt.lifecycle !== "deleted");
      const assessmentMode = assignmentAssessmentMode(item.groupActivity.metadata);
      const currentModeAttempts = activeAttempts.filter((attempt) => (
        attempt.assessmentMode === "formative" ? "formative" : "summative"
      ) === assessmentMode);
      const currentModeSubmittedAttempts = currentModeAttempts.filter((attempt) => attempt.lifecycle === "submitted" || attempt.lifecycle === "graded");
      const latestCurrentAttempt = [...currentModeAttempts].sort((a, b) => b.attemptNumber - a.attemptNumber)[0];
      const latestAttemptFeedback = latestCurrentAttempt ? readAttemptTeacherFeedback(latestCurrentAttempt.metadata) : null;
      const gradingReviews = requiredReviews.filter(review => currentModeSubmittedAttempts.some(attempt => attempt.id === review.attemptId));
      const summativeAttempts = activeAttempts.filter((attempt) => attempt.assessmentMode !== "formative");
      const summativeSubmittedAttempts = summativeAttempts.filter((attempt) => attempt.lifecycle === "submitted" || attempt.lifecycle === "graded");
      const effectiveGrade = grade && grade.isActive !== false && (summativeSubmittedAttempts.length || grade.source === "override") ? grade : null;
      const status = gradingReviews.length ? "needs_grading" as const : getGradebookRowStatus(effectiveGrade, summativeAttempts);
      if (statusFilter !== "all" && status !== statusFilter) {
        return [];
      }

      return {
        gradebookItemId: item.id,
        groupId: item.group.id,
        groupTitle: item.group.title,
        ...(teamGroupingByItem.has(item.id) ? { team: teamsByMember.get(`${teamGroupingByItem.get(item.id)}:${participant.id}`) ?? null } : {}),
        activityId: item.activity.id,
        activityTitle: item.titleSnapshot || item.activity.title,
        activityTypeKey: item.activity.activityType.key,
        activityTypeName: item.activity.activityType.name,
        supportsSubmissionContinuation: item.activity.activityType.key === "test" || Boolean(resolveAttemptContinuationHandler(item.activity.activityType.key)),
        assessmentMode,
        gradesReleased: item.gradesReleased,
        participantId: participant.id,
        participantName: participantNames.name,
        participantEmail: participant.email,
        participantFirstName: participantNames.firstName,
        participantLastName: participantNames.lastName,
        externalId: participant.externalId,
        status,
        score: effectiveGrade?.normalizedScore ?? null,
        maxScore: effectiveGrade?.normalizedMaxScore ?? item.pointsPossible,
        gradeUpdatedAt: effectiveGrade?.updatedAt?.toISOString() ?? null,
        gradeSource: effectiveGrade?.source ?? null,
        canEditFinalOverride: assessmentMode === "summative" && !!effectiveGrade && effectiveGrade.selectedAttemptId === null &&
          ["manual", "override"].includes(effectiveGrade.source) && !!resolvePluginAiFeedbackTeacherReviewHandler(item.activity.activityType.key)?.calculateFinalGrade,
        gradingReviews,
        gradingReviewRevision: gradingReviewRevision(gradingReviews),
        isPass: effectiveGrade?.isPass ?? null,
        latePenaltyApplied: effectiveGrade?.latePenaltyApplied ?? false,
        latePenaltyPercent: effectiveGrade?.latePenaltyPercent ?? null,
        feedback: sanitizeStudentGradeFeedback(effectiveGrade?.normalizedResult),
        gradeCompletionContext: {
          gradingResult: asJsonObject(effectiveGrade?.normalizedResult) ?? {},
          evaluationAttemptId: effectiveGrade?.selectedAttemptId ?? (effectiveGrade && ["manual", "override"].includes(effectiveGrade.source) ? latestCurrentAttempt?.id ?? null : null),
          ...(latestAttemptFeedback ? { evaluationFeedback: { attemptId: latestCurrentAttempt.id, feedback: latestAttemptFeedback } } : {})
        },
        selectedAttemptNumber: effectiveGrade?.selectedAttempt?.attemptNumber ?? null,
        attemptCount: currentModeAttempts.length,
        lateAttemptCount: currentModeAttempts.filter((attempt) => attempt.isLate).length,
        submittedAttemptCount: currentModeSubmittedAttempts.length,
        needsGradingCount: summativeAttempts.filter((attempt) => attempt.lifecycle === "submitted").length,
        deletedSubmissions: deletedSubmissionAuditsForParticipant(item.events, participant.id, true),
        attempts: activeAttempts.map((attempt) => ({
          id: attempt.id,
          attemptNumber: attempt.attemptNumber,
          lifecycle: attempt.lifecycle,
          pluginAttemptRef: attempt.pluginAttemptRef,
          assessmentMode: attempt.assessmentMode === "formative" ? "formative" : "summative",
          startedAt: attempt.startedAt.toISOString(),
          submittedAt: attempt.submittedAt?.toISOString() ?? null,
          gradedAt: attempt.gradedAt?.toISOString() ?? null,
          isLate: attempt.isLate,
          lateBySeconds: attempt.lateBySeconds,
          durationSeconds: attempt.durationSeconds
        }))
      };
    });
  });

  const evaluationFlags = await getGradebookEvaluationFlagStates(user, courseId, rows);
  return {
    filters: {
      groupId: filters.groupId ?? null,
      activityId: filters.activityId ?? null,
      status: statusFilter,
      ...(filters.assessmentMode ? { assessmentMode: filters.assessmentMode } : {}),
      ...(filters.query ? { query: filters.query } : {}),
      ...(filters.conceptId ? { conceptId: filters.conceptId } : {})
    },
    groups: availableGroups.map(({ id, title }) => ({ id, title })),
    ...(filters.activityId ? {
      activityGroups: availableGroups.filter(group => group.activities?.length).map(({ id, title }) => ({ id, title }))
    } : {}),
    activities: [...activities.values()],
    concepts: [...concepts.values()],
    items: items.map((item) => ({
      gradebookItemId: item.id,
      groupId: item.group.id,
      groupTitle: item.group.title,
      activityId: item.activity.id,
      activityTitle: item.titleSnapshot || item.activity.title,
      activityTypeKey: item.activity.activityType.key,
      activityTypeName: item.activity.activityType.name,
      assessmentMode: assignmentAssessmentMode(item.groupActivity.metadata),
      gradesReleased: item.gradesReleased,
      pointsPossible: item.pointsPossible,
      studentCount: item.group.participants.length
    })),
    rows: rows.map(row => { const state = evaluationFlags.get(evaluationFlagRowKey(row)); return { ...row,
      ...(state?.flags.length ? { evaluationFlags: state.flags } : {}), ...(state ? { evaluationFlagReview: state.review } : {}) }; })
  };
}

async function ensureCourseGradebookItems(courseId: string) {
  const assignments = await prisma.courseGroupActivity.findMany({
    where: {
      group: { courseId },
      gradebookItem: null
    },
    include: {
      group: { select: { courseId: true } },
      activity: { select: { id: true, title: true } }
    }
  });

  if (!assignments.length) {
    return;
  }

  await prisma.gradebookItem.createMany({
    data: assignments.map((assignment) => ({
      courseId: assignment.group.courseId,
      groupId: assignment.groupId,
      groupActivityId: assignment.id,
      activityId: assignment.activityId,
      titleSnapshot: assignment.activity.title
    })),
    skipDuplicates: true
  });
}

export async function getCourseGradebookCsv(user: CurrentUser, courseId: string, filters: CourseGradebookFilters = {}) {
  const gradebook = await getCourseGradebook(user, courseId, filters);
  const headers = [
    "Group",
    "Activity",
    "Participant",
    "Email",
    "External ID",
    "Status",
    "Score",
    "Max Score",
    "Pass",
    "Attempts",
    "Late Attempts",
    "Needs Grading"
  ];
  const lines = [
    headers,
    ...gradebook.rows.map((row) => [
      row.groupTitle,
      row.activityTitle,
      row.participantName,
      row.participantEmail,
      row.externalId ?? "",
      row.status,
      row.score ?? "",
      row.maxScore,
      row.isPass === null ? "" : row.isPass ? "pass" : "fail",
      row.attemptCount,
      row.lateAttemptCount,
      row.needsGradingCount
    ])
  ];
  return lines.map((line) => line.map(escapeCsvCell).join(",")).join("\n");
}

export async function setGradebookItemRelease(
  user: CurrentUser,
  courseId: string,
  gradebookItemId: string,
  input: SetGradebookItemReleaseInput
) {
  await assertCanReleaseCourseGrades(user, courseId);
  const now = input.now ?? new Date();
  const item = await prisma.gradebookItem.findFirst({
    where: { id: gradebookItemId, courseId },
    select: {
      id: true,
      gradesReleased: true,
      courseId: true,
      groupId: true,
      activityId: true,
      titleSnapshot: true,
      groupActivity: { select: { metadata: true } },
      group: {
        select: {
          participants: {
            where: { role: "student" },
            select: { id: true }
          }
        }
      },
      grades: {
        where: { isActive: true },
        select: {
          id: true,
          participantId: true,
          source: true,
          normalizedResult: true,
          selectedAttempt: { select: { id: true, pluginKey: true, userId: true } }
        }
      },
      attempts: {
        where: { lifecycle: { in: ["submitted", "graded"] }, assessmentMode: "summative" },
        select: { id: true, participantId: true, lifecycle: true }
      }
    }
  });

  if (!item) {
    throw notFound("Gradebook item");
  }
  if (input.released && assignmentAssessmentMode(item.groupActivity?.metadata) !== "summative") {
    throw new AppError(409, "FORMATIVE_GRADES_NOT_RELEASABLE", "Formative activities do not have releasable grades.");
  }

  if (input.released && (await getActivityGradingReviews(item.attempts.map(attempt => attempt.id))).length) {
    throw new AppError(409, "GRADING_REVIEW_REQUIRED", "Resolve the required teacher reviews before releasing grades.");
  }
  if (item.gradesReleased === input.released) {
    return item;
  }

  if (input.released) {
    const submittedParticipantIds = new Set((item.attempts ?? []).map((attempt) => attempt.participantId));
    const incompleteParticipantIds = [...submittedParticipantIds].filter((participantId) => {
      const grade = item.grades?.find((candidate) => candidate.participantId === participantId);
      if (!grade) return true;
      return grade.source !== "override" && item.attempts?.some((attempt) =>
        attempt.participantId === participantId && attempt.lifecycle === "submitted"
      );
    });
    if (incompleteParticipantIds.length) {
      throw new AppError(
        409,
        "GRADEBOOK_ITEM_INCOMPLETE",
        `Grades cannot be released while ${incompleteParticipantIds.length} submitted grade${incompleteParticipantIds.length === 1 ? " is" : "s are"} incomplete.`,
        { incompleteGradeCount: incompleteParticipantIds.length }
      );
    }
  }

  return prisma.$transaction(async (tx) => {
    const updated = await tx.gradebookItem.update({
      where: { id: gradebookItemId },
      data: { gradesReleased: input.released }
    });

    await Promise.all(
      item.group.participants.map(async (participant) => {
        await tx.gradeEvent.create({
          data: {
            gradebookItemId: item.id,
            participantId: participant.id,
            actorUserId: user.id,
            eventType: input.released ? "released" : "hidden",
            previousValue: { gradesReleased: item.gradesReleased } as JsonInput,
            nextValue: { gradesReleased: input.released } as JsonInput,
            metadata: {
              courseId: item.courseId,
              groupId: item.groupId,
              activityId: item.activityId,
              titleSnapshot: item.titleSnapshot
            } as JsonInput,
            createdAt: now
          }
        });
        const grade = item.grades?.find((candidate) => candidate.participantId === participant.id);
        const feedbackReferences = findAiFeedbackReferences(grade?.normalizedResult);
        if (grade && feedbackReferences.length) {
          await Promise.all(feedbackReferences.map((feedbackReference) => tx.aiFeedbackResearchEvent.create({
            data: {
              eventType: input.released ? "feedback_released" : "feedback_hidden",
              courseId: item.courseId,
              groupId: item.groupId,
              activityId: feedbackReference.activityId ?? item.activityId,
              gradebookItemId: item.id,
              participantId: participant.id,
              userId: grade.selectedAttempt?.userId ?? null,
              attemptId: grade.selectedAttempt?.id ?? null,
              actorUserId: user.id,
              pluginKey: feedbackReference.pluginKey ?? grade.selectedAttempt?.pluginKey ?? "core",
              feedbackRef: feedbackReference.feedbackRef,
              feedbackVersion: feedbackReference.feedbackVersion,
              assessmentMode: "summative",
              triggerKind: "teacher_release",
              outcome: input.released ? "released" : "hidden",
              metadata: {
                gradeId: grade.id,
                rootActivityId: item.activityId,
                ...(feedbackReference.testItemId ? { testItemId: feedbackReference.testItemId } : {})
              } as JsonInput
            }
          })));
        }
      })
    );

    return updated;
  });
}

export async function getStudentReleasedGrades(user: CurrentUser, courseId: string, groupId: string, activityId?: string) {
  await assertCanViewGroupForGradebook(user, courseId, groupId);
  const participant = await prisma.courseGroupParticipant.findFirst({
    where: { groupId, userId: user.id, role: "student" }
  });

  if (!participant) {
    throw forbidden();
  }

  const storedItems = await prisma.gradebookItem.findMany({
    where: {
      courseId,
      groupId,
      ...(activityId ? { activityId } : {}),
      gradesReleased: true
    },
    include: {
      activity: {
        select: {
          id: true,
          title: true,
          metadata: true,
          activityType: { select: { key: true, name: true } }
        }
      },
      groupActivity: {
        select: {
          availableFrom: true,
          availableUntil: true,
          metadata: true
        }
      },
      grades: {
        where: { participantId: participant.id },
        include: { selectedAttempt: true }
      },
      attempts: {
        where: { participantId: participant.id, assessmentMode: "summative" },
        orderBy: [{ attemptNumber: "asc" }],
        include: { testItemAttempts: true }
      },
      events: {
        where: {
          participantId: participant.id
        },
        include: {
          actor: { select: { id: true, name: true, email: true } }
        },
        orderBy: [{ createdAt: "desc" }]
      }
    },
    orderBy: [{ titleSnapshot: "asc" }]
  });

  const exceptions = await loadAssignmentExceptions(storedItems.map((item) => item.groupActivityId));
  const items = storedItems.map((item) => {
    const overrides = exceptionsForParticipant(exceptions, item.groupActivityId, participant.id);
    return { ...applyGradebookExceptions(item, overrides), groupActivity: applyAssignmentExceptions(item.groupActivity, overrides) };
  });
  const closed = new Set<string>();
  await Promise.all(items.filter((item) => courseActivityHidesAfterAttempts(item.activity.metadata)).map(async (item) => {
    if ((await getActivityContentAccess(user, courseId, groupId, item.activityId)).locked) closed.add(item.activityId);
  }));
  const pendingReviews = await getActivityGradingReviews(items.flatMap(item => item.attempts.map(attempt => attempt.id)));
  const rows = items.flatMap((item) => {
      const contentClosed = closed.has(item.activityId);
      const grade = item.grades[0] && item.grades[0].isActive !== false ? item.grades[0] : null;
      const activeAttempts = item.attempts.filter((attempt) => attempt.lifecycle !== "deleted");
      const submittedAttempts = activeAttempts.filter((attempt) => attempt.lifecycle === "submitted" || attempt.lifecycle === "graded");
      const effectiveGrade = submittedAttempts.length || grade?.source === "override" ? grade : null;
      if (!item.gradesReleased || pendingReviews.some(review => submittedAttempts.some(attempt => attempt.id === review.attemptId))) {
        return [];
      }
      const displayedScore = effectiveGrade?.normalizedScore ?? null;
      if (displayedScore === null) {
        return [];
      }
      const displayedMaxScore = effectiveGrade?.normalizedMaxScore ?? item.pointsPossible;
      const status = getGradebookRowStatus(effectiveGrade, activeAttempts);
      const latestSubmittedAttempt = submittedAttempts[submittedAttempts.length - 1] ?? null;
      const challengeAttemptId = item.gradesReleased && effectiveGrade
        ? effectiveGrade.selectedAttemptId ?? latestSubmittedAttempt?.id ?? null
        : null;
      const gradeChallengeTarget = item.gradesReleased && effectiveGrade && challengeAttemptId
        ? gradeChallengeTargetForGrade(effectiveGrade)
        : null;

      return [{
        gradebookItemId: item.id,
        activityId: item.activity.id,
        activityTitle: item.titleSnapshot || item.activity.title,
        activityTypeKey: item.activity.activityType.key,
        activityTypeName: item.activity.activityType.name,
        gradeKind: "final" as const,
        status,
        score: displayedScore,
        maxScore: displayedMaxScore,
        isPass: effectiveGrade?.isPass ?? null,
        latePenaltyApplied: effectiveGrade?.latePenaltyApplied ?? false,
        latePenaltyPercent: effectiveGrade?.latePenaltyPercent ?? null,
        contentClosed,
        feedback: contentClosed ? null : sanitizeStudentGradeFeedback(item.activity.activityType.key === "test"
          ? studentTestFeedback(effectiveGrade?.normalizedResult,
              submittedAttempts.find((attempt) => attempt.id === effectiveGrade?.selectedAttemptId) ?? latestSubmittedAttempt)
          : effectiveGrade?.normalizedResult),
        selectedAttemptId: effectiveGrade?.selectedAttemptId ?? null,
        challengeAttemptId,
        gradeChallengeTarget: !contentClosed && gradeChallengeTarget
          ? { feedbackRef: gradeChallengeTarget.feedbackRef, feedbackVersion: gradeChallengeTarget.feedbackVersion }
          : null,
        gradeChallengesEnabled: !contentClosed && assignmentAllowsGradeChallenges(item.groupActivity.metadata),
        selectedAttemptNumber: effectiveGrade?.selectedAttempt?.attemptNumber ?? null,
        attemptCount: activeAttempts.length,
        submittedAttemptCount: submittedAttempts.length,
        deletedSubmissions: deletedSubmissionAuditsForParticipant(item.events ?? [], participant.id, false).map((entry) => contentClosed ? { ...entry, metadata: {}, pluginAttemptRef: null } : entry),
        availableFrom: item.groupActivity.availableFrom?.toISOString() ?? null,
        availableUntil: item.groupActivity.availableUntil?.toISOString() ?? null,
        gradedAt: effectiveGrade?.gradedAt.toISOString() ?? null
      }];
    });
  return { rows };
}

export async function recordReleasedAttemptAiFeedbackViewed(user: CurrentUser, courseId: string, attemptId: string) {
  const attempt = await prisma.activityAttempt.findFirst({
    where: { id: attemptId, courseId },
    include: {
      participant: { select: { userId: true } },
      gradebookItem: { select: { id: true, gradesReleased: true } }
    }
  });
  if (!attempt) throw notFound("Activity attempt");
  if (attempt.participant.userId !== user.id) throw forbidden();
  if (!attempt.gradebookItem.gradesReleased) {
    throw new AppError(409, "GRADE_NOT_RELEASED", "AI feedback is not visible before grade release.");
  }
  const grade = await prisma.grade.findUnique({
    where: {
      gradebookItemId_participantId: {
        gradebookItemId: attempt.gradebookItemId,
        participantId: attempt.participantId
      }
    }
  });
  if (!grade || grade.isActive === false || grade.selectedAttemptId !== attempt.id) {
    throw new AppError(409, "GRADE_ATTEMPT_NOT_SELECTED", "This attempt is not the released grade attempt.");
  }
  const references = findAiFeedbackReferences(grade.normalizedResult);
  await Promise.all(references.map((reference) => prisma.aiFeedbackResearchEvent.create({
    data: {
      eventType: "feedback_viewed",
      courseId,
      groupId: attempt.groupId,
      activityId: reference.activityId ?? attempt.activityId,
      groupActivityId: attempt.groupActivityId,
      gradebookItemId: attempt.gradebookItemId,
      participantId: attempt.participantId,
      userId: user.id,
      attemptId: attempt.id,
      actorUserId: user.id,
      pluginKey: reference.pluginKey ?? attempt.pluginKey,
      feedbackRef: reference.feedbackRef,
      feedbackVersion: reference.feedbackVersion,
      assessmentMode: "summative",
      triggerKind: "student_feedback_view",
      outcome: "viewed",
      metadata: {
        gradeId: grade.id,
        rootActivityId: attempt.activityId,
        ...(reference.testItemId ? { testItemId: reference.testItemId } : {})
      } as JsonInput
    }
  })));
  return { recorded: references.length };
}

export async function getStudentActivitySubmissionAudit(user: CurrentUser, courseId: string, groupId: string, activityId: string) {
  await assertCanViewGroupForGradebook(user, courseId, groupId);
  const participant = await prisma.courseGroupParticipant.findFirst({
    where: { groupId, userId: user.id, role: "student" }
  });

  if (!participant) {
    throw forbidden();
  }

  const item = await prisma.gradebookItem.findFirst({
    where: {
      courseId,
      groupId,
      activityId
    },
    include: {
      activity: { select: { metadata: true } },
      attempts: {
        where: { participantId: participant.id },
        orderBy: [{ attemptNumber: "asc" }]
      },
      events: {
        where: {
          participantId: participant.id,
          eventType: "submission_deleted"
        },
        include: {
          actor: { select: { id: true, name: true, email: true } }
        },
        orderBy: [{ createdAt: "desc" }]
      }
    }
  });

  const activeAttempts = item?.attempts.filter((attempt) => attempt.lifecycle !== "deleted") ?? [];
  const contentClosed = courseActivityHidesAfterAttempts(item?.activity?.metadata)
    && (await getActivityContentAccess(user, courseId, groupId, activityId)).locked;

  return {
    submittedAttemptCount: activeAttempts.filter((attempt) => attempt.lifecycle === "submitted" || attempt.lifecycle === "graded").length,
    deletedSubmissions: item ? deletedSubmissionAuditsForParticipant(item.events, participant.id, false).map((entry) => contentClosed ? { ...entry, metadata: {}, pluginAttemptRef: null } : entry) : []
  };
}

async function resolveAssignedActivityAttemptContext(user: CurrentUser, input: StartActivityAttemptInput, db: Prisma.TransactionClient | typeof prisma = prisma) {
  const groupActivity = await db.courseGroupActivity.findFirst({
    where: {
      groupId: input.groupId,
      activityId: input.activityId,
      group: { courseId: input.courseId }
    },
    include: {
      group: { select: { courseId: true } },
      activity: {
        select: {
          id: true,
          metadata: true,
          activityType: { select: { key: true } },
          activityVersionId: true,
          knowledgeConcepts: {
            select: {
              conceptId: true,
              selectsAllSkills: true,
              selectedSkillIds: true,
              selectedSkills: true,
              selectedMisconceptionIds: true,
              selectedMisconceptions: true,
              concept: {
                select: {
                  title: true,
                  skillRecords: { where: { active: true }, orderBy: { position: "asc" }, select: { id: true, title: true } },
                  misconceptionRecords: { where: { active: true }, orderBy: { position: "asc" }, select: { id: true, title: true } }
                }
              }
            }
          }
        }
      },
      gradebookItem: true
    }
  });

  if (!groupActivity) {
    throw notFound("Group activity assignment");
  }
  if (!groupActivity.gradebookItem) {
    throw new AppError(409, "GRADEBOOK_ITEM_MISSING", "This assigned activity does not have a gradebook item.");
  }

  const participant = await resolveAttemptParticipant(user, input.courseId, input.groupId, input.participantId, db);
  const exceptions = await loadAssignmentExceptions([groupActivity.id], db);
  const overrides = exceptionsForParticipant(exceptions, groupActivity.id, participant.id);

  return {
    courseId: groupActivity.group.courseId,
    groupActivity: await activityAssessmentStageAssignment(groupActivity.activity, applyAssignmentExceptions(groupActivity, overrides)),
    gradebookItem: applyGradebookExceptions(groupActivity.gradebookItem, overrides),
    participant
  };
}

async function resolveAttemptParticipant(user: CurrentUser, courseId: string, groupId: string, participantId?: string, db: Prisma.TransactionClient | typeof prisma = prisma) {
  const where = participantId ? { id: participantId, groupId } : { groupId, userId: user.id };
  const participant = await db.courseGroupParticipant.findFirst({ where });

  if (!participant) {
    throw forbidden();
  }

  if (participantId && participant.userId !== user.id && !(await canManageCourse(user, courseId))) {
    throw forbidden();
  }

  return participant;
}

async function assertAttemptCanStart(
  context: Awaited<ReturnType<typeof resolveAssignedActivityAttemptContext>>,
  now: Date,
  assessmentMode: ActivityAttemptAssessmentMode,
  db: Pick<typeof prisma, "activityAttempt"> = prisma,
  completedDeferredSubmission = false
) {
  const availableUntil = context.groupActivity.availableUntil;
  const item = context.gradebookItem;

  const latestForReplacement = item.gradesReleased ? await db.activityAttempt.findFirst({ where: { gradebookItemId: item.id, participantId: context.participant.id }, orderBy: { attemptNumber: "desc" } }) : null;
  if (assessmentMode !== "formative" && item.gradesReleased && !(latestForReplacement?.lifecycle === "deleted" && asJsonObject(latestForReplacement.metadata)?.replacementAllowed)) {
    throw new AppError(400, "GRADES_RELEASED", "No more attempts are allowed after grades have been released.");
  }

  if (!completedDeferredSubmission && availableUntil && now > availableUntil) {
    throw new AppError(400, "ATTEMPT_DUE_DATE_PASSED", "No more attempts are allowed after the due date.");
  }

  if (assessmentMode === "formative") {
    return;
  }

  if (item.attemptLimitMode !== "max_attempts" || item.maxAttempts === null) {
    return;
  }

  const usedAttempts = await db.activityAttempt.count({
    where: {
      gradebookItemId: item.id,
      participantId: context.participant.id,
      assessmentMode: "summative",
      lifecycle: { not: "deleted" }
    }
  });

  if (usedAttempts >= item.maxAttempts) {
    throw new AppError(400, "ATTEMPT_LIMIT_REACHED", "The attempt limit has been reached.");
  }
}

export function assignmentAssessmentMode(value: unknown): ActivityAttemptAssessmentMode {
  const mode = asJsonObject(value)?.assessmentMode;
  return mode === "formative" || mode === "formative_ai" ? "formative" : "summative";
}

async function assertCanUseAttempt(
  user: CurrentUser,
  courseId: string,
  participant: { userId: string | null }
) {
  if (participant.userId === user.id) {
    return;
  }
  if (await canManageCourse(user, courseId)) {
    return;
  }
  throw forbidden();
}

async function assertCanViewGroupForGradebook(user: CurrentUser, courseId: string, groupId: string) {
  await assertCanViewCourse(user, courseId);
  const group = await prisma.courseGroup.findFirst({ where: { id: groupId, courseId } });
  if (!group) {
    throw notFound("Course group");
  }

  if (isAdmin(user) || (await canManageCourse(user, courseId))) {
    return group;
  }

  const participant = await prisma.courseGroupParticipant.findFirst({
    where: { groupId, userId: user.id }
  });

  if (!participant) {
    throw forbidden();
  }

  const now = new Date();
  if (
    group.status !== "published" ||
    (group.availableFrom && group.availableFrom > now) ||
    (group.availableUntil && group.availableUntil < now)
  ) {
    throw new AppError(403, "GROUP_NOT_AVAILABLE", "This group is not currently available.");
  }

  return group;
}

export function sanitizeStudentGradeFeedback(value: unknown) {
  const result = asJsonObject(value);
  const feedback = asJsonObject(result?.studentFeedback);
  const kind = typeof feedback?.kind === "string" ? feedback.kind : null;
  if (!feedback || !kind) {
    return null;
  }

  const feedbackText = typeof feedback.feedbackText === "string" ? feedback.feedbackText : null;
  const explicitDetails = asJsonObject(feedback.details);
  const legacyDetails = Object.fromEntries(
    Object.entries(feedback).filter(([key]) => key !== "kind" && key !== "feedbackText" && key !== "details")
  );
  const details = sanitizePublicJsonObject(explicitDetails ?? legacyDetails);

  return {
    kind,
    feedbackText,
    details: details ?? {}
  };
}

function findAiFeedbackReferences(value: unknown): Array<{
  feedbackRef: string;
  feedbackVersion: number;
  activityId: string | null;
  pluginKey: string | null;
  testItemId: string | null;
}> {
  const root = asJsonObject(value);
  const feedback = asJsonObject(root?.studentFeedback);
  if (!feedback) return [];
  if (typeof feedback.feedbackRef === "string" && typeof feedback.feedbackVersion === "number") {
    return [{
      feedbackRef: feedback.feedbackRef,
      feedbackVersion: feedback.feedbackVersion,
      activityId: null,
      pluginKey: null,
      testItemId: null
    }];
  }
  const details = asJsonObject(feedback.details);
  if (typeof details?.feedbackRef === "string" && typeof details.feedbackVersion === "number") {
    return [{
      feedbackRef: details.feedbackRef,
      feedbackVersion: details.feedbackVersion,
      activityId: null,
      pluginKey: null,
      testItemId: null
    }];
  }
  const items = Array.isArray(details?.items) ? details.items : [];
  return items.flatMap((item) => {
    const itemRecord = asJsonObject(item);
    const childFeedback = asJsonObject(asJsonObject(itemRecord?.feedback)?.aiFeedback);
    if (typeof childFeedback?.feedbackRef === "string" && typeof childFeedback.feedbackVersion === "number") {
      return [{
        feedbackRef: childFeedback.feedbackRef,
        feedbackVersion: childFeedback.feedbackVersion,
        activityId: typeof itemRecord?.activityId === "string" ? itemRecord.activityId : null,
        pluginKey: typeof itemRecord?.activityTypeKey === "string" ? itemRecord.activityTypeKey : null,
        testItemId: typeof itemRecord?.testItemId === "string" ? itemRecord.testItemId : null
      }];
    }
    return [];
  });
}

function buildManualStudentFeedbackResult(feedbackText: string | null | undefined) {
  const text = typeof feedbackText === "string" ? feedbackText.trim() : "";
  if (!text) {
    return {};
  }

  return {
    studentFeedback: {
      kind: "manual",
      feedbackText: text,
      details: {}
    }
  };
}

function sanitizePublicJsonObject(value: Record<string, unknown> | null): Record<string, unknown> | null {
  const sanitized = sanitizePublicJson(value);
  return sanitized && typeof sanitized === "object" && !Array.isArray(sanitized) ? (sanitized as Record<string, unknown>) : null;
}

function sanitizePublicJson(value: unknown): unknown {
  if (value === null || typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map(sanitizePublicJson).filter((item) => item !== undefined);
  }
  if (typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .filter(([key]) => !key.startsWith("private"))
        .map(([key, item]) => [key, sanitizePublicJson(item)] as const)
        .filter((entry): entry is readonly [string, unknown] => entry[1] !== undefined)
    );
  }
  return undefined;
}

function getGradebookRowStatus(
  grade: { normalizedScore: number; selectedAttempt?: { isLate: boolean } | null } | null,
  attempts: Array<{ lifecycle: "started" | "submitted" | "graded" | "deleted"; isLate: boolean }>
): CourseGradebookStatusFilter {
  if (attempts.some((attempt) => attempt.lifecycle === "submitted")) {
    return "needs_grading";
  }
  if (!grade) {
    return "missing";
  }
  if (grade.selectedAttempt?.isLate || attempts.some((attempt) => attempt.lifecycle === "graded" && attempt.isLate)) {
    return "late";
  }
  return "graded";
}

function activityAttemptSnapshot(attempt: {
  id: string;
  attemptNumber: number;
  lifecycle: string;
  startedAt: Date;
  submittedAt: Date | null;
  gradedAt: Date | null;
  durationSeconds: number | null;
  isLate: boolean;
  lateBySeconds: number | null;
  pluginKey: string;
  pluginVersion: string;
  pluginAttemptRef: string | null;
  metadata: unknown;
}) {
  return {
    id: attempt.id,
    attemptNumber: attempt.attemptNumber,
    lifecycle: attempt.lifecycle,
    startedAt: attempt.startedAt.toISOString(),
    submittedAt: attempt.submittedAt?.toISOString() ?? null,
    gradedAt: attempt.gradedAt?.toISOString() ?? null,
    durationSeconds: attempt.durationSeconds,
    isLate: attempt.isLate,
    lateBySeconds: attempt.lateBySeconds,
    pluginKey: attempt.pluginKey,
    pluginVersion: attempt.pluginVersion,
    pluginAttemptRef: attempt.pluginAttemptRef,
    metadata: asJsonObject(attempt.metadata) ?? {}
  };
}

function deletedSubmissionAuditsForParticipant(
  events: Array<{
    id: string;
    eventType?: string;
    participantId: string;
    attemptId: string | null;
    nextValue: unknown;
    previousValue: unknown;
    reason: string | null;
    createdAt: Date;
    actor?: { id: string; name: string | null; email: string } | null;
  }> = [],
  participantId: string,
  includeGradeSnapshot = false
): DeletedSubmissionAudit[] {
  return events
    .filter((event) => event.participantId === participantId && (event.eventType === undefined || event.eventType === "submission_deleted"))
    .map((event) => {
      const nextValue = asJsonObject(event.nextValue);
      const previousValue = asJsonObject(event.previousValue);
      const attempt =
        asJsonObject(nextValue?.attempt) ??
        asJsonObject(previousValue?.attempt) ??
        asJsonObject(asJsonObject(event.nextValue)?.deletedSubmission) ??
        {};
      const grade = asJsonObject(previousValue?.grade);
      return {
        eventId: event.id,
        attemptId: event.attemptId,
        attemptNumber: asNumber(attempt.attemptNumber),
        lifecycle: typeof attempt.lifecycle === "string" ? attempt.lifecycle : null,
        submittedAt: typeof attempt.submittedAt === "string" ? attempt.submittedAt : null,
        gradedAt: typeof attempt.gradedAt === "string" ? attempt.gradedAt : null,
        deletedAt: event.createdAt.toISOString(),
        reason: event.reason,
        actor: event.actor ? { id: event.actor.id, name: event.actor.name, email: event.actor.email } : null,
        pluginKey: typeof attempt.pluginKey === "string" ? attempt.pluginKey : null,
        pluginAttemptRef: typeof attempt.pluginAttemptRef === "string" ? attempt.pluginAttemptRef : null,
        metadata: includeGradeSnapshot ? asJsonObject(attempt.metadata) ?? {} : studentDeletedMetadata(attempt),
        // Preserve the original grade in staff/audit records, never expose the
        // raw snapshot through learner deletion history (even before release).
        gradeSnapshot: includeGradeSnapshot ? grade : null
      };
    });
}

function gradebookParticipantNames(participant: {
  firstName: string;
  lastName: string;
  email: string;
  user?: { firstName?: string | null; lastName?: string | null; name?: string | null } | null;
}) {
  // Enrollment names remain a fallback for pending accounts. Resolve linked
  // account names at read time so earlier profile edits are reflected too.
  let firstName = participant.user?.firstName?.trim() ?? "";
  let lastName = participant.user?.lastName?.trim() ?? "";
  if (!firstName && !lastName) {
    const legacyName = participant.user?.name?.trim();
    if (legacyName) {
      const [first, ...rest] = legacyName.split(/\s+/);
      firstName = first;
      lastName = rest.join(" ");
    } else {
      firstName = participant.firstName;
      lastName = participant.lastName;
    }
  }
  return { firstName, lastName, name: `${firstName} ${lastName}`.trim() || participant.email };
}


function computeAttemptLateness(availableUntil: Date | null, graceMinutes: number | null, now: Date) {
  if (!availableUntil) {
    return { isLate: false, lateBySeconds: null };
  }

  const graceMs = Math.max(0, graceMinutes ?? 0) * 60 * 1000;
  const lateByMs = now.getTime() - availableUntil.getTime() - graceMs;
  if (lateByMs <= 0) {
    return { isLate: false, lateBySeconds: null };
  }

  return { isLate: true, lateBySeconds: Math.ceil(lateByMs / 1000) };
}

function gradeEventTypeForSource(source: RecordActivityAttemptGradingResultInput["source"], isExistingGrade: boolean) {
  if (source === "manual") {
    return "manual_graded";
  }
  if (source === "override") {
    return "overridden";
  }
  if (source === "regrade") {
    return "regraded";
  }
  return isExistingGrade ? "regraded" : "auto_graded";
}

function gradeSnapshot(grade: {
  selectedAttemptId?: string | null;
  rawScore: number;
  rawMaxScore: number;
  normalizedScore: number;
  normalizedMaxScore: number;
  isPass: boolean | null;
  latePenaltyApplied?: boolean;
  latePenaltyPercent?: number | null;
  source: string;
}) {
  return {
    attemptId: grade.selectedAttemptId ?? null,
    rawScore: grade.rawScore,
    rawMaxScore: grade.rawMaxScore,
    normalizedScore: grade.normalizedScore,
    normalizedMaxScore: grade.normalizedMaxScore,
    isPass: grade.isPass,
    latePenaltyApplied: grade.latePenaltyApplied ?? false,
    latePenaltyPercent: grade.latePenaltyPercent ?? null,
    source: grade.source
  };
}

type GradebookItemPolicy = {
  pointsPossible: number;
  gradingMode: "points" | "pass_fail";
  passThresholdPoints: number | null;
  passThresholdOutOf: number | null;
  gradeStrategy: "latest" | "best" | "first" | "weighted_average";
  dropLowestAttempt: boolean;
  latePenaltyPercent: number | null;
  latePenaltyIntervalMinutes: number | null;
  latePenaltyMaxPercent: number | null;
};

type AttemptForGrade = {
  id: string;
  attemptNumber: number;
  isLate: boolean;
  lateBySeconds: number | null;
  gradebookItem: GradebookItemPolicy;
};

type GradedAttemptCandidate = {
  attemptId: string;
  attemptNumber: number;
  rawScore: number;
  rawMaxScore: number;
  normalizedScore: number;
  normalizedMaxScore: number;
  scoreBeforeLatePenalty: number;
  isPass: boolean | null;
  latePenaltyApplied: boolean;
  latePenaltyPercent: number | null;
  normalizedResult: Record<string, unknown>;
};

function buildGradedAttemptCandidate(
  input: RecordActivityAttemptGradingResultInput,
  attempt: AttemptForGrade
): GradedAttemptCandidate {
  if (input.rawMaxScore <= 0) {
    throw new AppError(400, "GRADE_RAW_MAX_INVALID", "Raw max score must be greater than zero.");
  }

  const normalizedMaxScore = input.normalizedMaxScore ?? attempt.gradebookItem.pointsPossible;
  if (normalizedMaxScore <= 0) {
    throw new AppError(400, "GRADE_NORMALIZED_MAX_INVALID", "Normalized max score must be greater than zero.");
  }

  const scoreBeforeLatePenalty =
    input.normalizedScore ?? roundGrade((input.rawScore / input.rawMaxScore) * normalizedMaxScore);
  const latePenalty = computeLatePenalty(attempt, scoreBeforeLatePenalty);
  const normalizedScore = roundGrade(Math.max(0, scoreBeforeLatePenalty - latePenalty.points));
  const isPass = computePassStatus({
    explicit: input.isPass,
    gradebookItem: attempt.gradebookItem,
    normalizedScore,
    normalizedMaxScore
  });

  return {
    attemptId: attempt.id,
    attemptNumber: attempt.attemptNumber,
    rawScore: input.rawScore,
    rawMaxScore: input.rawMaxScore,
    normalizedScore,
    normalizedMaxScore,
    scoreBeforeLatePenalty,
    isPass,
    latePenaltyApplied: latePenalty.percent > 0,
    latePenaltyPercent: latePenalty.percent > 0 ? latePenalty.percent : null,
    normalizedResult: {
      ...(asJsonObject(input.normalizedResult) ?? {}),
      scoreBeforeLatePenalty,
      latePenaltyPercent: latePenalty.percent,
      selectedByStrategy: attempt.gradebookItem.gradeStrategy
    }
  };
}

function selectGradebookGrade(input: {
  gradebookItem: GradebookItemPolicy;
  candidates: GradedAttemptCandidate[];
}): GradedAttemptCandidate {
  const candidates = dedupeCandidatesByAttempt(input.candidates);
  if (!candidates.length) {
    throw new AppError(409, "GRADE_CANDIDATE_MISSING", "At least one graded attempt is required.");
  }

  if (input.gradebookItem.gradeStrategy === "weighted_average") {
    return buildWeightedAverageGrade(input.gradebookItem, candidates);
  }

  if (input.gradebookItem.gradeStrategy === "first") {
    return [...candidates].sort(byAttemptNumber)[0];
  }

  if (input.gradebookItem.gradeStrategy === "best") {
    return [...candidates].sort((left, right) => {
      const scoreDelta = scoreRatio(right) - scoreRatio(left);
      return scoreDelta === 0 ? right.attemptNumber - left.attemptNumber : scoreDelta;
    })[0];
  }

  return [...candidates].sort((left, right) => right.attemptNumber - left.attemptNumber)[0];
}

function buildWeightedAverageGrade(gradebookItem: GradebookItemPolicy, candidates: GradedAttemptCandidate[]): GradedAttemptCandidate {
  const orderedCandidates = [...candidates].sort(byAttemptNumber);
  const usedCandidates =
    gradebookItem.dropLowestAttempt && orderedCandidates.length > 1
      ? orderedCandidates.filter((candidate) => candidate !== [...orderedCandidates].sort((left, right) => scoreRatio(left) - scoreRatio(right))[0])
      : orderedCandidates;
  const normalizedMaxScore = gradebookItem.pointsPossible;
  const averageRatio = usedCandidates.reduce((sum, candidate) => sum + scoreRatio(candidate), 0) / usedCandidates.length;
  const normalizedScore = roundGrade(averageRatio * normalizedMaxScore);

  return {
    attemptId: usedCandidates[usedCandidates.length - 1].attemptId,
    attemptNumber: usedCandidates[usedCandidates.length - 1].attemptNumber,
    rawScore: normalizedScore,
    rawMaxScore: normalizedMaxScore,
    normalizedScore,
    normalizedMaxScore,
    scoreBeforeLatePenalty: normalizedScore,
    isPass: computePassStatus({
      explicit: null,
      gradebookItem,
      normalizedScore,
      normalizedMaxScore
    }),
    latePenaltyApplied: usedCandidates.some((candidate) => candidate.latePenaltyApplied),
    latePenaltyPercent: null,
    normalizedResult: {
      selectedByStrategy: "weighted_average",
      attemptsIncluded: usedCandidates.map((candidate) => candidate.attemptId),
      droppedLowestAttempt: gradebookItem.dropLowestAttempt && orderedCandidates.length > usedCandidates.length
    }
  };
}

function computeLatePenalty(attempt: AttemptForGrade, scoreBeforePenalty: number) {
  const item = attempt.gradebookItem;
  if (!attempt.isLate || !attempt.lateBySeconds || !item.latePenaltyPercent || !item.latePenaltyIntervalMinutes) {
    return { percent: 0, points: 0 };
  }

  const intervalsLate = Math.ceil(attempt.lateBySeconds / (item.latePenaltyIntervalMinutes * 60));
  const uncappedPercent = intervalsLate * item.latePenaltyPercent;
  const percent = clamp(uncappedPercent, 0, item.latePenaltyMaxPercent ?? 100);
  return {
    percent,
    points: scoreBeforePenalty * (percent / 100)
  };
}

function computePassStatus(input: {
  explicit?: boolean | null;
  gradebookItem: GradebookItemPolicy;
  normalizedScore: number;
  normalizedMaxScore: number;
}) {
  if (input.gradebookItem.gradingMode !== "pass_fail") {
    return input.explicit ?? null;
  }
  const thresholdPoints = input.gradebookItem.passThresholdPoints;
  const thresholdOutOf = input.gradebookItem.passThresholdOutOf;
  if (thresholdPoints === null || thresholdOutOf === null || thresholdOutOf <= 0) {
    return input.explicit ?? null;
  }
  const requiredScore = (thresholdPoints / thresholdOutOf) * input.normalizedMaxScore;
  return input.normalizedScore >= requiredScore;
}

function gradeCandidatesFromEvents(events: Array<{ attemptId: string | null; nextValue: unknown; eventType?: string }>) {
  let candidates: GradedAttemptCandidate[] = [];
  for (const event of events) {
    if (!event.attemptId) continue;
    if (event.eventType === "submission_reopened" || event.eventType === "submission_deleted") {
      candidates = candidates.filter((candidate) => candidate.attemptId !== event.attemptId);
      continue;
    }
    const value = asJsonObject(event.nextValue);
    if (value) candidates.push(...gradeCandidateFromSnapshot(event.attemptId, value));
  }
  return candidates;
}

function gradeCandidateFromCurrentGrade(grade: {
  selectedAttemptId: string | null;
  rawScore: number;
  rawMaxScore: number;
  normalizedScore: number;
  normalizedMaxScore: number;
  isPass: boolean | null;
  latePenaltyApplied: boolean;
  latePenaltyPercent: number | null;
}) {
  return {
    attemptId: grade.selectedAttemptId ?? "",
    attemptNumber: Number.MAX_SAFE_INTEGER - 1,
    rawScore: grade.rawScore,
    rawMaxScore: grade.rawMaxScore,
    normalizedScore: grade.normalizedScore,
    normalizedMaxScore: grade.normalizedMaxScore,
    scoreBeforeLatePenalty: grade.normalizedScore,
    isPass: grade.isPass,
    latePenaltyApplied: grade.latePenaltyApplied,
    latePenaltyPercent: grade.latePenaltyPercent,
    normalizedResult: {}
  };
}

function gradeCandidateFromSnapshot(attemptId: string, value: Record<string, unknown>): GradedAttemptCandidate[] {
  const rawScore = asNumber(value.rawScore);
  const rawMaxScore = asNumber(value.rawMaxScore);
  const normalizedScore = asNumber(value.normalizedScore);
  const normalizedMaxScore = asNumber(value.normalizedMaxScore);
  if (rawScore === null || rawMaxScore === null || normalizedScore === null || normalizedMaxScore === null) {
    return [];
  }

  return [
    {
      attemptId,
      attemptNumber: asNumber(value.attemptNumber) ?? Number.MAX_SAFE_INTEGER,
      rawScore,
      rawMaxScore,
      normalizedScore,
      normalizedMaxScore,
      scoreBeforeLatePenalty: asNumber(value.scoreBeforeLatePenalty) ?? normalizedScore,
      isPass: typeof value.isPass === "boolean" ? value.isPass : null,
      latePenaltyApplied: value.latePenaltyApplied === true,
      latePenaltyPercent: asNumber(value.latePenaltyPercent),
      normalizedResult: asJsonObject(value.normalizedResult) ?? {}
    }
  ];
}

function gradeEditConflict() {
  return new AppError(
    409,
    "GRADE_EDIT_CONFLICT",
    "This grade changed after the review dialog was opened. Reload the latest grading record before saving again."
  );
}

function gradedAttemptSnapshot(candidate: GradedAttemptCandidate) {
  return {
    attemptId: candidate.attemptId,
    attemptNumber: candidate.attemptNumber,
    rawScore: candidate.rawScore,
    rawMaxScore: candidate.rawMaxScore,
    normalizedScore: candidate.normalizedScore,
    normalizedMaxScore: candidate.normalizedMaxScore,
    scoreBeforeLatePenalty: candidate.scoreBeforeLatePenalty,
    isPass: candidate.isPass,
    latePenaltyApplied: candidate.latePenaltyApplied,
    latePenaltyPercent: candidate.latePenaltyPercent,
    normalizedResult: candidate.normalizedResult
  };
}

function dedupeCandidatesByAttempt(candidates: GradedAttemptCandidate[]) {
  const byAttempt = new Map<string, GradedAttemptCandidate>();
  candidates.forEach((candidate) => {
    byAttempt.set(candidate.attemptId, candidate);
  });
  return [...byAttempt.values()].filter((candidate) => candidate.attemptId);
}

function scoreRatio(candidate: GradedAttemptCandidate) {
  return candidate.normalizedMaxScore <= 0 ? 0 : candidate.normalizedScore / candidate.normalizedMaxScore;
}

function byAttemptNumber(left: GradedAttemptCandidate, right: GradedAttemptCandidate) {
  return left.attemptNumber - right.attemptNumber;
}

function roundGrade(value: number) {
  return Math.round(value * 10000) / 10000;
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function asJsonObject(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function readAttemptTeacherFeedback(value: unknown): Record<string, unknown> | null {
  const feedback = asJsonObject(asJsonObject(value)?.teacherFeedback);
  return feedback
    && typeof feedback.kind === "string"
    && typeof feedback.feedbackRef === "string"
    && typeof feedback.feedbackVersion === "number"
    ? feedback
    : null;
}

function stringArray(value: unknown) {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

function asNumber(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function studentDeletedMetadata(attempt: Record<string, unknown>): Record<string, unknown> {
  const metadata = asJsonObject(attempt.metadata) ?? {};
  const result = Object.fromEntries(["submittedAnswers", "submittedSourceCode", "submittedFiles"].flatMap((key) =>
    metadata[key] === undefined ? [] : [[key, metadata[key]]]));
  if (metadata.submittedState) {
    const definition = typeof attempt.pluginKey === "string" ? getActivityPlugin(attempt.pluginKey)?.activities[0] : undefined;
    result.submittedState = definition?.studentResponseState?.(asJsonObject(metadata.submittedState) ?? {}) ?? {};
  }
  return result;
}

/** Replacement grants are core-owned authorization, never plugin/learner input metadata. */
function attemptInputMetadata(value: unknown) {
  const { replacementAllowed: _allowed, replacementOfAttemptId: _replacement, submittedStageDeadline: _stageDeadline, submittedStageId: _stageId, ...metadata } = asJsonObject(value) ?? {};
  return metadata;
}
