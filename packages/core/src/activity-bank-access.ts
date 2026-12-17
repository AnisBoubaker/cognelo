import { randomUUID } from "node:crypto";
import { ActivityBankAccessChangeSchema, type ActivityBankRights, type CurrentUser } from "@cognelo/contracts";
import { prisma, type Prisma } from "@cognelo/db";
import { isAdmin, isCourseManager, isTeacher } from "./authorization";
import { AppError, forbidden, notFound } from "./errors";

const person = { id: true, name: true, email: true, firstName: true, lastName: true } as const;
const rights = { canEdit: true, canCreate: true, canDelete: true } as const;
type Bank = { ownerId: string; grants?: ActivityBankRights[] };
type Capability = "canManage" | "canRead" | keyof ActivityBankRights;

export function visibleBankFilter(user: CurrentUser): Prisma.ActivityBankWhereInput {
  if (isAdmin(user)) return {};
  if (!isCourseManager(user) && !isTeacher(user)) return { OR: [] };
  return { OR: [{ ownerId: user.id }, { grants: { some: { userId: user.id } } }] };
}

export function viewerGrant(user: CurrentUser) {
  return { where: { userId: user.id }, select: rights };
}

export function bankPermissions(user: CurrentUser, bank: Bank) {
  const isOwner = bank.ownerId === user.id;
  const eligible = isTeacher(user) || isCourseManager(user);
  const canManage = isAdmin(user) || (isOwner && eligible);
  const grant = eligible ? bank.grants?.[0] : undefined;
  const canEdit = canManage || Boolean(grant?.canEdit);
  return {
    isOwner, canManage, canRead: canManage || Boolean(grant), canEdit,
    canCreate: canManage || (canEdit && Boolean(grant?.canCreate)),
    canDelete: canManage || (canEdit && Boolean(grant?.canDelete))
  };
}

export async function requireBankAccess(user: CurrentUser, bankId: string, capability: Capability, db: Prisma.TransactionClient = prisma) {
  const bank = await db.activityBank.findUnique({
    where: { id: bankId }, select: { ownerId: true, grants: viewerGrant(user) }
  });
  if (!bank) throw notFound("Activity bank");
  const permissions = bankPermissions(user, bank);
  if (!permissions[capability]) throw forbidden();
  return { ...permissions, ownerId: bank.ownerId };
}

export function recordBankEvent(
  db: Prisma.TransactionClient, user: CurrentUser, bankId: string,
  action: "grant" | "change" | "revoke" | "create" | "edit" | "publish" | "duplicate" | "delete" |
    "moveIn" | "moveOut" | "placement" | "createFolder" | "editFolder" | "deleteFolder" | "owner" | "settings",
  target: { id: string; title: string }, metadata?: Prisma.InputJsonObject
) {
  return db.activityBankEvent.create({
    data: {
      bankId, actorId: user.id, actorName: user.name || [user.firstName, user.lastName].filter(Boolean).join(" ") || user.email,
      action, targetId: target.id, title: target.title, metadata
    }
  });
}

/** Background work must use today's roles even if it waited in the queue. */
export async function getBankVariationActor(userId: string): Promise<CurrentUser> {
  const account = await prisma.user.findFirst({
    where: { id: userId, isActive: true, emailVerifiedAt: { not: null }, mustChangePassword: false },
    select: { ...person, roles: { select: { role: { select: { key: true } } } } }
  });
  if (!account) throw forbidden();
  return { ...account, roles: account.roles.map(row => row.role.key as CurrentUser["roles"][number]) };
}

const eligibleCollaborator: Prisma.UserWhereInput = {
  isActive: true,
  roles: {
    some: { role: { key: { in: ["teacher", "course_manager"] } } },
    none: { role: { key: "admin" } }
  }
};

// A bank's owner has implicit access. Ownership transfers remove any grant for the new owner.
export const bankCollaboratorCount = {
  select: { grants: { where: { user: eligibleCollaborator } } }
};

export async function searchBankCollaborators(user: CurrentUser, bankId: string, query: string) {
  const { ownerId } = await requireBankAccess(user, bankId, "canManage");
  const term = query.trim();
  if (term.length < 2 || term.length > 160) return [];
  const words = term.split(/\s+/).slice(0, 8).map(word => word.replace(/[\\_%]/g, "\\$&"));
  return prisma.user.findMany({
    where: {
      ...eligibleCollaborator,
      id: { not: ownerId },
      bankGrants: { none: { bankId } },
      AND: words.map(contains => ({
        OR: ["email", "firstName", "lastName", "name"].map(field => ({ [field]: { contains, mode: "insensitive" } }))
      }))
    },
    select: person, take: 20, orderBy: [{ lastName: "asc" }, { firstName: "asc" }, { email: "asc" }]
  });
}

export async function getBankAccess(user: CurrentUser, bankId: string) {
  await requireBankAccess(user, bankId, "canManage");
  const { grants, _count } = await prisma.activityBank.findUniqueOrThrow({
    where: { id: bankId },
    select: {
      _count: bankCollaboratorCount,
      grants: {
        select: { ...rights, revision: true, user: { select: person } },
        orderBy: { user: { email: "asc" } }
      }
    }
  });
  return { grants, collaboratorCount: _count.grants };
}

export async function getBankEvents(user: CurrentUser, bankId: string, cursor?: string) {
  await requireBankAccess(user, bankId, "canManage");
  return prisma.activityBankEvent.findMany({
    where: { bankId }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 50,
    ...(cursor ? { cursor: { id: cursor, bankId }, skip: 1 } : {})
  });
}

export async function changeBankAccess(user: CurrentUser, bankId: string, input: unknown) {
  const { userId, revision, rights: next } = ActivityBankAccessChangeSchema.parse(input);
  await prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM "ActivityBank" WHERE id = ${bankId} FOR UPDATE`;
    const { ownerId } = await requireBankAccess(user, bankId, "canManage", tx);
    const where = { bankId_userId: { bankId, userId } };
    const previous = await tx.activityBankGrant.findUnique({ where, select: { ...rights, revision: true } });
    if ((previous?.revision ?? null) !== revision) {
      throw new AppError(409, "BANK_ACCESS_STALE", "Permissions have changed. Refresh and try again.");
    }
    if (!next && !previous) return;
    const target = await tx.user.findFirst({
      where: { id: userId, ...(next ? eligibleCollaborator : {}) }, select: person
    });
    if (!target || userId === ownerId) throw new AppError(400, "BANK_COLLABORATOR_INVALID", "Choose an active teacher or course designer.");
    if (next) {
      await tx.activityBankGrant.upsert({
        where, create: { bankId, userId, ...next }, update: { ...next, revision: randomUUID() }
      });
    } else {
      await tx.activityBankGrant.delete({ where });
    }
    const before = previous && { canEdit: previous.canEdit, canCreate: previous.canCreate, canDelete: previous.canDelete };
    await recordBankEvent(tx, user, bankId, next ? (previous ? "change" : "grant") : "revoke",
      { id: userId, title: target.name || target.email }, { before, after: next });
  });
}

export function recordBankPluginEdit(user: CurrentUser, bankId: string, activity: { id: string; title: string }, path: string) {
  return recordBankEvent(prisma, user, bankId, "edit", activity, { path });
}
