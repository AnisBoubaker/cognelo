import { resolvePluginAutomaticGrading, type TestGradingTarget } from "@cognelo/activity-sdk/server";
import type { CurrentUser, GradingTeamScope, TestGradingProgress } from "@cognelo/contracts";
import { prisma, type Prisma } from "@cognelo/db";
import { AppError } from "./errors";
import { getCourseGradebook, recordActivityAttemptAiFeedback, recordActivityAttemptGradingResult, synchronizeActivitySharedGrading } from "./gradebook";
import { commitPreparedAiGrading, prepareAiGradingAttempt, type AiGradingGuidance, type PreparedAiGrading } from "./ai-grading-preparation";
import { assertGradingTeamAttempts, gradingTeamParticipants } from "./gradebook-team-scope";
import { getActivityGradingReviews, requestActivityGradingReview } from "./grading-review";

export type TestUnit = { attemptId: string; name: string; groupId: string; targets: TestGradingTarget[]; teamScope?: GradingTeamScope };
const changed = () => new AppError(409, "TEST_GRADING_CHANGED", "The homework submission, team or grade changed. Refresh and run the tests again.");

export async function planTestGrading(user: CurrentUser, courseId: string, activityId: string, ids: string[], scope?: GradingTeamScope,
  components?: string[], templates: string[] = []) {
  const gradebook = await getCourseGradebook(user, courseId, { activityId, groupId: scope?.groupId });
  const rows = gradebook.rows.filter(row => row.assessmentMode === "summative" && (!scope || row.team?.id === scope.teamId));
  const type = rows[0]?.activityTypeKey;
  const provider = type && resolvePluginAutomaticGrading(type);
  if (!provider || !provider.stagedTests) throw changed();
  const candidates = rows.flatMap(row => {
    const submitted = row.attempts.filter(a => a.assessmentMode === "summative" && ["submitted","graded"].includes(a.lifecycle));
    const a = submitted.find(a => a.attemptNumber === row.selectedAttemptNumber) ?? submitted.sort((a,b) => b.attemptNumber-a.attemptNumber)[0];
    return a ? [{ row, id: a.id, groupId: row.groupId, pluginAttemptRef: a.pluginAttemptRef }] : [];
  });
  const options = await provider.list({ user, courseId, activityId, attempts: candidates.map(({ id, groupId, pluginAttemptRef }) => ({ id, groupId, pluginAttemptRef })) });
  const tests = options.find(option => option.standaloneRegrade);
  if (!tests) throw new AppError(409, "TEST_GRADING_UNAVAILABLE", "No eligible automated tests are configured for these submissions.");
  if (components && (!components.includes(tests?.id ?? "") || components.some(id => !options.some(o => o.id === id)))) throw changed();
  if (scope && templates.length) await assertGradingTeamAttempts(courseId, activityId, scope, templates);
  const eligible = new Set(tests.attemptIds);
  if (ids.some(id => !eligible.has(id))) throw changed();
  const requested = new Set(ids);
  const teams = new Set(candidates.filter(c => requested.has(c.id) && c.row.team).map(c => c.row.team!.id));
  const units = new Map<string, TestUnit>();
  for (const { row, id, groupId, pluginAttemptRef } of candidates) {
    if (!eligible.has(id) || !(requested.has(id) || row.team && teams.has(row.team.id))) continue;
    if (templates.includes(id)) throw new AppError(409, "TEST_GRADING_TEAM_TEMPLATE", "A team being graded cannot also supply a grading example.");
    const key = row.team ? `team:${groupId}:${row.team.id}` : `student:${id}`;
    const unit = units.get(key) ?? { attemptId: id, groupId, targets: [], name: row.team ? `${row.team.title} · ${row.groupTitle}` : row.participantName,
      ...(row.team && { teamScope: { teamId: row.team.id, groupId } }) };
    unit.targets.push({ attemptId: id, groupId, pluginAttemptRef, componentIds: requested.has(id) ? components?.filter(key =>
      key !== tests.id && options.some(o => o.id === key && o.attemptIds.includes(id))) : undefined });
    units.set(key, unit);
  }
  return { activityTypeKey: type, units: [...units.values()] };
}

export async function testTargetVersions(courseId: string, activityId: string, unit: TestUnit, db: Prisma.TransactionClient = prisma) {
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

export async function publishTestUnit(user: CurrentUser, courseId: string, run: { id: string; activityId: string }, type: string, unit: TestUnit, tx: Prisma.TransactionClient) {
  const stored = await tx.stagedTestResult.findUniqueOrThrow({ where: { runId_attemptId: { runId: run.id, attemptId: unit.attemptId } } });
  return publishPayload(user, courseId, run.activityId, type, unit, stored.payload as TestPayload, tx);
}

type TestPayload = { versions: unknown; payload: Record<string, unknown>; rubrics?: PreparedAiGrading[] };
export async function prepareTestPayload(user: CurrentUser, courseId: string, activityId: string, type: string, unit: TestUnit,
  signal: AbortSignal, report: (event: TestGradingProgress) => Promise<void>, guidance: AiGradingGuidance = {}) {
  const provider = resolvePluginAutomaticGrading(type)?.stagedTests;
  if (!provider) throw changed();
  const versions = await testTargetVersions(courseId, activityId, unit);
  const prepared = await provider.prepare({ user, courseId, activityId, teamId: unit.teamScope?.teamId, targets: unit.targets, signal, report });
  const rubrics: PreparedAiGrading[] = [];
  if (!prepared.reviewReason) for (const target of unit.targets) {
    if (!target.componentIds?.length) continue;
    signal.throwIfAborted();
    rubrics.push(await prepareAiGradingAttempt(user, courseId, target.attemptId, { ...guidance, componentIds: target.componentIds },
      async () => signal.throwIfAborted(), prepared.feedbackByAttempt?.[target.attemptId], signal));
  }
  return { data: { versions, payload: prepared.payload, rubrics }, reviewReason: prepared.reviewReason };
}
async function publishPayload(user: CurrentUser, courseId: string, activityId: string, type: string, unit: TestUnit,
  { versions, payload, rubrics }: TestPayload, tx: Prisma.TransactionClient, reason = "Homework function tests") {
  if (JSON.stringify(versions) !== JSON.stringify(await testTargetVersions(courseId, activityId, unit, tx))) throw changed();
  const provider = resolvePluginAutomaticGrading(type)?.stagedTests;
  if (!provider) throw changed();
  const results = await provider.publish({ activityId, targets: unit.targets, payload,
    transaction: { query: (query,...args) => tx.$queryRaw(query,...args), execute: (query,...args) => tx.$executeRaw(query,...args) } });
  if (results.length !== unit.targets.length || unit.targets.some(t => !results.some(r => r.attemptId === t.attemptId))) throw changed();
  const receipts = new Map<string, { result: unknown; deferred?: string; componentSaved?: boolean; evaluation?: unknown }>();
  for (const { attemptId, result } of results) {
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
  for (const rubric of rubrics ?? []) {
    if (rubric.evaluations.some(e => e.evaluation.synchronizeSharedGrading !== false)) await synchronizeActivitySharedGrading(user, courseId, rubric.attemptId, tx);
  }
  return receipts;
}

/** Non-streaming callers retain their original response and the same team atomicity. */
export async function regradeTestUnit(user: CurrentUser, courseId: string, activityId: string, attemptId: string, team: GradingTeamScope | undefined, signal: AbortSignal, reason?: string, guidance?: AiGradingGuidance) {
  const plan = await planTestGrading(user, courseId, activityId, [attemptId], team, guidance?.componentIds, guidance?.templateAttemptIds).catch(error => {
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
