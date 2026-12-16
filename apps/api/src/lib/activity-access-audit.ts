import { randomUUID } from "node:crypto";
import type { ActivityAccessDenialReason, ActivityAccessEventType, CurrentUser } from "@cognelo/contracts";
import { AppError, logSystemFailure, recordActivityAccessEvent } from "@cognelo/core";

type Scope = { user: CurrentUser; courseId: string; groupId: string; activityId: string };
type RecordAccess = (type: ActivityAccessEventType, denialReason?: ActivityAccessDenialReason) => Promise<void>;

const denialReasons: Partial<Record<string, ActivityAccessDenialReason>> = {
  GROUP_ACTIVITY_NOT_AVAILABLE: "unavailable",
  GROUP_ACTIVITY_HIDDEN: "hidden",
  ACTIVITY_CONTENT_CLOSED: "closed",
  SAFE_EXAM_BROWSER_REQUIRED: "seb_required",
  SAFE_EXAM_BROWSER_PROOF_INVALID: "seb_rejected",
  SAFE_EXAM_BROWSER_LAUNCH_INVALID: "seb_rejected",
  SAFE_EXAM_BROWSER_LAUNCH_SCOPE_INVALID: "seb_rejected",
  SAFE_EXAM_BROWSER_LAUNCH_USER_MISMATCH: "seb_rejected"
};

export async function withActivityAccessAudit(
  request: Request,
  scope: Scope,
  handler: (record: RecordAccess) => Promise<Response>,
  options: { activation?: boolean } = {}
) {
  const value = new URL(request.url).searchParams.get("entryId");
  const entryId = value && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value)
    ? value
    : options.activation ? randomUUID() : null;
  if (!entryId) return handler(async () => {});

  const record: RecordAccess = async (type, denialReason) => {
    try {
      await recordActivityAccessEvent({ ...scope, entryId, type, denialReason });
    } catch (error) {
      // The access audit must not interrupt an exam or change a permission decision.
      logSystemFailure(error, "SYS-001", "ACTIVITY_ACCESS_AUDIT_FAILED", 500);
    }
  };
  try {
    return await handler(record);
  } catch (error) {
    if (error instanceof AppError) {
      const reason = denialReasons[error.code] ?? (error.status === 403 ? "denied" : undefined);
      if (reason) await record("activity_access_blocked", reason);
    }
    throw error;
  }
}
