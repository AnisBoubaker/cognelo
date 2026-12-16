import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CurrentUser } from "@cognelo/contracts";

const mocks = vi.hoisted(() => ({ record: vi.fn(), logFailure: vi.fn() }));
vi.mock("@cognelo/core", async (importOriginal) => ({
  ...await importOriginal<typeof import("@cognelo/core")>(),
  recordActivityAccessEvent: mocks.record,
  logSystemFailure: mocks.logFailure
}));

import { AppError } from "@cognelo/core";
import { withActivityAccessAudit } from "./activity-access-audit";

const scope = { user: { id: "student", roles: ["student"] } as CurrentUser, courseId: "course", groupId: "section", activityId: "activity" };
const entryId = "550e8400-e29b-41d4-a716-446655440000";

describe("learner access audit", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.record.mockResolvedValue(undefined);
  });

  it("leaves background reads out of the access history", async () => {
    await withActivityAccessAudit(new Request("http://localhost/activity"), scope, async (record) => {
      await record("activity_opened");
      return new Response();
    });
    expect(mocks.record).not.toHaveBeenCalled();
  });

  it("records only the public denial category and preserves the original decision", async () => {
    const denial = new AppError(403, "GROUP_ACTIVITY_HIDDEN", "PRIVATE");
    await expect(withActivityAccessAudit(new Request(`http://localhost/activity?entryId=${entryId}`), scope, async () => {
      throw denial;
    })).rejects.toBe(denial);
    expect(mocks.record).toHaveBeenCalledWith({ ...scope, entryId, type: "activity_access_blocked", denialReason: "hidden" });
  });

  it("records an activation without a page entry ID and preserves access when recording fails", async () => {
    mocks.record.mockRejectedValue(new Error("storage unavailable"));
    const response = new Response();
    await expect(withActivityAccessAudit(new Request("http://localhost/activity/seb/activate", { method: "POST" }), scope, async (record) => {
      await record("seb_activated");
      return response;
    }, { activation: true })).resolves.toBe(response);
    expect(mocks.record).toHaveBeenCalledWith({ ...scope, entryId: expect.any(String), type: "seb_activated", denialReason: undefined });
    expect(mocks.logFailure).toHaveBeenCalledWith(expect.any(Error), "SYS-001", "ACTIVITY_ACCESS_AUDIT_FAILED", 500);
  });
});
