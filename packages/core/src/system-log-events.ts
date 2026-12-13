import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from "node:crypto";
import { inspect } from "node:util";
import type { SystemErrorCode, SystemLogEvent, SystemLogType } from "@cognelo/contracts";
import { prisma } from "@cognelo/db";
import { AppError } from "./errors";

const detailLimit = 64 * 1024;
export function boundedLogDetail(text: string) {
  return Buffer.byteLength(text) <= detailLimit ? text : Buffer.from(text).subarray(0, detailLimit).toString("utf8") + "\n[… truncated]";
}

function logKey() {
  const key = process.env.EMAIL_CREDENTIALS_ENCRYPTION_KEY;
  return key && /^[a-f\d]{64}$/i.test(key) ? Buffer.from(key, "hex") : null;
}

export function encryptedLogDetail(id: string, raw: string) {
  const key = logKey();
  if (!key || !raw) return null;
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(`cognelo-system-log-v1:${id}`));
  const ciphertext = Buffer.concat([cipher.update(boundedLogDetail(raw), "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), ciphertext].map(b => b.toString("base64url")).join(".");
}

export function decryptLogDetail(id: string, value: string) {
  const key = logKey();
  if (!key) throw new AppError(503, "CREDENTIAL_KEY_REQUIRED", "The instance encryption key is unavailable.");
  try {
    const [iv, tag, encrypted] = value.split(".").map(part => Buffer.from(part, "base64url"));
    const decipher = createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAAD(Buffer.from(`cognelo-system-log-v1:${id}`));
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString("utf8");
  } catch {
    throw new AppError(503, "CREDENTIAL_UNAVAILABLE", "The recorded diagnostic could not be decrypted.");
  }
}

export function failureLogType(systemCode: SystemErrorCode, code: string): SystemLogType {
  if (["SYS-002", "SYS-003", "SYS-004", "SYS-005"].includes(systemCode)) return "database";
  if (/STORAGE|DISK/.test(code)) return "storage";
  if (/JUDGE0|RUNNER|^EXECUTION_SERVICE/.test(code)) return "runner";
  if (/^AI_|^MODEL_|^EMBEDDING_/.test(code)) return "ai";
  if (/^EMAIL_|^SMTP_/.test(code)) return "email";
  return "server";
}

export function systemLogRow(event: SystemLogEvent, raw: string) {
  return { ...event, occurredAt: new Date(event.occurredAt), rawDetails: encryptedLogDetail(event.id, raw) };
}

// The journal is the fallback during a database outage. Keep error reporting
// independent of the connection pool and bound outstanding best-effort writes.
let pendingWrites = 0;
export function captureSystemLog(type: SystemLogType, code: string, raw: string, systemCode: SystemErrorCode | null = null, httpStatus: number | null = null): SystemLogEvent {
  const event = { id: randomUUID(), occurredAt: new Date().toISOString(), type,
    code: /^[A-Z][A-Z0-9_]{0,95}$/.test(code) ? code : "INTERNAL_ERROR", systemCode, httpStatus };
  if (pendingWrites < 32) {
    pendingWrites++;
    void persist().catch(() => { /* The original journal event remains available for import. */ }).finally(() => { pendingWrites--; });
  }
  async function persist() {
    await prisma.systemLogEvent.create({ data: systemLogRow(event, raw) });
  }
  return event;
}

export function logSystemFailure(error: unknown, systemCode: SystemErrorCode, code: string, status: number) {
  const raw = boundedLogDetail(inspect(error, { colors: false, depth: 8, maxStringLength: detailLimit, customInspect: false, getters: false }));
  const event = captureSystemLog(failureLogType(systemCode, code), code, raw, systemCode, status);
  console.error("system_error", JSON.stringify(event), error);
}
