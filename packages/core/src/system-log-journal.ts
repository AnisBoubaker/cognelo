import { createHash } from "node:crypto";
import { isSystemErrorCode, SystemLogEventSchema, type SystemLogEvent } from "@cognelo/contracts";
import { boundedLogDetail, failureLogType } from "./system-log-events";

type JournalEntry = { MESSAGE?: unknown; __REALTIME_TIMESTAMP?: unknown; __CURSOR?: unknown; _SYSTEMD_UNIT?: unknown; _PID?: unknown };
type ImportedEvent = { event: SystemLogEvent; raw: string };

function parseHeader(line: JournalEntry, message: string): ImportedEvent | null {
  const structured = /^(?:system_error|system_event) (\{"id":.*?\})(?: |$)/.exec(message);
  if (structured) {
    const result = SystemLogEventSchema.safeParse(JSON.parse(structured[1]));
    return result.success ? { event: result.data, raw: message.slice(structured[0].length) } : null;
  }
  if (typeof line.__CURSOR !== "string" || typeof line.__REALTIME_TIMESTAMP !== "string") return null;
  const date = new Date(Number(line.__REALTIME_TIMESTAMP) / 1000);
  if (!Number.isFinite(date.getTime())) return null;
  const occurredAt = date.toISOString();
  const id = createHash("sha256").update(line.__CURSOR).digest("hex");
  const legacy = /^system_error \{ systemCode: '(SYS-\d{3})', code: '([A-Z][A-Z0-9_]{0,95})' \}/.exec(message);
  if (legacy && isSystemErrorCode(legacy[1])) {
    return { event: { id, occurredAt, systemCode: legacy[1], code: legacy[2], type: failureLogType(legacy[1], legacy[2]), httpStatus: null }, raw: message };
  }
  if (message.startsWith('{"event":"auth_session_rejected"')) {
    const auth = JSON.parse(message);
    const result = SystemLogEventSchema.safeParse({ id: auth.logId ?? id, occurredAt, type: "session", code: String(auth.reason).toUpperCase(), systemCode: null, httpStatus: null });
    if (result.success) return { event: result.data, raw: message };
  }
  return null;
}

/** journalctl emits a separate record per stack line. Attach only contiguous
 * exception continuations from the same instance and process. */
export async function* parseSystemJournal(lines: AsyncIterable<string>, unit: string) {
  let current: ImportedEvent | null = null;
  let pid: unknown;
  for await (const text of lines) {
    const record = JSON.parse(text) as JournalEntry;
    const message = record.MESSAGE;
    if (record._SYSTEMD_UNIT === unit && typeof message === "string" && current && pid === record._PID && /^(?:\s|[}\]])/.test(message)) {
      if (current.raw.length < 65536) current.raw = boundedLogDetail(current.raw + "\n" + message);
      continue;
    }
    if (current) yield current;
    current = null;
    if (record._SYSTEMD_UNIT === unit && typeof message === "string") {
      pid = record._PID;
      current = parseHeader(record, message);
      if (current) current.raw = boundedLogDetail(current.raw);
    }
  }
  if (current) yield current;
}
