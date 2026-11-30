import { beforeEach, expect, it, vi } from "vitest";
import type { CurrentUser } from "@cognelo/contracts";
const db = vi.hoisted(() => ({
  activity: { findMany: vi.fn() }, gradebookItem: { findUnique: vi.fn() }, activityIpObservation: { createMany: vi.fn(), findMany: vi.fn() },
  courseGroupParticipant: { findFirst: vi.fn() }, activityAttempt: { findFirst: vi.fn() }
}));
const authorize = vi.hoisted(() => vi.fn());
vi.mock("@cognelo/db", () => ({ prisma: db }));
vi.mock("./authorization", () => ({ assertCanGradeGroup: authorize }));
import { assertActivityIpCanStart, getActivityIpFlags, ipAddressAllowed, checkActivityIpEntry, recordActivityIp, trustedActivityClientIp, withActivityRequestIp } from "./activity-ip";
const policy = (signalChanges = true, restrictAccess = false) => ({ allGroupsAssignment: { ipPolicy: {
  signalChanges, restrictAccess, allowedRanges: ["192.0.2.0/24", "2001:db8::/32"]
} } });
beforeEach(() => { vi.clearAllMocks(); vi.unstubAllEnvs(); db.gradebookItem.findUnique.mockResolvedValue({ gradesReleased: false }); });
it("matches ranges in each address family, including boundaries and canonical mapped IPv4", () => {
  expect(ipAddressAllowed("192.0.2.255", ["192.0.2.129/24"])).toBe(true);
  expect(ipAddressAllowed("192.0.3.0", ["192.0.2.0/24"])).toBe(false);
  expect(ipAddressAllowed("::ffff:192.0.2.1", ["192.0.2.0/24"])).toBe(true);
  expect(ipAddressAllowed("2001:db8:ffff::1", ["2001:db8::/32"])).toBe(true);
  expect(ipAddressAllowed("2001:db9::1", ["2001:db8::/32"])).toBe(false);
  expect(ipAddressAllowed("192.0.2.1", ["::/0"])).toBe(false);
  expect(ipAddressAllowed("2001:db8::1", ["0.0.0.0/0"])).toBe(false);
});
it("uses only an explicitly trusted proxy source and rejects unknown or disallowed starts", () => {
  const headers = new Headers({ "x-cognelo-client-ip": "192.0.2.1", "x-forwarded-for": "2001:db8::1" });
  expect(trustedActivityClientIp(headers)).toBeNull();
  vi.stubEnv("AUTH_TRUST_PROXY", "true");
  expect(trustedActivityClientIp(headers)).toBe("192.0.2.1");
  expect(withActivityRequestIp("192.0.2.1", () => assertActivityIpCanStart(policy(true, true)))).toBeUndefined();
  expect(() => withActivityRequestIp("198.51.100.1", () => assertActivityIpCanStart(policy(true, true)))).toThrow(expect.objectContaining({ code: "ACTIVITY_IP_RESTRICTED" }));
  expect(() => withActivityRequestIp(null, () => assertActivityIpCanStart(policy(true, true)))).toThrow(expect.objectContaining({ code: "ACTIVITY_IP_UNVERIFIED" }));
});
it("records normalized unique IPs and stops collecting when signalling is disabled", async () => {
  await withActivityRequestIp("::ffff:192.0.2.1", () => recordActivityIp(db as never, "assignment", "participant", policy()));
  expect(db.activityIpObservation.createMany).toHaveBeenCalledWith({ data: [{ groupActivityId: "assignment", participantId: "participant", address: "192.0.2.1" }], skipDuplicates: true });
  db.activityIpObservation.createMany.mockClear();
  await withActivityRequestIp("192.0.2.2", () => recordActivityIp(db as never, "assignment", "participant", policy(false)));
  expect(db.activityIpObservation.createMany).not.toHaveBeenCalled();
});
it("observes active work and omits completed-history reads", async () => {
  db.courseGroupParticipant.findFirst.mockResolvedValue({ id: "student" });
  db.activityAttempt.findFirst.mockResolvedValue({ lifecycle: "graded", startedAt: new Date() });
  const assignment = { id: "assignment", groupId: "section", metadata: {}, availableUntil: null, activity: { id: "activity", metadata: policy(), activityType: { key: "test" } } };
  await withActivityRequestIp("192.0.2.2", () => checkActivityIpEntry("user", assignment));
  expect(db.activityIpObservation.createMany).not.toHaveBeenCalled();
  db.activityAttempt.findFirst.mockResolvedValue({ lifecycle: "started", startedAt: new Date() });
  await withActivityRequestIp("192.0.2.2", () => checkActivityIpEntry("user", assignment));
  expect(db.activityIpObservation.createMany).toHaveBeenCalledOnce();
});
it("derives private teacher signals from current policy and only the authorized roster", async () => {
  db.activity.findMany.mockResolvedValue([{ id: "activity", metadata: policy() }]);
  db.activityIpObservation.findMany.mockResolvedValue([
    { participantId: "student", address: "192.0.2.1", groupActivity: { activityId: "activity", groupId: "section" } },
    { participantId: "student", address: "2001:db8::1", groupActivity: { activityId: "activity", groupId: "section" } },
    { participantId: "foreign", address: "192.0.2.3", groupActivity: { activityId: "activity", groupId: "other" } }
  ]);
  const user = { id: "teacher" } as CurrentUser, rows = [{ activityId: "activity", groupId: "section", participantId: "student" }];
  const flags = await getActivityIpFlags(user, "course", rows);
  expect(flags.get("activity:section:student")?.[0]).toMatchObject({ reasonCode: "multiple_ip_addresses", messages: { en: expect.stringContaining("2 different IP") } });
  expect(JSON.stringify([...flags])).not.toContain("192.0.2.1");
  expect(flags.size).toBe(1);
  db.activity.findMany.mockResolvedValue([{ id: "activity", metadata: policy(false) }]);
  expect((await getActivityIpFlags(user, "course", rows)).size).toBe(0);
});

it("checks an immediate untimed entry even when address-change signalling is off", async () => {
  db.courseGroupParticipant.findFirst.mockResolvedValue({ id: "student" });
  db.activityAttempt.findFirst.mockResolvedValue(null);
  const assignment = { id: "assignment", groupId: "section", metadata: {}, availableUntil: null,
    activity: { id: "activity", metadata: policy(false, true), activityType: { key: "mcq" } } };
  await expect(withActivityRequestIp("198.51.100.3", () => checkActivityIpEntry("user", assignment)))
    .rejects.toMatchObject({ code: "ACTIVITY_IP_RESTRICTED" });
  expect(db.activityIpObservation.createMany).not.toHaveBeenCalled();
});

it("stops observation after the activity window or active duration expires", async () => {
  db.courseGroupParticipant.findFirst.mockResolvedValue({ id: "student" });
  const assignment = { id: "assignment", groupId: "section", metadata: {}, availableUntil: new Date(Date.now()-60_000),
    activity: { id: "activity", metadata: policy(), activityType: { key: "mcq" } } };
  db.activityAttempt.findFirst.mockResolvedValue(null);
  await withActivityRequestIp("192.0.2.2", () => checkActivityIpEntry("user", assignment));
  db.activityAttempt.findFirst.mockResolvedValue({ lifecycle: "started", startedAt: new Date(Date.now()-120_000) });
  await withActivityRequestIp("192.0.2.2", () => checkActivityIpEntry("user", { ...assignment, availableUntil: null, metadata: { timeLimitMinutes: 1 } }));
  expect(db.activityIpObservation.createMany).not.toHaveBeenCalled();
});

it("keeps released manual-grade consultation read-only when no attempt was created", async () => {
  db.courseGroupParticipant.findFirst.mockResolvedValue({ id: "student" });
  db.activityAttempt.findFirst.mockResolvedValue(null);
  db.gradebookItem.findUnique.mockResolvedValue({ gradesReleased: true });
  const assignment = { id: "assignment", groupId: "section", metadata: {}, availableUntil: null,
    activity: { id: "activity", metadata: policy(true, true), activityType: { key: "mcq" } } };
  await withActivityRequestIp("198.51.100.3", () => checkActivityIpEntry("user", assignment));
  expect(db.activityIpObservation.createMany).not.toHaveBeenCalled();
});
