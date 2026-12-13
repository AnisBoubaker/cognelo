import { Temporal } from "@js-temporal/polyfill";
import { SystemLogEventSchema, SystemLogQuerySchema, type CurrentUser, type SystemLogPage } from "@cognelo/contracts";
import { prisma } from "@cognelo/db";
import { isAdmin } from "./authorization";
import { getApplicationTime } from "./application-time";
import { AppError, forbidden, notFound } from "./errors";
import { decryptLogDetail } from "./system-log-events";

export function systemLogDates(now: string, timeZone: string, from?: string, to?: string) {
  const today = Temporal.Instant.from(now).toZonedDateTimeISO(timeZone).toPlainDate();
  const last = to ? Temporal.PlainDate.from(to) : today;
  const first = from ? Temporal.PlainDate.from(from) : last.subtract({ days: 2 });
  if (Temporal.PlainDate.compare(first, last) > 0) throw new AppError(400, "INVALID_LOG_DATE_RANGE", "The end date must be on or after the start date.");
  return { from: first.toString(), to: last.toString(), start: new Date(first.toZonedDateTime(timeZone).epochMilliseconds),
    end: new Date(last.add({ days: 1 }).toZonedDateTime(timeZone).epochMilliseconds) };
}

export async function listSystemLogs(user: CurrentUser, input: unknown): Promise<SystemLogPage> {
  if (!isAdmin(user)) throw forbidden();
  const query = SystemLogQuerySchema.parse(input);
  const { serverNow, timeZone } = await getApplicationTime();
  const { from, to, start, end } = systemLogDates(serverNow, timeZone, query.from, query.to);
  const before = query.before && new Date(query.before);
  const rows = await prisma.systemLogEvent.findMany({
    where: { occurredAt: { gte: start, lt: end }, type: query.type,
      ...(before ? { OR: [{ occurredAt: { lt: before } }, { occurredAt: before, id: { lt: query.beforeId } }] } : {}) },
    orderBy: [{ occurredAt: "desc" }, { id: "desc" }], take: 51,
    select: { id: true, occurredAt: true, type: true, code: true, systemCode: true, httpStatus: true }
  });
  const events = rows.slice(0, 50).map(row => SystemLogEventSchema.parse({ ...row, occurredAt: row.occurredAt.toISOString() }));
  const last = events.at(-1);
  return { from, to, events, next: rows.length > events.length && last ? { before: last.occurredAt, beforeId: last.id } : null };
}

export async function getSystemLogDetails(user: CurrentUser, id: string) {
  if (!isAdmin(user)) throw forbidden();
  SystemLogEventSchema.shape.id.parse(id);
  const row = await prisma.systemLogEvent.findUnique({ where: { id }, select: { rawDetails: true } });
  if (!row) throw notFound("System log event");
  return { details: row.rawDetails === null ? null : decryptLogDetail(id, row.rawDetails) };
}
