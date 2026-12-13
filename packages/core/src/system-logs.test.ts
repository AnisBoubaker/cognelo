import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SystemLogEventSchema, type CurrentUser } from "@cognelo/contracts";
import { decryptLogDetail, failureLogType, systemLogRow } from "./system-log-events";
import { parseSystemJournal } from "./system-log-journal";
import { getSystemLogDetails, listSystemLogs, systemLogDates } from "./system-logs";

const db = vi.hoisted(() => ({ findMany: vi.fn(), findUnique: vi.fn() }));
vi.mock("@cognelo/db", () => ({ prisma: { systemLogEvent: db, applicationSettings: { findUnique: vi.fn(async () => ({ timeZone: "America/Toronto" })) } } }));
const admin = { roles: ["admin"] } as CurrentUser;
const event = SystemLogEventSchema.parse({ id: randomUUID(), occurredAt: "2026-12-12T19:00:00.000Z", type: "storage", code: "UPLOAD_STORAGE_UNAVAILABLE", systemCode: "SYS-006", httpStatus: 507 });
beforeEach(() => { vi.clearAllMocks(); vi.stubEnv("EMAIL_CREDENTIALS_ENCRYPTION_KEY", "a9".repeat(32)); });
afterEach(() => vi.unstubAllEnvs());

describe("administrator system logs", () => {
  it.each(["teacher", "student", "course_manager"])("rejects %s before reading events or revealing diagnostics", async role => {
    const user = { roles: [role] } as CurrentUser;
    await expect(listSystemLogs(user, {})).rejects.toMatchObject({ status: 403 });
    await expect(getSystemLogDetails(user, event.id)).rejects.toMatchObject({ status: 403 });
    expect(db.findMany).not.toHaveBeenCalled();
    expect(db.findUnique).not.toHaveBeenCalled();
  });
  it("uses three application-local calendar days across daylight saving time", () => {
    expect(systemLogDates("2026-03-09T03:30:00Z", "America/Toronto")).toEqual({
      from: "2026-03-06", to: "2026-03-08", start: new Date("2026-03-06T05:00Z"), end: new Date("2026-03-09T04:00Z")
    });
    expect(() => systemLogDates(event.occurredAt, "UTC", "2026-12-12", "2026-12-01")).toThrow();
  });
  it("filters before pagination and never selects raw diagnostics for the list", async () => {
    const row = systemLogRow(event, "sample private detail");
    db.findMany.mockResolvedValue(Array.from({ length: 51 }, () => ({ ...row, id: randomUUID() })));
    const page = await listSystemLogs(admin, { from: "2026-12-12", to: "2026-12-12", type: "storage" });
    const query = db.findMany.mock.calls[0][0];
    expect(query.where).toEqual({ occurredAt: { gte: new Date("2026-12-12T05:00Z"), lt: new Date("2026-12-13T05:00Z") }, type: "storage" });
    expect(query.select).not.toHaveProperty("rawDetails");
    expect(page.events).toHaveLength(50);
    expect(page.events[0]).not.toHaveProperty("rawDetails");
    expect(page.next?.beforeId).toBe(page.events[49].id);
    await listSystemLogs(admin, { from: page.from, to: page.to, type: "storage", ...page.next });
    expect(db.findMany.mock.calls[1][0].where.OR[1]).toEqual({ occurredAt: row.occurredAt, id: { lt: page.next?.beforeId } });
  });
  it("reveals the original recorded text on request and binds encryption to the event", async () => {
    const raw = "Error: example\n    at mockHandler\n  token: 'fixture-secret', answer: '<script>test</script>'";
    const row = systemLogRow(event, raw);
    expect(row.rawDetails).not.toContain("fixture-secret");
    db.findUnique.mockResolvedValue(row);
    await expect(getSystemLogDetails(admin, event.id)).resolves.toEqual({ details: raw });
    expect(() => decryptLogDetail(randomUUID(), row.rawDetails!)).toThrow();
    vi.stubEnv("EMAIL_CREDENTIALS_ENCRYPTION_KEY", "");
    expect(systemLogRow(event, raw).rawDetails).toBeNull();
    expect(failureLogType("SYS-006", "UPLOAD_STORAGE_UNAVAILABLE")).toBe("storage");
  });
  it("imports only the chosen unit, associates stack continuations, and preserves event identities on retry", async () => {
    const unit = "instance1-api.service";
    async function* journal() {
      const messages = [
        ["old", unit, "system_error { systemCode: 'SYS-006', code: 'UPLOAD_STORAGE_UNAVAILABLE' } Error: Upload storage is low."],
        ["stack", unit, "    at handIn (server.js:12)"],
        ["private", "other.service", "    other instance data"],
        ["unrelated", unit, "course_event submitted"],
        ["new", unit, "system_error " + JSON.stringify(event) + " Error: recorded detail"]
      ];
      for (const [cursor, service, message] of messages) yield JSON.stringify({ __CURSOR: cursor, _SYSTEMD_UNIT: service, _PID: "10", __REALTIME_TIMESTAMP: "1797102000000000", MESSAGE: message });
    }
    async function read() {
      const rows = [];
      for await (const row of parseSystemJournal(journal(), unit)) rows.push(row);
      return rows;
    }
    const rows = await read();
    expect(rows).toHaveLength(2);
    expect(rows[0].raw).toContain("at handIn");
    expect(rows[0].raw).not.toContain("other instance");
    expect(rows[1]).toEqual({ event, raw: "Error: recorded detail" });
    expect(await read()).toEqual(rows);
  });
});
