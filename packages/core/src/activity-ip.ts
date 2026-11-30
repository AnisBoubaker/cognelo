import { AsyncLocalStorage } from "node:async_hooks";
import { BlockList } from "node:net";
import { ActivityIpPolicySchema, normalizeIpAddress, type CurrentUser, type EvaluationFlag } from "@cognelo/contracts";
import { getActivityDefinition } from "@cognelo/activity-sdk";
import { prisma, type Prisma } from "@cognelo/db";
import { assignmentAttemptExpiresAt, assignmentTimeLimitMinutes } from "./activity-assignment-policy";
import { activityAssessmentStageAssignment } from "./activity-submission-stages";
import { assertCanGradeGroup } from "./authorization";
import { AppError } from "./errors";

const requestIp = new AsyncLocalStorage<string | null>();
const record = (value: unknown): Record<string, unknown> => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
export function trustedActivityClientIp(headers: Pick<Headers, "get">) {
  const value = process.env.AUTH_TRUST_PROXY === "true" ? headers.get("x-cognelo-client-ip") : null;
  return value ? normalizeIpAddress(value) : null;
}
export function withActivityRequestIp<T>(address: string | null, action: () => T): T {
  return requestIp.run(address ? normalizeIpAddress(address) : null, action);
}
export function activityIpPolicy(metadata: unknown) {
  return ActivityIpPolicySchema.parse(record(record(metadata).allGroupsAssignment).ipPolicy ?? {});
}
export function ipAddressAllowed(address: string, ranges: readonly string[]) {
  const normalized = normalizeIpAddress(address);
  if (!normalized) return false;
  const allowed = new BlockList();
  for (const range of ranges) {
    const [network, prefix] = range.split("/");
    if (network.includes(":") === normalized.includes(":")) allowed.addSubnet(network, Number(prefix), network.includes(":") ? "ipv6" : "ipv4");
  }
  return allowed.check(normalized, normalized.includes(":") ? "ipv6" : "ipv4");
}
export function assertActivityIpCanStart(metadata: unknown) {
  const policy = activityIpPolicy(metadata);
  if (!policy.restrictAccess) return;
  const address = requestIp.getStore();
  if (!address) throw new AppError(403, "ACTIVITY_IP_UNVERIFIED", "Your IP address could not be verified. Contact your teacher before starting this activity.");
  if (!ipAddressAllowed(address, policy.allowedRanges)) throw new AppError(403, "ACTIVITY_IP_RESTRICTED", "Your current IP address is outside the allowed ranges for this activity.");
}
export async function recordActivityIp(database: Prisma.TransactionClient | typeof prisma, groupActivityId: string, participantId: string, metadata: unknown) {
  const address = requestIp.getStore();
  if (!address || !activityIpPolicy(metadata).signalChanges) return;
  await database.activityIpObservation.createMany({ data: [{ groupActivityId, participantId, address }], skipDuplicates: true });
}

/** Only learner work creates observations; completed-history and preview reads stay read-only. */
export async function checkActivityIpEntry(userId: string, assignment: {
  id: string; groupId: string; availableUntil: Date | null; metadata: unknown;
  activity: { id: string; metadata: unknown; activityType: { key: string } };
}) {
  const policy = activityIpPolicy(assignment.activity.metadata);
  if (!policy.signalChanges && !policy.restrictAccess) return;
  const participant = await prisma.courseGroupParticipant.findFirst({ where: { groupId: assignment.groupId, userId, role: "student" }, select: { id: true } });
  if (!participant) return;
  const latest = await prisma.activityAttempt.findFirst({ where: { groupActivityId: assignment.id, participantId: participant.id, lifecycle: { not: "deleted" } },
    orderBy: { attemptNumber: "desc" }, select: { lifecycle: true, startedAt: true } });
  if (latest && latest.lifecycle !== "started") return;
  const duration = assignmentTimeLimitMinutes(assignment.metadata);
  const definition = getActivityDefinition(assignment.activity.activityType.key);
  const explicitStart = assignment.activity.activityType.key === "test" || (duration !== null && definition?.assessmentFlow !== "deferred");
  if (!latest && explicitStart) return;
  if (!latest && (await prisma.gradebookItem.findUnique({ where: { groupActivityId: assignment.id }, select: { gradesReleased: true } }))?.gradesReleased) return;
  const effective = latest ? await activityAssessmentStageAssignment(assignment.activity, assignment) : assignment;
  const deadline = latest ? assignmentAttemptExpiresAt(latest.startedAt, assignmentTimeLimitMinutes(effective.metadata), effective.availableUntil) : assignment.availableUntil;
  if (deadline && deadline.getTime() <= Date.now()) return;
  if (!latest) assertActivityIpCanStart(assignment.activity.metadata);
  if (!policy.signalChanges || !requestIp.getStore()) return;
  await recordActivityIp(prisma, assignment.id, participant.id, assignment.activity.metadata);
}

type FlagRow = { activityId: string; groupId: string; participantId: string };
export async function getActivityIpFlags(user: CurrentUser, courseId: string, rows: readonly FlagRow[]) {
  const result = new Map<string, EvaluationFlag[]>();
  if (!rows.length) return result;
  const activities = await prisma.activity.findMany({ where: { courseId, id: { in: [...new Set(rows.map(row => row.activityId))] } }, select: { id: true, metadata: true } });
  const enabled = activities.filter(activity => activityIpPolicy(activity.metadata).signalChanges).map(activity => activity.id);
  if (!enabled.length) return result;
  const targets = rows.filter(row => enabled.includes(row.activityId));
  for (const groupId of new Set(targets.map(row => row.groupId))) await assertCanGradeGroup(user, courseId, groupId);
  const keys = new Set(targets.map(row => `${row.activityId}:${row.groupId}:${row.participantId}`));
  const observations = await prisma.activityIpObservation.findMany({ where: {
    groupActivity: { activityId: { in: enabled }, group: { courseId } }, participantId: { in: targets.map(row => row.participantId) }
  }, select: { address: true, participantId: true, groupActivity: { select: { activityId: true, groupId: true } } } });
  const addresses = new Map<string, Set<string>>();
  for (const observation of observations) {
    const key = `${observation.groupActivity.activityId}:${observation.groupActivity.groupId}:${observation.participantId}`;
    if (!keys.has(key)) continue;
    const seen = addresses.get(key) ?? new Set<string>();
    seen.add(observation.address); addresses.set(key, seen);
  }
  for (const [key, seen] of addresses) {
    if (seen.size < 2) continue;
    result.set(key, [{ kind: "possible_unauthorized_assistance", reasonCode: "multiple_ip_addresses", messages: {
      en: `This student used ${seen.size} different IP addresses while working on this activity.`,
      fr: `Cet étudiant a utilisé ${seen.size} adresses IP différentes pendant cette activité.`,
      zh: `此学生完成此活动期间使用了 ${seen.size} 个不同的 IP 地址。`,
      ar: `استخدم هذا الطالب ${seen.size} من عناوين IP المختلفة أثناء العمل على هذا النشاط.`
    } }]);
  }
  return result;
}
