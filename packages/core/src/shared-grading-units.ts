import { resolvePluginAutomaticGrading, resolvePluginSharedGrading, type TestGradingTarget, type TestReviewRecovery } from "@cognelo/activity-sdk/server";
import type { CurrentUser, GradingTeamScope, TestGradingProgress } from "@cognelo/contracts";
import { prisma, type Prisma } from "@cognelo/db";
import { AppError } from "./errors";
import { hashAiFeedbackValue } from "./ai-feedback";
import { getCourseGradebook, recordActivityAttemptAiFeedback, recordActivityAttemptGradingResult, synchronizeActivitySharedGrading } from "./gradebook";
import { commitPreparedAiGrading, prepareAiGradingAttempt, type AiGradingGuidance, type PreparedAiGrading } from "./ai-grading-preparation";
import { assertGradingTeamAttempts, gradingTeamParticipants } from "./gradebook-team-scope";
import { getActivityGradingReviews, requestActivityGradingReview, resolveRecoveredTestReview } from "./grading-review";

export type GradingUnit = { attemptId: string; name: string; groupId: string; targets: TestGradingTarget[]; teamScope?: GradingTeamScope; sharedRubric?: string };
const changed = () => new AppError(409, "TEST_GRADING_CHANGED", "The homework submission, team or grade changed. Refresh and grade the hand-in again.");

export async function planGradingUnits(user: CurrentUser, courseId: string, activityId: string, ids: string[], options: {
  teamScope?: GradingTeamScope; componentIds?: string[]; templateAttemptIds?: string[]; includeTests?: boolean
} = {}) {
  const { teamScope: scope, componentIds: components, templateAttemptIds: templates = [], includeTests = true } = options;
  const gradebook = await getCourseGradebook(user, courseId, { activityId, groupId: scope?.groupId });
  const rows = gradebook.rows.filter(row => row.assessmentMode === "summative" && (!scope || row.team?.id === scope.teamId));
  const type = rows[0]?.activityTypeKey;
  const provider = type && resolvePluginAutomaticGrading(type);
  if (!provider || (includeTests ? !provider.stagedTests : !provider.sharedRubricComponentId || !components?.includes(provider.sharedRubricComponentId))) throw changed();
  const candidates = rows.flatMap(row => {
    const submitted = row.attempts.filter(a => a.assessmentMode === "summative" && ["submitted","graded"].includes(a.lifecycle));
    const a = submitted.find(a => a.attemptNumber === row.selectedAttemptNumber) ?? submitted.sort((a,b) => b.attemptNumber-a.attemptNumber)[0];
    return a ? [{ row, id: a.id, groupId: row.groupId, pluginAttemptRef: a.pluginAttemptRef }] : [];
  });
  const choices = await provider.list({ user, courseId, activityId, attempts: candidates.map(({ id, groupId, pluginAttemptRef }) => ({ id, groupId, pluginAttemptRef })) });
  const tests = choices.find(option => option.standaloneRegrade);
  if (includeTests && !tests) throw new AppError(409, "TEST_GRADING_UNAVAILABLE", "No eligible automated tests are configured for these submissions.");
  if (components && (includeTests && !components.includes(tests!.id) || components.some(id => !choices.some(o => o.id === id)))) throw changed();
  if (scope && templates.length) await assertGradingTeamAttempts(courseId, activityId, scope, templates);
  const selectedOptions = choices.filter(option => components?.includes(option.id));
  const shared = selectedOptions.find(option => option.id === provider.sharedRubricComponentId);
  const sharedIds = new Set(shared?.attemptIds);
  const eligible = new Set(includeTests ? tests!.attemptIds : selectedOptions.flatMap(option => option.attemptIds));
  if (ids.some(id => !eligible.has(id))) throw changed();
  const requested = new Set(ids);
  const sharedTeams = new Set(candidates.filter(c => requested.has(c.id) && c.row.team && sharedIds.has(c.id)).map(c => c.row.team!.id));
  const teams = includeTests ? new Set(candidates.filter(c => requested.has(c.id) && c.row.team).map(c => c.row.team!.id)) : sharedTeams;
  const units = new Map<string, GradingUnit>();
  for (const { row, id, groupId, pluginAttemptRef } of candidates) {
    const team = row.team && teams.has(row.team.id) ? row.team : undefined;
    const sharedRubric = team && sharedTeams.has(team.id) ? shared?.id : undefined;
    if (!eligible.has(id) || !(requested.has(id) || team)) continue;
    if (templates.includes(id)) throw new AppError(409, "TEST_GRADING_TEAM_TEMPLATE", "A team being graded cannot also supply a grading example.");
    const key = team ? `team:${groupId}:${team.id}` : `student:${id}`;
    const unit = units.get(key) ?? { attemptId: id, groupId, targets: [], name: team ? `${team.title} · ${row.groupTitle}` : row.participantName,
      ...(team && { teamScope: { teamId: team.id, groupId }, sharedRubric }) };
    unit.targets.push({ attemptId: id, groupId, pluginAttemptRef,
      componentIds: selectedOptions.filter(option => option.id !== tests?.id && option.attemptIds.includes(id) &&
        (requested.has(id) || option.id === sharedRubric)).map(option => option.id) });
    units.set(key, unit);
  }
  return { activityTypeKey: type, units: [...units.values()] };
}

async function gradingUnitVersions(courseId: string, activityId: string, unit: GradingUnit, db: Prisma.TransactionClient = prisma) {
  const ids = unit.targets.map(t => t.attemptId);
  if (unit.teamScope) {
    await assertGradingTeamAttempts(courseId, activityId, unit.teamScope, ids, db);
    const participant = await gradingTeamParticipants(courseId, activityId, unit.teamScope, db);
    const members = await db.activityAttempt.findMany({ where: { courseId, activityId, groupId: unit.groupId, participant,
      assessmentMode: "summative", lifecycle: { in: ["submitted", "graded"] } }, distinct: ["participantId"], select: { participantId: true } });
    if (members.length !== ids.length) throw changed();
  }
  const attempts = await db.activityAttempt.findMany({ where: { courseId, activityId, id: { in: ids },
    groupId: unit.groupId, assessmentMode: "summative", lifecycle: { in: ["submitted", "graded"] } }, orderBy: { id: "asc" },
    select: { id: true, updatedAt: true, gradebookItemId: true, participantId: true, pluginAttemptRef: true } });
  if (attempts.length !== ids.length || attempts.some(a => !unit.targets.some(t => t.attemptId === a.id && t.pluginAttemptRef === a.pluginAttemptRef))) throw changed();
  const grades = await db.grade.findMany({ where: { OR: attempts.map(a => ({ gradebookItemId: a.gradebookItemId, participantId: a.participantId })) },
    select: { updatedAt: true, gradebookItemId: true, participantId: true } });
  return attempts.map(a => [a.id, a.updatedAt.toISOString(), grades.find(g => g.gradebookItemId === a.gradebookItemId && g.participantId === a.participantId)?.updatedAt.toISOString() ?? null]);
}

export async function publishTestUnit(user: CurrentUser, courseId: string, run: { id: string; activityId: string }, type: string, unit: GradingUnit, tx: Prisma.TransactionClient) {
  const stored = await tx.stagedTestResult.findUniqueOrThrow({ where: { runId_attemptId: { runId: run.id, attemptId: unit.attemptId } } });
  return publishPayload(user, courseId, run.activityId, type, unit, stored.payload as TestPayload, tx);
}

type TestPayload = { versions: unknown; payload: Record<string, unknown>; rubrics?: PreparedAiGrading[] };
export type RubricPayload = { versions: unknown; rubrics: PreparedAiGrading[] };

async function prepareUnitRubrics(user: CurrentUser, courseId: string, unit: GradingUnit, signal: AbortSignal,
  guidance: AiGradingGuidance, staged?: {
    feedbackByAttempt?: Record<string, Record<string, unknown>>; reviewRecoveryByAttempt?: Record<string, TestReviewRecovery>;
  }) {
  const rubrics: PreparedAiGrading[] = [];
  const cache = unit.sharedRubric ? new Map<string, unknown>() : undefined;
  for (const target of unit.targets) {
    if (!target.componentIds?.length) continue;
    signal.throwIfAborted();
    rubrics.push(await prepareAiGradingAttempt(user, courseId, target.attemptId, { ...guidance, componentIds: target.componentIds },
      async () => signal.throwIfAborted(), { stagedFeedback: staged?.feedbackByAttempt?.[target.attemptId], signal, sharedRubricCache: cache,
        testReviewRecovery: staged?.reviewRecoveryByAttempt?.[target.attemptId] }));
  }
  return rubrics;
}

export async function prepareRubricUnit(user: CurrentUser, courseId: string, activityId: string, unit: GradingUnit, signal: AbortSignal, guidance: AiGradingGuidance) {
  const versions = await gradingUnitVersions(courseId, activityId, unit);
  return { versions, rubrics: await prepareUnitRubrics(user, courseId, unit, signal, guidance) };
}

/** Promote the shared component once, then stamp each prepared member with its published revision. */
async function publishSharedRubric(activityId: string, unit: GradingUnit, rubrics: PreparedAiGrading[], tx: Prisma.TransactionClient) {
  if (!unit.sharedRubric) return;
  const origin = unit.targets.find(t => t.componentIds?.includes(unit.sharedRubric!));
  const prepared = rubrics.find(r => r.attemptId === origin?.attemptId);
  const service = prepared && resolvePluginSharedGrading(prepared.activityTypeKey);
  if (!origin?.pluginAttemptRef || !prepared || !service) throw changed();
  const members = await service.synchronize({ activityId, groupId: unit.groupId, pluginAttemptRef: origin.pluginAttemptRef,
    feedback: prepared.evaluations[0].evaluation.feedback,
    transaction: { query: (query, ...args) => tx.$queryRaw(query, ...args), execute: (query, ...args) => tx.$executeRaw(query, ...args) } });
  for (const target of unit.targets) {
    const member = members.find(m => m.attemptId === target.attemptId);
    const evaluation = rubrics.find(r => r.attemptId === target.attemptId)?.evaluations[0]?.evaluation;
    if (!member || !evaluation || !target.componentIds?.includes(unit.sharedRubric)) throw changed();
    const merged = service.mergeFeedback(evaluation.feedback, member.component, member.revision, member.policyHash);
    evaluation.feedback = merged.feedback;
    evaluation.feedbackHash = hashAiFeedbackValue(merged.feedback);
    evaluation.gradingResult = merged.gradingResult;
  }
}

export async function publishRubricUnit(user: CurrentUser, courseId: string, activityId: string, unit: GradingUnit, staged: RubricPayload, tx: Prisma.TransactionClient) {
  if (JSON.stringify(staged.versions) !== JSON.stringify(await gradingUnitVersions(courseId, activityId, unit, tx))) throw changed();
  await publishSharedRubric(activityId, unit, staged.rubrics, tx);
  const receipts = new Map<string, { result: unknown; evaluation: PreparedAiGrading["evaluations"][number]["evaluation"] }>();
  for (const rubric of staged.rubrics) {
    const result = await commitPreparedAiGrading(user, courseId, rubric, tx, false);
    receipts.set(rubric.attemptId, { result, evaluation: rubric.evaluations[0].evaluation });
  }
  return receipts;
}

export async function prepareTestPayload(user: CurrentUser, courseId: string, activityId: string, type: string, unit: GradingUnit,
  signal: AbortSignal, report: (event: TestGradingProgress) => Promise<void>, guidance: AiGradingGuidance = {}) {
  const provider = resolvePluginAutomaticGrading(type)?.stagedTests;
  if (!provider) throw changed();
  const versions = await gradingUnitVersions(courseId, activityId, unit);
  const prepared = await provider.prepare({ user, courseId, activityId, teamId: unit.teamScope?.teamId, targets: unit.targets, signal, report });
  const rubrics = prepared.reviewReason ? [] : await prepareUnitRubrics(user, courseId, unit, signal, guidance, prepared);
  return { data: { versions, payload: prepared.payload, rubrics }, reviewReason: prepared.reviewReason };
}
async function publishPayload(user: CurrentUser, courseId: string, activityId: string, type: string, unit: GradingUnit,
  { versions, payload, rubrics }: TestPayload, tx: Prisma.TransactionClient, reason = "Homework function tests") {
  if (JSON.stringify(versions) !== JSON.stringify(await gradingUnitVersions(courseId, activityId, unit, tx))) throw changed();
  const provider = resolvePluginAutomaticGrading(type)?.stagedTests;
  if (!provider) throw changed();
  const results = await provider.publish({ activityId, targets: unit.targets, payload,
    transaction: { query: (query,...args) => tx.$queryRaw(query,...args), execute: (query,...args) => tx.$executeRaw(query,...args) } });
  if (results.length !== unit.targets.length || unit.targets.some(t => !results.some(r => r.attemptId === t.attemptId))) throw changed();
  if (rubrics?.length) await publishSharedRubric(activityId, unit, rubrics, tx);
  const receipts = new Map<string, { result: unknown; deferred?: string; componentSaved?: boolean; evaluation?: unknown }>();
  for (const { attemptId, result, reviewRecovery } of results) {
    if (reviewRecovery && !("deferred" in result)) await resolveRecoveredTestReview(tx, { attemptId, courseId, userId: user.id, recovery: reviewRecovery });
    const rubric = rubrics?.find(r => r.attemptId === attemptId);
    if (rubric) {
      const saved = await commitPreparedAiGrading(user, courseId, rubric, tx, false);
      receipts.set(attemptId, { result: saved, evaluation: rubric.evaluations[0].evaluation });
      continue;
    }
    if ("deferred" in result) {
      if (result.reviewRequired) await requestActivityGradingReview(user, { attemptId, review: result.reviewRequired }, tx);
      receipts.set(attemptId, { result: null, deferred: result.reason });
      continue;
    }
    const attempt = await tx.activityAttempt.findUniqueOrThrow({ where: { id: attemptId } });
    const grade = await tx.grade.findUnique({ where: { gradebookItemId_participantId: { gradebookItemId: attempt.gradebookItemId, participantId: attempt.participantId } } });
    const pending = (await getActivityGradingReviews([attemptId], tx)).length > 0;
    if (result.componentFeedback && (pending || grade?.isActive && ["manual","override"].includes(grade.source))) {
      await recordActivityAttemptAiFeedback(user, courseId, { attemptId, ...result.componentFeedback, allowUngradedFeedback: true, preserveFinalGradeOverride: true }, tx);
      receipts.set(attemptId, { result: null, componentSaved: true });
    } else {
      const saved = await recordActivityAttemptGradingResult(user, { attemptId, source: "regrade", rawScore: result.rawScore, rawMaxScore: result.rawMaxScore,
        expectedVersions: result.expectedVersions, isPass: result.isPass, rawResult: { feedback: result.feedback ?? {}, analyticsPayload: result.analyticsPayload ?? {} } as Prisma.InputJsonValue,
        normalizedResult: (result.metadata ?? {}) as Prisma.InputJsonValue, reason }, tx, false);
      receipts.set(attemptId, { result: saved });
    }
  }
  for (const rubric of unit.sharedRubric ? [] : rubrics ?? []) {
    if (rubric.evaluations.some(e => e.evaluation.synchronizeSharedGrading !== false)) await synchronizeActivitySharedGrading(user, courseId, rubric.attemptId, tx);
  }
  return receipts;
}

/** Non-streaming callers retain their original response and the same team atomicity. */
export async function regradeTestUnit(user: CurrentUser, courseId: string, activityId: string, attemptId: string, team: GradingTeamScope | undefined, signal: AbortSignal, reason?: string, guidance?: AiGradingGuidance) {
  const plan = await planGradingUnits(user, courseId, activityId, [attemptId], { ...guidance, teamScope: team }).catch(error => {
    if (error instanceof AppError && error.code === "TEST_GRADING_UNAVAILABLE") return null;
    throw error;
  });
  if (!plan) return { result: null, deferred: "No eligible function tests are configured for this homework." };
  const { activityTypeKey, units } = plan;
  const unit = units[0];
  if (units.length !== 1) throw changed();
  const { data } = await prepareTestPayload(user, courseId, activityId, activityTypeKey, unit, signal, async () => signal.throwIfAborted(), guidance);
  return prisma.$transaction(async tx => {
    signal.throwIfAborted();
    const result = (await publishPayload(user, courseId, activityId, activityTypeKey, unit, data, tx, reason)).get(attemptId);
    signal.throwIfAborted();
    if (!result) throw changed();
    return result;
  }, { isolationLevel: "Serializable", timeout: 30_000 });
}

export async function saveTestUnitReview(user: CurrentUser, courseId: string, activityId: string, attemptId: string, decision: unknown) {
  const { activityTypeKey, units } = await planGradingUnits(user, courseId, activityId, [attemptId]);
  const [unit] = units;
  const prepare = resolvePluginAutomaticGrading(activityTypeKey)?.stagedTests?.prepareManualReview;
  if (units.length !== 1 || !prepare) throw changed();
  const versions = await gradingUnitVersions(courseId, activityId, unit);
  const { payload, audit } = await prepare({ user, courseId, activityId, attemptId, teamId: unit.teamScope?.teamId, targets: unit.targets, decision });
  return prisma.$transaction(async tx => {
    const results = await publishPayload(user, courseId, activityId, activityTypeKey, unit, { versions, payload }, tx, "Teacher test case review");
    const result = results.get(attemptId);
    if (!result) throw changed();
    await tx.courseAuditEvent.create({ data: { courseId, actorUserId: user.id, eventType: "test_outcomes_reviewed",
      targetType: "ActivityAttempt", targetId: attemptId,
      nextValue: { ...audit, attemptIds: unit.targets.map(target => target.attemptId) } as Prisma.InputJsonValue } });
    return result;
  }, { isolationLevel: "Serializable", timeout: 30_000 }).catch(error => {
    if ((error as { code?: string }).code === "P2034" || (error as { meta?: { code?: string } }).meta?.code === "40001") throw changed();
    throw error;
  });
}

export async function regradeRubricUnit(user: CurrentUser, courseId: string, activityId: string, attemptId: string, signal: AbortSignal, guidance: AiGradingGuidance) {
  const { units } = await planGradingUnits(user, courseId, activityId, [attemptId], { ...guidance, includeTests: false });
  const [unit] = units;
  if (units.length !== 1) throw changed();
  const staged = await prepareRubricUnit(user, courseId, activityId, unit, signal, guidance);
  return prisma.$transaction(async tx => {
    signal.throwIfAborted();
    const result = (await publishRubricUnit(user, courseId, activityId, unit, staged, tx)).get(attemptId);
    signal.throwIfAborted();
    if (!result) throw changed();
    return result;
  }, { isolationLevel: "Serializable", timeout: 30_000 });
}
