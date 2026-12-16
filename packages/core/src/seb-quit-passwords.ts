import { createHash, randomInt, randomUUID } from "node:crypto";
import { SebQuitPasswordChangeSchema, type CurrentUser, type SebQuitPolicyInput } from "@cognelo/contracts";
import { prisma, type Prisma } from "@cognelo/db";
import { getTeachingGroupScope } from "./authorization";
import { decryptSebPassword, encryptSebPassword } from "./credentials";
import { AppError, forbidden, notFound } from "./errors";
import type { SafeExamBrowserScope } from "./safe-exam-browser";

const letters = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
const symbols = "!#$%&*+-=?@";

export function generateSebQuitPassword(length: number, includeSymbols: boolean) {
  const alphabet = includeSymbols ? letters + symbols : letters;
  const chars = Array.from({ length }, () => alphabet[randomInt(alphabet.length)]!);
  if (includeSymbols) chars[randomInt(length)] = symbols[randomInt(symbols.length)]!;
  return chars.join("");
}

export function sebQuitPasswordHash(password: string) {
  return createHash("sha256").update(password, "utf8").digest("hex");
}

function changed() {
  return new AppError(409, "SEB_QUIT_STALE", "The SEB password settings changed. Reload and try again.");
}

export async function hasSubmittedSebAttempt(scope: SafeExamBrowserScope, activatedAt: Date) {
  const { courseId, groupId, activityId, userId } = scope;
  const attempt = await prisma.activityAttempt.findFirst({
    where: {
      courseId, groupId, activityId, userId, assessmentMode: "summative", lifecycle: { not: "deleted" },
      participant: { userId, groupId, role: "student" }
    },
    orderBy: { attemptNumber: "desc" },
    select: { lifecycle: true, submittedAt: true }
  });
  return Boolean(attempt?.submittedAt && attempt.submittedAt >= activatedAt &&
    (attempt.lifecycle === "submitted" || attempt.lifecycle === "graded"));
}

// The assignment transaction already holds the activity row lock.
export async function saveSebQuitPolicy(tx: Prisma.TransactionClient, activityId: string, input: SebQuitPolicyInput | undefined, enabled: boolean) {
  const where = { activityId };
  const current = await tx.sebQuitPolicy.findUnique({ where });
  if (input && input.revision !== (current?.revision ?? null)) throw changed();
  if (input && !enabled) throw new AppError(400, "SEB_QUIT_UNAVAILABLE", "Require Safe Exam Browser before setting a quit password.");
  if (current?.individualLength && input && (input.mode !== "individual" ||
    input.length !== current.individualLength || input.includeSymbols !== current.includeSymbols)) {
    throw new AppError(409, "SEB_QUIT_LOCKED", "Change individual SEB passwords from the student menu.");
  }
  if (!input || current?.individualLength || (input.mode === "shared" && input.password === undefined)) {
    if (current && current.enabled !== enabled) await tx.sebQuitPolicy.update({ where, data: { enabled, revision: randomUUID() } });
    return;
  }
  if (input.mode === "shared" && !input.password?.trim()) {
    if (current) await tx.sebQuitPolicy.delete({ where });
    return;
  }
  const data = input.mode === "individual"
    ? { individualLength: input.length, includeSymbols: input.includeSymbols, sharedHash: null, enabled }
    : { individualLength: null, includeSymbols: false, sharedHash: sebQuitPasswordHash(input.password!), enabled };
  await tx.sebQuitPolicy.upsert({ where, create: { activityId, ...data }, update: { ...data, revision: randomUUID() } });
}

type IndividualPolicy = { activityId: string; individualLength: number; includeSymbols: boolean };
type StaffScope = { user: CurrentUser; courseId: string; activityId: string; groupId?: string };

function newPassword(policy: IndividualPolicy, participantId: string, replacement?: string) {
  const value = replacement ?? generateSebQuitPassword(policy.individualLength, policy.includeSymbols);
  return {
    activityId: policy.activityId, participantId, encrypted: encryptSebPassword(value, policy.activityId, participantId),
    passwordHash: sebQuitPasswordHash(value), revision: randomUUID()
  };
}

// All launches and roster exports use the same durable credential, including late enrollments.
// Unique constraints settle concurrent creation and prevent collisions within an activity.
async function ensurePasswords(policy: IndividualPolicy, participantIds: string[]) {
  const load = () => prisma.sebQuitPassword.findMany({
    where: { activityId: policy.activityId, participantId: { in: participantIds } }
  });
  let rows = await load();
  for (let retry = 0; rows.length < participantIds.length && retry < 4; retry++) {
    const present = new Set(rows.map(row => row.participantId));
    const data = participantIds.filter(id => !present.has(id)).map(id => newPassword(policy, id));
    await prisma.sebQuitPassword.createMany({ data, skipDuplicates: true });
    rows = await load();
  }
  if (rows.length !== participantIds.length) throw changed();
  return new Map(rows.map(row => [row.participantId, row]));
}

export async function getSebQuitPasswordHash(scope: SafeExamBrowserScope) {
  const { activityId, courseId, groupId, userId } = scope;
  const policy = await prisma.sebQuitPolicy.findFirst({ where: { activityId, activity: { courseId } } });
  if (!policy?.enabled) return null;
  if (!policy.individualLength) return policy.sharedHash;
  const participant = await prisma.courseGroupParticipant.findFirst({
    where: { groupId, userId, role: "student", group: { courseId, activities: { some: { activityId } } } }, select: { id: true }
  });
  if (!participant) throw forbidden();
  const passwords = await ensurePasswords({ ...policy, individualLength: policy.individualLength }, [participant.id]);
  return passwords.get(participant.id)!.passwordHash;
}

async function teacherRoster(scope: StaffScope, participantId?: string) {
  const { user, courseId, activityId, groupId } = scope;
  const groups = await getTeachingGroupScope(user, courseId, groupId);
  const policy = await prisma.sebQuitPolicy.findFirst({
    where: { activityId, activity: { courseId, testItem: null }, enabled: true },
    select: { activityId: true, revision: true, individualLength: true, includeSymbols: true,
      activity: { select: { title: true, course: { select: { title: true } } } } }
  });
  if (!policy?.individualLength) throw notFound("Individual SEB passwords");
  const students = await prisma.courseGroupParticipant.findMany({
    where: {
      role: "student", ...(participantId ? { id: participantId } : {}),
      group: { courseId, activities: { some: { activityId } } },
      ...(groups ? { groupId: { in: groups } } : {})
    },
    select: {
      id: true, firstName: true, lastName: true, email: true,
      user: { select: { firstName: true, lastName: true, name: true } },
      group: { select: { title: true } }
    },
    orderBy: [{ group: { title: "asc" } }, { lastName: "asc" }, { firstName: "asc" }, { id: "asc" }]
  });
  if (participantId && !students.length) throw forbidden();
  return { students, policy: { ...policy, individualLength: policy.individualLength } };
}

export async function getSebQuitRoster(scope: StaffScope, participantId?: string) {
  const { students, policy } = await teacherRoster(scope, participantId);
  const passwords = await ensurePasswords(policy, students.map(student => student.id));
  return {
    activity: policy.activity.title, course: policy.activity.course.title, revision: policy.revision,
    students: students.map(student => {
      const row = passwords.get(student.id)!;
      const name = [student.user?.firstName, student.user?.lastName].filter(Boolean).join(" ").trim() ||
        student.user?.name || [student.firstName, student.lastName].filter(Boolean).join(" ").trim() || student.email;
      return {
        id: student.id, name, email: student.email, group: student.group.title, revision: row.revision,
        password: decryptSebPassword(row.encrypted, scope.activityId, student.id)
      };
    })
  };
}

export async function changeSebQuitPassword(scope: StaffScope, input: unknown) {
  const { participantId, revision, password } = SebQuitPasswordChangeSchema.parse(input);
  const { policy } = await teacherRoster(scope, participantId);
  if (password !== undefined && !password.trim()) throw new AppError(400, "SEB_QUIT_BLANK", "Enter a non-blank password.");
  const next = newPassword(policy, participantId, password);
  try {
    await prisma.$transaction(async tx => {
      const { count } = await tx.sebQuitPassword.updateMany({
        where: {
          activityId: scope.activityId, participantId, revision, policy: { enabled: true, revision: policy.revision },
          participant: { role: "student", groupId: scope.groupId, group: { activities: { some: { activityId: scope.activityId } } } }
        },
        data: { encrypted: next.encrypted, passwordHash: next.passwordHash, revision: next.revision }
      });
      if (!count) throw changed();
      await tx.courseAuditEvent.create({ data: {
        courseId: scope.courseId, actorUserId: scope.user.id, eventType: "seb_quit_password_changed",
        targetType: "activity", targetId: scope.activityId, metadata: { participantId }
      } });
    });
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "P2002") {
      throw new AppError(409, "SEB_QUIT_DUPLICATE", "Choose another SEB password.");
    }
    throw error;
  }
  return { password: decryptSebPassword(next.encrypted, scope.activityId, participantId), revision: next.revision };
}
