import { randomUUID } from "node:crypto";
import { Prisma, prisma } from "@cognelo/db";
import { AiGradingActionSchema, AutomaticGradingOptionSchema, type AutomaticGradingOption, type CurrentUser, type AiGradingRunSummary, type GradingTeamScope } from "@cognelo/contracts";
import { assertGradingTeamAttempts } from "./gradebook-team-scope";
import { getActivityDefinition } from "@cognelo/activity-sdk";
import { getCourseAssessmentFeedbackPolicy } from "./ai-feedback";
import { assertCanGradeGroup, assertCanViewCourseGradebook } from "./authorization";
import { getActivityAttemptRegradeContexts, getCourseGradebook } from "./gradebook";
import { AppError, notFound } from "./errors";
import { prepareAiGradingAttempt, commitPreparedAiGrading, type PreparedAiGrading, type AiGradingGuidance } from "./ai-grading-preparation";
import { resolvePluginSharedGrading, resolvePluginAiFeedbackAdditionalActions, resolvePluginAutomaticGrading } from "@cognelo/activity-sdk/server";
import { synchronizeActivitySharedGrading } from "./gradebook";

type AiGradingRun = Prisma.AiGradingRunGetPayload<Record<string, never>>;
const LEASE_MS = 45_000;
type Entry = {
  attemptId: string; groupId: string; name: string;
  status: "pending" | "processing" | "completed" | "failed";
  token?: string; error?: string; prepared?: PreparedAiGrading;
  componentIds?: string[];
};
const entries = (run: AiGradingRun) => run.entries as unknown as Entry[];
const json = (value: unknown) => JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
const stopped = () => new AppError(409, "AI_GRADING_STOPPED", "The grading run has stopped. Review its completed copies.");

export async function getActivityAiGradingActions(user: CurrentUser, courseId: string, activityId: string, groupId?: string) {
  return (await getActivityGradingActions(user, courseId, activityId, groupId, false)).actions;
}

export async function getActivityGradingActions(user: CurrentUser, courseId: string, activityId: string, groupId?: string, includeOptions = true) {
  const gradebook = await getCourseGradebook(user, courseId, { activityId, ...(groupId ? { groupId } : {}) });
  const rows = gradebook.rows.filter(row => row.assessmentMode === "summative");
  const activityTypeKey = rows[0]?.activityTypeKey;
  const handler = activityTypeKey ? resolvePluginAiFeedbackAdditionalActions(activityTypeKey) : null;
  const scopedAttempts = (latestOnly: boolean) => rows.flatMap(row => {
    const submitted = row.attempts.filter(attempt => attempt.assessmentMode === "summative" && ["submitted", "graded"].includes(attempt.lifecycle))
      .sort((a, b) => b.attemptNumber - a.attemptNumber);
    const attempt = (latestOnly ? undefined : submitted.find(item => item.attemptNumber === row.selectedAttemptNumber)) ?? submitted[0];
    return attempt ? [{ id: attempt.id, groupId: row.groupId, pluginAttemptRef: attempt.pluginAttemptRef }] : [];
  });
  const attempts = handler ? scopedAttempts(true) : [];
  const allowed = new Set(attempts.map(attempt => attempt.id));
  const actions = (handler ? await handler.list({ user, courseId, activityId, attempts }) : []).map(action => AiGradingActionSchema.parse(action));
  if (new Set(actions.map(action => action.id)).size !== actions.length
    || actions.some(action => new Set(action.attemptIds).size !== action.attemptIds.length || action.attemptIds.some(id => !allowed.has(id)))) {
    throw new AppError(500, "AI_GRADING_ACTION_INVALID", "An assessment action returned invalid targets.");
  }
  const automaticGradingOptions: AutomaticGradingOption[] = [];
  if (!includeOptions || !activityTypeKey) return { actions, automaticGradingOptions };
  const selected = scopedAttempts(false);
  const attemptIds = selected.map(attempt => attempt.id);
  if (!selected.length) return { actions, automaticGradingOptions };
  const plugin = resolvePluginAutomaticGrading(activityTypeKey);
  if (plugin) {
    const options = (await plugin.list({ user, courseId, activityId, attempts: selected })).map(option => AutomaticGradingOptionSchema.parse(option));
    const selectedIds = new Set(attemptIds);
    if (new Set(options.map(option => option.id)).size !== options.length || options.some(option =>
      Boolean(plugin.evaluate) !== (option.kind === "component") || option.attemptIds.some(id => !selectedIds.has(id)))) {
      throw new AppError(500, "AUTOMATIC_GRADING_OPTIONS_INVALID", "The activity returned invalid grading options.");
    }
    return { actions, automaticGradingOptions: options };
  }
  const definition = getActivityDefinition(activityTypeKey);
  if (definition?.grading?.supportsRegrading) automaticGradingOptions.push({ id: "regrade", kind: "regrade", attemptIds });
  if (definition?.grading?.supportsAiFeedback && (await getCourseAssessmentFeedbackPolicy(user, courseId)).enabled) {
    automaticGradingOptions.push({ id: "ai", kind: "ai", attemptIds });
  }
  return { actions, automaticGradingOptions };
}

function summary(run: AiGradingRun): AiGradingRunSummary {
  const students = entries(run).map(({ attemptId, name, status, error }) => ({ attemptId, name, status, error: error ?? null }));
  return { id: run.id, activityId: run.activityId, status: run.status as AiGradingRunSummary["status"],
    stopReason: run.stopReason, students, total: students.length, completed: students.filter(s => s.status === "completed").length };
}

async function authorize(user: CurrentUser, courseId: string, run: AiGradingRun | null) {
  if (!run || run.courseId !== courseId || run.actorUserId !== user.id) throw notFound("AI grading run");
  await assertCanViewCourseGradebook(user, courseId);
  for (const groupId of new Set(entries(run).map(entry => entry.groupId))) await assertCanGradeGroup(user, courseId, groupId);
  return run;
}

async function locked(tx: Prisma.TransactionClient, id: string) {
  await tx.$queryRaw`SELECT id FROM "AiGradingRun" WHERE id = ${id} FOR UPDATE`;
  return tx.aiGradingRun.findUniqueOrThrow({ where: { id } });
}
async function expire(tx: Prisma.TransactionClient, run: AiGradingRun) {
  return run.status === "running" && Date.now() - run.heartbeatAt.getTime() >= LEASE_MS
    ? tx.aiGradingRun.update({ where: { id: run.id }, data: {
        status: "review", stopReason: "interrupted",
        entries: json(entries(run).map(entry => entry.status === "processing" ? { ...entry, status: "pending", token: undefined } : entry))
      } }) : run;
}

export async function createAiGradingRun(user: CurrentUser, courseId: string, activityId: string,
  input: AiGradingGuidance & { attemptIds: string[]; teamScope?: GradingTeamScope }) {
  if (!input.attemptIds.length || input.attemptIds.length > 500 || new Set(input.attemptIds).size !== input.attemptIds.length) {
    throw new AppError(400, "AI_GRADING_TARGETS_INVALID", "Choose between 1 and 500 distinct submissions.");
  }
  if (input.templateAttemptIds?.some(id => input.attemptIds.includes(id))) throw new AppError(400, "AI_BATCH_TEMPLATE_TARGET_MATCH", "Templates cannot be grading targets.");
  const contexts = await getActivityAttemptRegradeContexts(user, courseId, input.attemptIds);
  if (contexts.length !== input.attemptIds.length || contexts.some(c => c.activityId !== activityId || !["submitted", "graded"].includes(c.lifecycle))) {
    throw new AppError(400, "AI_GRADING_TARGETS_INVALID", "Every target must be a submitted copy of this activity.");
  }
  if (input.teamScope) await assertGradingTeamAttempts(courseId, activityId, input.teamScope, [
    ...new Set([...input.attemptIds, ...(input.templateAttemptIds ?? [])])
  ]);
  if (input.actionId) {
    const action = (await getActivityAiGradingActions(user, courseId, activityId)).find(action => action.id === input.actionId);
    if (!action || input.attemptIds.some(id => !action.attemptIds.includes(id))) throw new AppError(409, "AI_GRADING_ACTION_UNAVAILABLE", "This assessment action or its submissions changed. Refresh the results.");
  }
  const selectedComponents = new Map<string, string[]>();
  if (input.componentIds) {
    const plugin = resolvePluginAutomaticGrading(contexts[0].activityTypeKey);
    const choices = await plugin?.list({ user, courseId, activityId, attempts: contexts.map(context => ({
      id: context.attemptId, groupId: context.groupId, pluginAttemptRef: context.pluginAttemptRef ?? null
    })) });
    const eligible = choices?.filter(option => input.componentIds!.includes(option.id));
    if (input.actionId || !plugin?.evaluate || !eligible || eligible.length !== input.componentIds.length || input.attemptIds.some(id => !eligible.some(option => option.attemptIds.includes(id)))) {
      throw new AppError(409, "AUTOMATIC_GRADING_OPTION_UNAVAILABLE", "The grading options or submissions changed. Refresh the results.");
    }
    for (const id of input.attemptIds) selectedComponents.set(id, eligible.filter(option => option.attemptIds.includes(id)).map(option => option.id));
  }
  const attempts = await prisma.activityAttempt.findMany({ where: { id: { in: input.attemptIds }, courseId }, include: { participant: true } });
  if (new Set(attempts.map(attempt => `${attempt.gradebookItemId}:${attempt.participantId}`)).size !== attempts.length) {
    throw new AppError(400, "AI_GRADING_TARGETS_INVALID", "Choose one submission per student and section.");
  }
  const byId = new Map(attempts.map(attempt => [attempt.id, attempt]));
  const targets: Entry[] = input.attemptIds.map(id => {
    const attempt = byId.get(id)!;
    return { attemptId: id, groupId: attempt.groupId, name: `${attempt.participant.firstName} ${attempt.participant.lastName}`.trim() || attempt.participant.email, status: "pending",
      componentIds: selectedComponents.get(id) };
  });
  try {
    const run = await prisma.aiGradingRun.create({ data: { courseId, activityId, actorUserId: user.id,
      activeKey: `${user.id}:${activityId}`, entries: json(targets),
      guidance: json({ instructions: input.instructions, templateAttemptIds: input.templateAttemptIds, actionId: input.actionId, componentIds: input.componentIds, teamScope: input.teamScope }) } });
    return summary(run);
  } catch (error) {
    if ((error as { code?: string }).code === "P2002") throw new AppError(409, "AI_GRADING_RUN_PENDING", "Resolve the previous grading run before starting another one.");
    throw error;
  }
}

export async function getAiGradingRun(user: CurrentUser, courseId: string, id: string) {
  await authorize(user, courseId, await prisma.aiGradingRun.findUnique({ where: { id } }));
  return summary(await prisma.$transaction(async tx => expire(tx, await locked(tx, id))));
}
export async function getPendingAiGradingRun(user: CurrentUser, courseId: string, activityId: string) {
  await assertCanViewCourseGradebook(user, courseId);
  const run = await prisma.aiGradingRun.findUnique({ where: { activeKey: `${user.id}:${activityId}` } });
  return run ? getAiGradingRun(user, courseId, run.id) : null;
}

export async function processAiGradingRunAttempt(user: CurrentUser, courseId: string, id: string, attemptId: string) {
  await authorize(user, courseId, await prisma.aiGradingRun.findUnique({ where: { id } }));
  const token = randomUUID();
  const claimed = await prisma.$transaction(async tx => {
    const run = await expire(tx, await locked(tx, id));
    if (run.status !== "running") return null;
    const items = entries(run);
    const entry = items.find(item => item.attemptId === attemptId);
    if (!entry) throw notFound("Grading target");
    if (entry.status === "completed") return null; // Retry after a lost response never reruns the model.
    if (entry.status !== "pending" || items.some(item => item.status === "processing")) throw new AppError(409, "AI_GRADING_IN_PROGRESS", "Another copy is being graded.");
    entry.status = "processing"; entry.token = token;
    return tx.aiGradingRun.update({ where: { id }, data: { entries: json(items) } });
  });
  if (!claimed) return getAiGradingRun(user, courseId, id);
  const checkRunning = async () => {
    const run = await prisma.aiGradingRun.findUniqueOrThrow({ where: { id } });
    if (run.status !== "running" || Date.now() - run.heartbeatAt.getTime() >= LEASE_MS) throw stopped();
  };
  try {
    const guidance = claimed.guidance as (AiGradingGuidance & { teamScope?: GradingTeamScope }) | null;
    if (guidance?.teamScope) await assertGradingTeamAttempts(courseId, claimed.activityId, guidance.teamScope,
      [attemptId, ...new Set(guidance.templateAttemptIds)]);
    const planned = entries(claimed).find(entry => entry.attemptId === attemptId)?.componentIds;
    const prepared = await prepareAiGradingAttempt(user, courseId, attemptId, {
      ...guidance, ...(planned ? { componentIds: planned } : {})
    }, checkRunning);
    await prisma.$transaction(async tx => {
      const run = await expire(tx, await locked(tx, id));
      if (run.status !== "running") return;
      const items = entries(run); const entry = items.find(item => item.attemptId === attemptId);
      if (entry?.token !== token || entry.status !== "processing") return;
      entry.status = "completed"; entry.prepared = prepared; delete entry.token;
      await tx.aiGradingRun.update({ where: { id }, data: { entries: json(items) } });
    });
  } catch (error) {
    await prisma.$transaction(async tx => {
      const run = await expire(tx, await locked(tx, id));
      if (run.status !== "running") return;
      const items = entries(run); const entry = items.find(item => item.attemptId === attemptId);
      if (entry?.token !== token) return;
      entry.status = "failed"; delete entry.token;
      entry.error = error instanceof AppError ? error.message.slice(0, 1000) : "AI grading was interrupted. Previous grades are unchanged.";
      await tx.aiGradingRun.update({ where: { id }, data: { entries: json(items), status: "review", stopReason: "failed" } });
    });
  }
  return getAiGradingRun(user, courseId, id);
}

export async function actOnAiGradingRun(user: CurrentUser, courseId: string, id: string,
  action: "heartbeat" | "cancel" | "interrupt" | "keep" | "discard" | "finish") {
  await authorize(user, courseId, await prisma.aiGradingRun.findUnique({ where: { id } }));
  try {
    const result = await prisma.$transaction(async tx => {
      const run = await expire(tx, await locked(tx, id));
      if (["completed", "discarded"].includes(run.status)) return run;
      const items = entries(run);
      if (action === "heartbeat") return run.status === "running"
        ? tx.aiGradingRun.update({ where: { id }, data: { heartbeatAt: new Date() } }) : run;
      if (action === "cancel" || action === "interrupt") return tx.aiGradingRun.update({ where: { id }, data: {
        status: "review", stopReason: action === "cancel" ? "cancelled" : "interrupted",
        entries: json(items.map(entry => entry.status === "processing" ? { ...entry, status: "pending", token: undefined } : entry))
      } });
      if (action === "finish" && run.status !== "running") return run;
      if (action === "finish" && items.some(entry => entry.status !== "completed")) throw stopped();
      if (action === "keep" && run.status !== "review") throw stopped();
      if (action !== "discard") {
        const teamScope = (run.guidance as { teamScope?: GradingTeamScope } | null)?.teamScope;
        if (teamScope) await assertGradingTeamAttempts(courseId, run.activityId, teamScope, items.filter(item => item.status === "completed").map(item => item.attemptId), tx);
        for (const entry of items.filter(item => item.status === "completed").sort((a, b) => a.attemptId.localeCompare(b.attemptId))) {
          if (!entry.prepared) throw stopped();
          await commitPreparedAiGrading(user, courseId, entry.prepared, tx, false);
        }
        for (const entry of items.filter(item => item.status === "completed").sort((a, b) => a.attemptId.localeCompare(b.attemptId))) {
          if (entry.prepared && entry.prepared.evaluations.some(item => item.evaluation.synchronizeSharedGrading !== false)
            && resolvePluginSharedGrading(entry.prepared.activityTypeKey)) await synchronizeActivitySharedGrading(user, courseId, entry.attemptId, tx);
        }
      }
      await tx.courseAuditEvent.create({ data: { courseId, actorUserId: user.id, eventType: action === "discard" ? "ai_grading_run_discarded" : "ai_grading_run_kept",
        targetType: "AiGradingRun", targetId: id, nextValue: { attemptIds: items.filter(entry => entry.status === "completed").map(entry => entry.attemptId) } } });
      return tx.aiGradingRun.update({ where: { id }, data: { activeKey: null, status: action === "discard" ? "discarded" : "completed",
        entries: json(items.map(({ prepared: _prepared, token: _token, ...entry }) => entry)) } });
    }, { timeout: 30_000, maxWait: 10_000, isolationLevel: "Serializable" });
    return summary(result);
  } catch (error) {
    if (action === "keep" || action === "finish") await prisma.aiGradingRun.updateMany({ where: { id, status: { in: ["running", "review"] } }, data: { status: "review", stopReason: "conflict" } });
    throw error;
  }
}
