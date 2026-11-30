import { getActivityIpFlags } from "./activity-ip";
import { createHash } from "node:crypto";
import { prisma, type Prisma } from "@cognelo/db";
import { getActivityPluginForActivityType } from "@cognelo/activity-sdk";
import { EvaluationFlagSchema, EvaluationFlagDecisionSchema, EvaluationFlagDecisionInputSchema, type CurrentUser, type EvaluationFlag, type EvaluationFlagReview } from "@cognelo/contracts";
import { resolvePluginEvaluationFlagHandler, type PluginEvaluationFlagRow } from "@cognelo/activity-sdk/server";
import { assertCanGradeGroup, assertCanViewCourseGradebook } from "./authorization";
import { AppError, notFound } from "./errors";
import { recordAiFeedbackResearchEvent } from "./ai-feedback";
import { assignmentAssessmentMode, sanitizeStudentGradeFeedback } from "./gradebook";

type Row = {
  activityId: string; activityTypeKey: string; groupId: string; participantId: string; assessmentMode: string;
  feedback: Record<string, unknown> | null; gradeCompletionContext: { gradingResult: Record<string, unknown>; evaluationAttemptId?: string | null; evaluationFeedback?: { attemptId: string; feedback: Record<string, unknown> } };
  attempts: Array<{ id: string; lifecycle: string; assessmentMode: string; attemptNumber: number; pluginAttemptRef: string | null; submittedAt?: string | null }>;
};
export const evaluationFlagRowKey = (row: Pick<Row, "activityId" | "groupId" | "participantId">) => `${row.activityId}:${row.groupId}:${row.participantId}`;

/** Call with the host-authorized gradebook roster; no plugin-private tables or academic mutations. */
export async function getGradebookEvaluationFlags(user: CurrentUser, courseId: string, rows: readonly Row[]) {
  const groups = new Map<string, { activityTypeKey: string; rows: PluginEvaluationFlagRow[] }>();
  for (const row of rows) {
    if (row.assessmentMode !== "summative" || !resolvePluginEvaluationFlagHandler(row.activityTypeKey)) continue;
    const latest = row.attempts.filter(attempt => attempt.assessmentMode === "summative" && attempt.lifecycle !== "deleted").sort((a, b) => b.attemptNumber - a.attemptNumber)[0];
    if (!latest || !["submitted", "graded"].includes(latest.lifecycle)) continue;
    const group = groups.get(row.activityId) ?? { activityTypeKey: row.activityTypeKey, rows: [] };
    const attemptFeedback = row.gradeCompletionContext.evaluationFeedback;
    const gradeApplies = row.gradeCompletionContext.evaluationAttemptId === undefined || row.gradeCompletionContext.evaluationAttemptId === latest.id;
    group.rows.push({ participantId: row.participantId, groupId: row.groupId, attemptId: latest.id, pluginAttemptRef: latest.pluginAttemptRef,
      feedback: (gradeApplies ? row.feedback : null) ?? (attemptFeedback?.attemptId === latest.id ? attemptFeedback.feedback : null),
      gradingResult: gradeApplies ? row.gradeCompletionContext.gradingResult : {} });
    groups.set(row.activityId, group);
  }
  const result = await getActivityIpFlags(user, courseId, rows);
  await Promise.all([...groups].map(async ([activityId, group]) => {
    for (const groupId of new Set(group.rows.map(row => row.groupId))) await assertCanGradeGroup(user, courseId, groupId);
    const supplied = await resolvePluginEvaluationFlagHandler(group.activityTypeKey)!({ user, courseId, activityId, rows: group.rows });
    for (const row of group.rows) {
      const flags = (supplied[row.participantId] ?? []).slice(0, 10).map(flag => EvaluationFlagSchema.parse(flag));
      const key = evaluationFlagRowKey({ activityId, ...row });
      result.set(key, [...(result.get(key) ?? []), ...flags]);
    }
  }));
  return result;
}

const flagKind = "possible_unauthorized_assistance";
const actorSelection = { firstName: true, lastName: true, name: true } as const;
type DecisionRow = Prisma.ActivityEvaluationFlagDecisionGetPayload<{ include: { actor: { select: typeof actorSelection } } }>;
const object = (value: unknown): Record<string, unknown> => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
export function evaluationFlagSubmissionKey(attempt: Row["attempts"][number]) {
  return digest([attempt.id, attempt.pluginAttemptRef, attempt.submittedAt ?? null]);
}
function eligibleRows(rows: readonly Row[]) {
  return rows.flatMap(row => {
    if (row.assessmentMode !== "summative") return [];
    const attempt = row.attempts.filter(attempt => attempt.assessmentMode === "summative" && attempt.lifecycle !== "deleted").sort((a, b) => b.attemptNumber - a.attemptNumber)[0];
    return attempt && ["submitted", "graded"].includes(attempt.lifecycle) ? [{ row, attempt, submissionKey: evaluationFlagSubmissionKey(attempt) }] : [];
  });
}
function feedbackIdentity(row: Row, attemptId: string) {
  const selected = row.gradeCompletionContext.evaluationAttemptId;
  const gradeFeedback = selected === undefined || selected === attemptId ? object(row.gradeCompletionContext.gradingResult.studentFeedback) : {};
  const saved = row.gradeCompletionContext.evaluationFeedback;
  const feedback = typeof gradeFeedback.feedbackRef === "string" ? gradeFeedback : saved?.attemptId === attemptId ? saved.feedback : {};
  return { ref: typeof feedback.feedbackRef === "string" ? feedback.feedbackRef : null,
    version: typeof feedback.feedbackVersion === "number" ? feedback.feedbackVersion : null,
    hash: typeof feedback.feedbackHash === "string" ? feedback.feedbackHash : null };
}
function reviewState(row: Row, attempt: Row["attempts"][number], automaticFlags: EvaluationFlag[], decision: DecisionRow | null): EvaluationFlagReview {
  const source = evaluationFlagSubmissionKey(attempt);
  const automatic = [...automaticFlags].sort((a, b) => { const left = JSON.stringify(a), right = JSON.stringify(b); return left === right ? 0 : left < right ? -1 : 1; });
  const value = decision ? EvaluationFlagDecisionSchema.parse(decision.decision) : null;
  return { attemptId: attempt.id,
    revision: digest([source, automatic, feedbackIdentity(row, attempt.id), decision ? [decision.id, decision.version] : null]),
    automaticFlags: automatic, automaticFlagged: automatic.length > 0,
    effectiveFlagged: value === "flagged" || value !== "not_flagged" && automatic.length > 0,
    decision: decision && value ? { value, reason: decision.reason, at: decision.decidedAt.toISOString(),
      reviewerName: decision.actor ? [decision.actor.firstName, decision.actor.lastName].filter(Boolean).join(" ") || decision.actor.name : null } : null };
}
function effectiveFlags(review: EvaluationFlagReview): EvaluationFlag[] {
  if (!review.effectiveFlagged) return [];
  if (review.automaticFlags.length) return review.automaticFlags;
  return [{ kind: flagKind, reasonCode: "teacher_decision", messages: {
    en: "This result was flagged by a teacher.", fr: "Ce résultat a été signalé par un membre du personnel enseignant.",
    zh: "教师已标记此结果。", ar: "وضع المعلم علامة على هذه النتيجة."
  } }];
}

/** Core decisions also apply to activities with no automatic flag provider and no numeric grade. */
export async function getGradebookEvaluationFlagStates(user: CurrentUser, courseId: string, rows: readonly Row[]) {
  const candidates = eligibleRows(rows);
  const automatic = await getGradebookEvaluationFlags(user, courseId, rows);
  const result = new Map<string, { flags: EvaluationFlag[]; review?: EvaluationFlagReview }>([...automatic].map(([key, flags]) => [key, { flags }]));
  if (!candidates.length) return result;
  for (const groupId of new Set(candidates.map(item => item.row.groupId))) await assertCanGradeGroup(user, courseId, groupId);
  const decisions = await prisma.activityEvaluationFlagDecision.findMany({ where: { kind: flagKind, attemptId: { in: candidates.map(item => item.attempt.id) },
    submissionKey: { in: candidates.map(item => item.submissionKey) } }, include: { actor: { select: actorSelection } } });
  const decisionsBySource = new Map(decisions.map(decision => [`${decision.attemptId}:${decision.submissionKey}`, decision]));
  for (const { row, attempt, submissionKey } of candidates) {
    const decision = decisionsBySource.get(`${attempt.id}:${submissionKey}`) ?? null;
    const key = evaluationFlagRowKey(row), review = reviewState(row, attempt, automatic.get(key) ?? [], decision);
    result.set(key, { flags: effectiveFlags(review), review });
  }
  return result;
}

async function reviewContext(user: CurrentUser, courseId: string, attemptId: string, database: Prisma.TransactionClient | typeof prisma = prisma) {
  await assertCanViewCourseGradebook(user, courseId);
  const attempt = await database.activityAttempt.findFirst({ where: { id: attemptId, courseId },
    include: { activity: { select: { activityType: { select: { key: true } } } }, groupActivity: { select: { metadata: true } } } });
  if (!attempt) throw notFound("Activity attempt");
  await assertCanGradeGroup(user, courseId, attempt.groupId);
  if (attempt.assessmentMode !== "summative" || assignmentAssessmentMode(attempt.groupActivity.metadata) !== "summative" || !["submitted", "graded"].includes(attempt.lifecycle)) {
    throw new AppError(409, "EVALUATION_FLAG_SUBMISSION_REQUIRED", "Review flags only on a current submitted summative result.");
  }
  const latest = await database.activityAttempt.findFirst({ where: { gradebookItemId: attempt.gradebookItemId, participantId: attempt.participantId,
    assessmentMode: "summative", lifecycle: { not: "deleted" } }, orderBy: { attemptNumber: "desc" }, select: { id: true } });
  if (latest?.id !== attempt.id) throw new AppError(409, "EVALUATION_FLAG_SUBMISSION_CHANGED", "The student's current submission changed. Refresh the student results.");
  const grade = await database.grade.findUnique({ where: { gradebookItemId_participantId: { gradebookItemId: attempt.gradebookItemId, participantId: attempt.participantId } } });
  const gradeApplies = grade && grade.isActive !== false && (grade.selectedAttemptId === attempt.id || grade.selectedAttemptId === null && ["manual", "override"].includes(grade.source));
  const normalized = gradeApplies ? object(grade.normalizedResult) : {};
  const saved = object(object(attempt.metadata).teacherFeedback);
  const row: Row = { activityId: attempt.activityId, activityTypeKey: attempt.activity.activityType.key, groupId: attempt.groupId, participantId: attempt.participantId,
    assessmentMode: "summative", feedback: gradeApplies ? sanitizeStudentGradeFeedback(normalized) : null,
    gradeCompletionContext: { gradingResult: normalized, evaluationAttemptId: gradeApplies ? attempt.id : null,
      ...(typeof saved.kind === "string" ? { evaluationFeedback: { attemptId: attempt.id, feedback: saved } } : {}) },
    attempts: [{ id: attempt.id, lifecycle: attempt.lifecycle, assessmentMode: attempt.assessmentMode, attemptNumber: attempt.attemptNumber,
      pluginAttemptRef: attempt.pluginAttemptRef, submittedAt: attempt.submittedAt?.toISOString() ?? null }] };
  return { attempt, row, submissionKey: evaluationFlagSubmissionKey(row.attempts[0]) };
}
async function currentReview(user: CurrentUser, courseId: string, context: Awaited<ReturnType<typeof reviewContext>>, database: Prisma.TransactionClient | typeof prisma = prisma) {
  const { attempt, row, submissionKey } = context;
  const [automatic, decision] = await Promise.all([
    getGradebookEvaluationFlags(user, courseId, [row]),
    database.activityEvaluationFlagDecision.findUnique({ where: { attemptId_kind_submissionKey: { attemptId: attempt.id, kind: flagKind, submissionKey } }, include: { actor: { select: actorSelection } } })
  ]);
  return { review: reviewState(row, row.attempts[0], automatic.get(evaluationFlagRowKey(row)) ?? [], decision) };
}
export async function getEvaluationFlagReview(user: CurrentUser, courseId: string, attemptId: string) {
  return currentReview(user, courseId, await reviewContext(user, courseId, attemptId));
}
export async function saveEvaluationFlagDecision(user: CurrentUser, courseId: string, attemptId: string, input: unknown) {
  const parsed = EvaluationFlagDecisionInputSchema.parse(input);
  const initial = await reviewContext(user, courseId, attemptId);
  return prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${JSON.stringify([initial.attempt.gradebookItemId, initial.attempt.participantId])},0))`;
    await tx.$queryRaw`SELECT id FROM "ActivityAttempt" WHERE id=${attemptId} FOR UPDATE`;
    const context = await reviewContext(user, courseId, attemptId, tx);
    const { review: before } = await currentReview(user, courseId, context, tx);
    if (before.revision !== parsed.expectedRevision) throw new AppError(409, "EVALUATION_FLAG_DECISION_CHANGED", "The submission, automatic result or teacher decision changed. Reload the review and try again.");
    const { attempt, row, submissionKey } = context, at = new Date();
    const next = await tx.activityEvaluationFlagDecision.upsert({
      where: { attemptId_kind_submissionKey: { attemptId, kind: flagKind, submissionKey } },
      create: { attemptId, kind: flagKind, submissionKey, decision: parsed.decision, reason: parsed.reason, automaticSnapshot: before.automaticFlags as unknown as Prisma.InputJsonValue, actorUserId: user.id, decidedAt: at },
      update: { decision: parsed.decision, reason: parsed.reason, automaticSnapshot: before.automaticFlags as unknown as Prisma.InputJsonValue, actorUserId: user.id, decidedAt: at, version: { increment: 1 } },
      include: { actor: { select: actorSelection } }
    });
    const after = reviewState(row, row.attempts[0], before.automaticFlags, next);
    const outcome = parsed.decision === "automatic" ? "reset_to_automatic" : after.effectiveFlagged ? before.effectiveFlagged ? "confirmed" : "flagged" : before.effectiveFlagged ? "overruled" : "confirmed_not_flagged";
    await tx.courseAuditEvent.create({ data: { courseId, actorUserId: user.id, eventType: "evaluation_flag_decision_changed", targetType: "ActivityAttempt", targetId: attemptId,
      previousValue: { decision: before.decision?.value ?? "automatic", flagged: before.effectiveFlagged },
      nextValue: { decision: parsed.decision, flagged: after.effectiveFlagged, version: next.version },
      metadata: { kind: flagKind, reason: parsed.reason, outcome, automaticSnapshot: before.automaticFlags, submissionKey } as unknown as Prisma.InputJsonValue } });
    const identity = feedbackIdentity(row, attemptId);
    await recordAiFeedbackResearchEvent({ eventType: "evaluation_flag_teacher_decision", courseId, groupId: attempt.groupId, activityId: attempt.activityId,
      groupActivityId: attempt.groupActivityId, gradebookItemId: attempt.gradebookItemId, participantId: attempt.participantId, userId: attempt.userId,
      attemptId, actorUserId: user.id, pluginKey: getActivityPluginForActivityType(row.activityTypeKey)?.key ?? `core:${row.activityTypeKey}`,
      feedbackRef: identity.ref, feedbackVersion: identity.version, feedbackHash: identity.hash, assessmentMode: "summative", triggerKind: "teacher_flag_review", outcome,
      metadata: { kind: flagKind, submissionKey, decision: parsed.decision, reason: parsed.reason, version: next.version, decidedAt: at.toISOString(),
        automaticFlagged: before.automaticFlagged, automaticSnapshot: before.automaticFlags,
        previousDecision: before.decision?.value ?? "automatic", previousFlagged: before.effectiveFlagged, nextFlagged: after.effectiveFlagged } as unknown as Prisma.InputJsonValue
    }, tx);
    return { review: after };
  }, { timeout: 30_000, maxWait: 10_000 });
}
