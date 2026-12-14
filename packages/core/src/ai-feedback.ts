import { getActivityGradingReviews, getGradebookGradingReviews, gradingReviewRevision } from "./grading-review";
import { createHash } from "node:crypto";
import { prisma, type Prisma } from "@cognelo/db";
import type { CurrentUser } from "@cognelo/contracts";
import { assertCanGradeGroup, assertCanManageCourse, assertCanViewCourse, assertCanViewCourseGradebook } from "./authorization";
import { AppError, notFound } from "./errors";

type JsonInput = Prisma.InputJsonValue;
const ATTEMPT_TEACHER_FEEDBACK_KEY = "teacherFeedback";

export type AiFeedbackResearchEventInput = {
  eventType: string;
  courseId: string;
  groupId?: string | null;
  activityId: string;
  groupActivityId?: string | null;
  gradebookItemId?: string | null;
  participantId?: string | null;
  userId?: string | null;
  attemptId?: string | null;
  actorUserId?: string | null;
  pluginKey: string;
  feedbackRef?: string | null;
  feedbackVersion?: number | null;
  assessmentMode: "formative" | "summative";
  triggerKind: string;
  provider?: string | null;
  model?: string | null;
  promptVersion?: string | null;
  schemaVersion?: string | null;
  submissionHash?: string | null;
  feedbackHash?: string | null;
  aiContribution?: number | null;
  outcome?: string | null;
  metadata?: JsonInput;
};

export async function recordAiFeedbackResearchEvent(input: AiFeedbackResearchEventInput, transaction?: Prisma.TransactionClient) {
  return (transaction ?? prisma).aiFeedbackResearchEvent.create({
    data: {
      ...input,
      metadata: input.metadata ?? {}
    }
  });
}

export async function listCourseAiFeedbackResearchEvents(user: CurrentUser, courseId: string) {
  await assertCanManageCourse(user, courseId);
  return prisma.aiFeedbackResearchEvent.findMany({
    where: { courseId },
    orderBy: [{ createdAt: "desc" }]
  });
}

export async function getCourseAssessmentFeedbackPolicy(user: CurrentUser, courseId: string) {
  await assertCanViewCourse(user, courseId);
  const course = await prisma.course.findUnique({ where: { id: courseId }, select: { metadata: true } });
  if (!course) throw notFound("Course");
  const metadata = asRecord(course.metadata);
  const aiSettings = asRecord(metadata.aiSettings);
  return {
    enabled: aiSettings.automaticFeedbackEnabled === true && typeof aiSettings.assessmentFeedbackAiAgentConnectionId === "string",
    automaticFeedbackEnabled: aiSettings.automaticFeedbackEnabled === true,
    assessmentFeedbackAiAgentConnectionId: typeof aiSettings.assessmentFeedbackAiAgentConnectionId === "string"
      ? aiSettings.assessmentFeedbackAiAgentConnectionId
      : null
  };
}

export function hashAiFeedbackValue(value: unknown) {
  return createHash("sha256").update(stableJson(value)).digest("hex");
}

export async function getTeacherAttemptAiFeedbackReview(user: CurrentUser, courseId: string, attemptId: string, transaction?: Prisma.TransactionClient) {
  const database = transaction ?? prisma;
  await assertCanViewCourseGradebook(user, courseId);
  const attempt = await database.activityAttempt.findFirst({
    where: { id: attemptId, courseId },
    include: {
      gradebookItem: { select: { id: true, gradesReleased: true } },
      participant: { select: { id: true, firstName: true, lastName: true, email: true } }
    }
  });
  if (!attempt) throw notFound("Activity attempt");
  await assertCanGradeGroup(user, courseId, attempt.groupId);
  if (attempt.lifecycle !== "submitted" && attempt.lifecycle !== "graded") {
    throw new AppError(409, "FEEDBACK_SUBMISSION_REQUIRED", "Feedback is available only after the learner submits the activity.");
  }
  const grade = await database.grade.findUnique({
    where: {
      gradebookItemId_participantId: {
        gradebookItemId: attempt.gradebookItemId,
        participantId: attempt.participantId
      }
    }
  });
  const latestForOverride = grade && grade.selectedAttemptId === null && ["manual", "override"].includes(grade.source)
    ? await database.activityAttempt.findFirst({ where: { groupActivityId: attempt.groupActivityId, participantId: attempt.participantId, lifecycle: { in: ["submitted", "graded"] } }, orderBy: { attemptNumber: "desc" }, select: { id: true } }) : null;
  const selectedGrade = grade?.isActive !== false && (grade?.selectedAttemptId === attempt.id || latestForOverride?.id === attempt.id) ? grade : null;
  const gradeFeedback = selectedGrade ? readStoredStudentFeedback(selectedGrade.normalizedResult) : {};
  const attemptFeedback = readAttemptTeacherFeedback(attempt.metadata);
  const feedback = isStoredTeacherFeedback(gradeFeedback)
    ? gradeFeedback
    : isStoredTeacherFeedback(attemptFeedback)
      ? attemptFeedback
      : null;
  const gradingReviews = await getActivityGradingReviews([attempt.id], database);
  const allReviews = await getGradebookGradingReviews(attempt.gradebookItemId, attempt.participantId, database);
  return {
    attemptId: attempt.id,
    gradingReviews,
    gradebookGradingReviews: allReviews,
    gradingReviewRevision: gradingReviewRevision(allReviews),
    gradeId: selectedGrade?.id ?? null,
    gradeUpdatedAt: selectedGrade?.updatedAt.toISOString() ?? null,
    gradeScore: selectedGrade?.normalizedScore ?? null,
    hasFinalOverride: !!selectedGrade && selectedGrade.selectedAttemptId === null && ["manual", "override"].includes(selectedGrade.source),
    gradesReleased: attempt.gradebookItem.gradesReleased,
    participant: {
      id: attempt.participant.id,
      name: [attempt.participant.firstName, attempt.participant.lastName].filter(Boolean).join(" ") || attempt.participant.email,
      email: attempt.participant.email
    },
    feedback
  };
}

export async function reviseTeacherAttemptAiFeedback(
  user: CurrentUser,
  courseId: string,
  attemptId: string,
  revisedFeedback: Record<string, unknown>,
  expectedFeedbackHash?: string | null,
  transaction?: Prisma.TransactionClient
) {
  const database = transaction ?? prisma;
  await assertCanViewCourseGradebook(user, courseId);
  const attempt = await database.activityAttempt.findFirst({
    where: { id: attemptId, courseId },
    include: { gradebookItem: { select: { id: true, gradesReleased: true } } }
  });
  if (!attempt) throw notFound("Activity attempt");
  await assertCanGradeGroup(user, courseId, attempt.groupId);
  if (attempt.lifecycle !== "submitted" && attempt.lifecycle !== "graded") {
    throw new AppError(409, "FEEDBACK_SUBMISSION_REQUIRED", "Feedback is available only after the learner submits the activity.");
  }
  const grade = await database.grade.findUnique({
    where: {
      gradebookItemId_participantId: {
        gradebookItemId: attempt.gradebookItemId,
        participantId: attempt.participantId
      }
    }
  });
  const latestForOverride = grade && grade.selectedAttemptId === null && ["manual", "override"].includes(grade.source)
    ? await database.activityAttempt.findFirst({ where: { groupActivityId: attempt.groupActivityId, participantId: attempt.participantId, lifecycle: { in: ["submitted", "graded"] } }, orderBy: { attemptNumber: "desc" }, select: { id: true } }) : null;
  const selectedGrade = grade?.isActive !== false && (grade?.selectedAttemptId === attempt.id || latestForOverride?.id === attempt.id) ? grade : null;
  const normalizedResult = asRecord(selectedGrade?.normalizedResult);
  const gradeFeedback = selectedGrade ? readStoredStudentFeedback(selectedGrade.normalizedResult) : {};
  const attemptFeedback = readAttemptTeacherFeedback(attempt.metadata);
  const currentFeedback = isStoredTeacherFeedback(gradeFeedback)
    ? gradeFeedback
    : isStoredTeacherFeedback(attemptFeedback)
      ? attemptFeedback
      : {};
  const hasCurrentFeedback = isStoredTeacherFeedback(currentFeedback);
  const currentFeedbackHash = hasCurrentFeedback
    ? typeof currentFeedback.feedbackHash === "string"
      ? currentFeedback.feedbackHash
      : hashAiFeedbackValue(currentFeedback)
    : null;
  if (expectedFeedbackHash !== undefined && currentFeedbackHash !== expectedFeedbackHash) {
    throw feedbackEditConflict();
  }
  const feedbackRef = hasCurrentFeedback
    ? String(currentFeedback.feedbackRef)
    : `teacher-feedback:${attempt.id}`;
  const feedbackVersion = hasCurrentFeedback
    ? Number(currentFeedback.feedbackVersion)
    : 1;
  const existingChallenge = hasCurrentFeedback
    ? await database.gradeChallenge.findFirst({
      where: {
        participantId: attempt.participantId,
        attemptId: attempt.id,
        OR: [
          { feedbackRef, feedbackVersion },
          { feedbackRef: { startsWith: "grade:" } }
        ]
      },
      orderBy: { createdAt: "desc" },
      select: { id: true }
    })
    : null;

  const now = new Date();
  const { teacherRevision, feedbackOrigin, previousFeedbackHash, feedbackHash, nextFeedback } = buildTeacherFeedbackRevision({ currentFeedback, revisedFeedback, feedbackRef, feedbackVersion, hasCurrentFeedback, now });
  const nextNormalizedResult = { ...normalizedResult, studentFeedback: nextFeedback };
  const gradeSnapshot = selectedGrade
    ? {
        attemptId: selectedGrade.selectedAttemptId,
        rawScore: selectedGrade.rawScore,
        rawMaxScore: selectedGrade.rawMaxScore,
        normalizedScore: selectedGrade.normalizedScore,
        normalizedMaxScore: selectedGrade.normalizedMaxScore,
        isPass: selectedGrade.isPass,
        source: selectedGrade.source
      }
    : { attemptId: attempt.id, lifecycle: attempt.lifecycle };

  const save = async (tx: Prisma.TransactionClient) => {
    const attemptUpdate = await tx.activityAttempt.updateMany({
      where: { id: attempt.id, updatedAt: attempt.updatedAt },
      data: {
        metadata: {
          ...asRecord(attempt.metadata),
          [ATTEMPT_TEACHER_FEEDBACK_KEY]: nextFeedback
        } as JsonInput
      }
    });
    if (attemptUpdate.count !== 1) throw feedbackEditConflict();
    let gradeUpdatedAt: string | null = null;
    if (selectedGrade) {
      const gradeUpdate = await tx.grade.updateMany({
        where: { id: selectedGrade.id, updatedAt: selectedGrade.updatedAt },
        data: {
          normalizedResult: nextNormalizedResult as JsonInput,
          metadata: {
            ...asRecord(selectedGrade.metadata),
            aiFeedbackRef: feedbackRef,
            aiFeedbackVersion: feedbackVersion,
            teacherFeedbackRevision: teacherRevision,
            reviewedByUserId: user.id,
            reviewedAt: now.toISOString()
          } as JsonInput
        }
      });
      if (gradeUpdate.count !== 1) throw feedbackEditConflict();
      const updatedGrade = await tx.grade.findUnique({ where: { id: selectedGrade.id }, select: { updatedAt: true } });
      gradeUpdatedAt = updatedGrade?.updatedAt.toISOString() ?? null;
    }
    await tx.gradeEvent.create({
      data: {
        gradeId: selectedGrade?.id ?? null,
        gradebookItemId: attempt.gradebookItemId,
        participantId: attempt.participantId,
        attemptId: attempt.id,
        actorUserId: user.id,
        eventType: "ai_feedback_recorded",
        previousValue: hasCurrentFeedback
          ? { ...gradeSnapshot, studentFeedback: currentFeedback } as JsonInput
          : gradeSnapshot as JsonInput,
        nextValue: { ...gradeSnapshot, studentFeedback: nextFeedback } as JsonInput,
        reason: hasCurrentFeedback ? "Teacher feedback revision" : "Teacher feedback authored",
        metadata: {
          action: hasCurrentFeedback ? "teacher_revision" : "teacher_authored",
          feedbackOrigin,
          feedbackRef,
          feedbackVersion,
          teacherRevision,
          ...(previousFeedbackHash ? { previousFeedbackHash } : {}),
          feedbackHash,
          gradesReleased: attempt.gradebookItem.gradesReleased,
          ...(existingChallenge ? { gradeChallengeId: existingChallenge.id, challengedFeedbackRevision: true } : {})
        } as JsonInput,
        createdAt: now
      }
    });
    await tx.aiFeedbackResearchEvent.create({
      data: {
        eventType: hasCurrentFeedback ? "feedback_teacher_revised" : "feedback_teacher_authored",
        courseId,
        groupId: attempt.groupId,
        activityId: attempt.activityId,
        groupActivityId: attempt.groupActivityId,
        gradebookItemId: attempt.gradebookItemId,
        participantId: attempt.participantId,
        userId: attempt.userId,
        attemptId: attempt.id,
        actorUserId: user.id,
        pluginKey: attempt.pluginKey,
        feedbackRef,
        feedbackVersion,
        feedbackHash,
        assessmentMode: "summative",
        triggerKind: "teacher_feedback_review",
        outcome: hasCurrentFeedback ? "revised" : "authored",
        metadata: {
          teacherRevision,
          feedbackOrigin,
          ...(previousFeedbackHash ? { previousFeedbackHash } : {}),
          gradesReleased: attempt.gradebookItem.gradesReleased,
          ...(selectedGrade ? { gradeId: selectedGrade.id } : {}),
          ...(existingChallenge ? { gradeChallengeId: existingChallenge.id, challengedFeedbackRevision: true } : {})
        } as JsonInput,
        createdAt: now
      }
    });
    return { gradeUpdatedAt };
  };
  const mutation = transaction ? await save(transaction) : await prisma.$transaction(save);

  return { feedback: nextFeedback, teacherRevision, feedbackHash, gradeUpdatedAt: mutation.gradeUpdatedAt,
    hasFinalOverride: Boolean(selectedGrade && latestForOverride?.id === attempt.id) };
}

function feedbackEditConflict() {
  return new AppError(
    409,
    "FEEDBACK_EDIT_CONFLICT",
    "This feedback changed after the review dialog was opened. Reload the latest feedback before saving again."
  );
}

function stableJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(stableJson).join(",")}]`;
  }
  if (value && typeof value === "object") {
    return `{${Object.entries(value as Record<string, unknown>)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, entry]) => `${JSON.stringify(key)}:${stableJson(entry)}`)
      .join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function readStoredStudentFeedback(value: unknown) {
  const feedback = asRecord(asRecord(value).studentFeedback);
  if (typeof feedback.feedbackRef === "string" && typeof feedback.feedbackVersion === "number") {
    return feedback;
  }
  const details = asRecord(feedback.details);
  if (typeof details.feedbackRef === "string" && typeof details.feedbackVersion === "number") {
    return {
      ...details,
      kind: feedback.kind,
      ...(typeof feedback.feedbackText === "string" ? { feedbackText: feedback.feedbackText } : {})
    };
  }
  return feedback;
}

function readAttemptTeacherFeedback(value: unknown) {
  return asRecord(asRecord(value)[ATTEMPT_TEACHER_FEEDBACK_KEY]);
}

function isStoredTeacherFeedback(value: Record<string, unknown>) {
  return typeof value.kind === "string"
    && typeof value.feedbackRef === "string"
    && typeof value.feedbackVersion === "number";
}

/** Shared revision metadata; immutable provider artifacts are never rewritten. */
export function buildTeacherFeedbackRevision({ currentFeedback, revisedFeedback, feedbackRef, feedbackVersion, hasCurrentFeedback, now }: {
  currentFeedback: Record<string, unknown>; revisedFeedback: Record<string, unknown>;
  feedbackRef: string; feedbackVersion: number; hasCurrentFeedback: boolean; now: Date;
}) {
  const teacherRevision = typeof currentFeedback.teacherRevision === "number"
    ? Math.max(0, Math.floor(currentFeedback.teacherRevision)) + 1
    : 1;
  const revisedContent = Object.fromEntries(Object.entries(revisedFeedback).filter(([key]) => ![
    "feedbackRef",
    "feedbackVersion",
    "feedbackHash",
    "challengeAllowed",
    "kind",
    "feedbackOrigin",
    "authoredByTeacher",
    "authoredAt",
    "teacherRevision",
    "reviewedByTeacher",
    "reviewedAt"
  ].includes(key)));
  const kind = hasCurrentFeedback && typeof currentFeedback.kind === "string"
    ? currentFeedback.kind
    : typeof revisedFeedback.kind === "string" && revisedFeedback.kind.trim()
      ? revisedFeedback.kind.trim()
      : "assessment_feedback";
  const feedbackOrigin = typeof currentFeedback.feedbackOrigin === "string"
    ? currentFeedback.feedbackOrigin
    : kind === "ai_assessment_feedback"
      ? "generated"
      : "teacher";
  const challengeAllowed = feedbackOrigin === "teacher" || (hasCurrentFeedback && currentFeedback.challengeAllowed === true);
  const feedbackForHash = {
    ...revisedContent,
    kind,
    feedbackRef,
    feedbackVersion,
    challengeAllowed
  };
  const previousFeedbackHash = hasCurrentFeedback && typeof currentFeedback.feedbackHash === "string"
    ? currentFeedback.feedbackHash
    : hasCurrentFeedback
      ? hashAiFeedbackValue(currentFeedback)
      : null;
  const feedbackHash = hashAiFeedbackValue(feedbackForHash);
  const nextFeedback = {
    ...revisedContent,
    kind,
    feedbackRef,
    feedbackVersion,
    feedbackHash,
    challengeAllowed,
    feedbackOrigin,
    ...(feedbackOrigin === "teacher" ? {
      authoredByTeacher: true,
      authoredAt: typeof currentFeedback.authoredAt === "string" ? currentFeedback.authoredAt : now.toISOString()
    } : {}),
    teacherRevision,
    reviewedByTeacher: true,
    reviewedAt: now.toISOString()
  };
  return { teacherRevision, feedbackOrigin, previousFeedbackHash, feedbackHash, nextFeedback };
}
