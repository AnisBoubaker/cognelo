import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  assertActivityTypePluginEnabled: vi.fn(),
  claimTestAttemptSubmission: vi.fn(),
  completeTestAttemptSubmission: vi.fn(),
  getTestItemExecutionContext: vi.fn(),
  getTestRuntime: vi.fn(),
  handler: vi.fn(),
  deferredHandler: vi.fn(),
  deferredResolver: vi.fn(),
  readJson: vi.fn(),
  requireUser: vi.fn(),
  releaseTestAttemptSubmission: vi.fn(),
  submitTestAttempt: vi.fn(),
  submitTestItemAttemptResult: vi.fn()
}));

vi.mock("@cognelo/activity-sdk/server", () => ({
  resolveCompositeExecutionSubmissionHandler: () => mocks.handler,
  resolveCompositeExecutionDeferredSubmissionHandler: mocks.deferredResolver
}));

vi.mock("@cognelo/core", () => ({
  AppError: class AppError extends Error {},
  assertActivityTypePluginEnabled: mocks.assertActivityTypePluginEnabled,
  claimTestAttemptSubmission: mocks.claimTestAttemptSubmission,
  completeTestAttemptSubmission: mocks.completeTestAttemptSubmission,
  getTestItemExecutionContext: mocks.getTestItemExecutionContext,
  getTestRuntime: mocks.getTestRuntime,
  releaseTestAttemptSubmission: mocks.releaseTestAttemptSubmission,
  submitTestAttempt: mocks.submitTestAttempt,
  submitTestItemAttemptResult: mocks.submitTestItemAttemptResult
}));

vi.mock("@/lib/http", () => ({
  handleRoute: async (handler: () => Promise<Response>) => handler(),
  json: (data: unknown, init?: ResponseInit) => Response.json(data, init),
  options: () => new Response(null, { status: 204 }),
  readJson: mocks.readJson,
  requireUser: mocks.requireUser
}));

vi.mock("@/lib/safe-exam-browser", () => ({ requireSafeExamBrowserAccess: vi.fn() }));

const { POST } = await import("./route");

describe("whole Test submission route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireUser.mockResolvedValue({ id: "student-1", roles: ["student"] });
    mocks.readJson.mockResolvedValue({ parentAttemptId: "parent-attempt-1", sessionId: "session-1" });
    mocks.claimTestAttemptSubmission.mockResolvedValue(true);
    mocks.deferredResolver.mockReturnValue(null);
    mocks.getTestRuntime.mockResolvedValue({
      attempt: { id: "parent-attempt-1", lifecycle: "started" },
      test: {
        items: [
          { id: "item-1", itemAttempt: { lifecycle: "started", state: { answers: { "question-1": ["choice-1"] } } } },
          { id: "item-2", itemAttempt: null }
        ]
      }
    });
    mocks.getTestItemExecutionContext.mockImplementation(async (_user, _courseId, _groupId, _activityId, _attemptId, testItemId) => ({
      assignedActivity: { metadata: {} },
      itemAttempt: testItemId === "item-1" ? { result: { state: { answers: { "question-1": ["choice-1"] } } } } : null,
      item: {
        activity: {
          id: `activity-${testItemId}`,
          bankActivityId: null,
          activityVersionId: null,
          title: `Activity ${testItemId}`,
          description: "",
          lifecycle: "published",
          config: {},
          metadata: {},
          activityType: { key: "mcq", name: "MCQ", description: "" }
        }
      }
    }));
    mocks.handler.mockImplementation(async ({ payload }) => ({
      state: payload,
      gradingResult: { rawScore: 1, rawMaxScore: 1 }
    }));
    mocks.submitTestItemAttemptResult.mockResolvedValue({ id: "item-attempt" });
    mocks.submitTestAttempt.mockResolvedValue({ attempt: { id: "parent-attempt-1", lifecycle: "submitted" } });
  });

  it.each([false, true])("defers runner-backed items by default, including expiry=%s", async (expired) => {
    if (expired) {
      mocks.readJson.mockResolvedValue({ parentAttemptId: "parent-attempt-1", sessionId: "session-1", onlyIfExpired: true });
      mocks.getTestRuntime.mockResolvedValue({ attempt: { id: "parent-attempt-1", lifecycle: "started" }, timing: { isExpired: true }, test: { items: [
        { id: "item-1", itemAttempt: { lifecycle: "started", state: { sourceCode: "saved code" } } },
        { id: "item-2", itemAttempt: null }
      ] } });
    }
    mocks.getTestItemExecutionContext.mockImplementation(async (_u, _c, _g, _a, _p, id) => ({
      assignedActivity: { metadata: {} }, itemAttempt: id === "item-1" ? { result: { state: { sourceCode: "saved code" } } } : null,
      item: { activity: { id, activityType: { key: id === "item-1" ? "runner" : "mcq" }, config: {}, metadata: {} } }
    }));
    mocks.deferredResolver.mockImplementation((key) => key === "runner" ? mocks.deferredHandler : null);
    mocks.deferredHandler.mockImplementation(async ({ payload }) => ({ state: payload, gradingResult: null }));
    await POST(new Request("http://test.local", { method: "POST" }) as never, { params: Promise.resolve({ courseId: "course-1", groupId: "group-1", activityId: "test-activity-1" }) });
    expect(mocks.deferredHandler).toHaveBeenCalledWith(expect.objectContaining({ payload: { sourceCode: "saved code" } }));
    expect(mocks.handler).toHaveBeenCalledTimes(1);
    expect(mocks.submitTestItemAttemptResult).toHaveBeenCalledWith(expect.anything(), "course-1", "group-1", "test-activity-1", "parent-attempt-1", "item-1", { state: { sourceCode: "saved code" }, gradingResult: null });
    expect(mocks.completeTestAttemptSubmission).toHaveBeenCalled();
  });

  it("runs the ordinary handler when deferral is disabled", async () => {
    mocks.getTestItemExecutionContext.mockImplementation(async (_u, _c, _g, _a, _p, id) => ({
      assignedActivity: { metadata: { allGroupsAssignment: { deferTestRunnerExecutions: false } } },
      item: { activity: { id, activityType: { key: "runner" }, config: {}, metadata: {} } }, itemAttempt: null
    }));
    mocks.deferredResolver.mockReturnValue(mocks.deferredHandler);
    await POST(new Request("http://test.local", { method: "POST" }) as never, { params: Promise.resolve({ courseId: "course-1", groupId: "group-1", activityId: "test-activity-1" }) });
    expect(mocks.handler).toHaveBeenCalledTimes(2);
    expect(mocks.deferredHandler).not.toHaveBeenCalled();
  });

  it("submits every saved or unanswered child before finalizing the parent Test", async () => {
    const response = await POST(new Request("http://test.local", { method: "POST" }) as never, {
      params: Promise.resolve({ courseId: "course-1", groupId: "group-1", activityId: "test-activity-1" })
    });

    expect(mocks.handler).toHaveBeenCalledTimes(2);
    expect(mocks.handler).toHaveBeenNthCalledWith(1, expect.objectContaining({
      testItemId: "item-1",
      payload: { answers: { "question-1": ["choice-1"] } }
    }));
    expect(mocks.handler).toHaveBeenNthCalledWith(2, expect.objectContaining({ testItemId: "item-2", payload: {} }));
    expect(mocks.submitTestItemAttemptResult).toHaveBeenCalledTimes(2);
    expect(mocks.getTestItemExecutionContext).toHaveBeenCalledWith(
      expect.anything(),
      "course-1",
      "group-1",
      "test-activity-1",
      "parent-attempt-1",
      "item-1",
      { allowExpiredParent: true, allowResumePolicyBypass: true }
    );
    expect(mocks.submitTestAttempt).toHaveBeenCalledWith(
      { id: "student-1", roles: ["student"] },
      "course-1",
      "group-1",
      "test-activity-1",
      "parent-attempt-1"
    );
    expect(mocks.completeTestAttemptSubmission).toHaveBeenCalledWith("parent-attempt-1");
    await expect(response.json()).resolves.toEqual({
      runtime: { attempt: { id: "parent-attempt-1", lifecycle: "submitted" } }
    });
  });

  it("ignores stale automatic expiry after the teacher extends time", async () => {
    mocks.readJson.mockResolvedValue({ parentAttemptId: "parent-attempt-1", sessionId: "session-1", onlyIfExpired: true });
    const runtime = { attempt: { id: "parent-attempt-1", lifecycle: "started" }, timing: { isExpired: false }, test: { items: [] } };
    mocks.getTestRuntime.mockResolvedValue(runtime);
    const response = await POST(new Request("http://test.local", { method: "POST" }) as never, {
      params: Promise.resolve({ courseId: "course-1", groupId: "group-1", activityId: "test-activity-1" })
    });
    await expect(response.json()).resolves.toEqual({ runtime });
    expect(mocks.claimTestAttemptSubmission).not.toHaveBeenCalled();
    expect(mocks.handler).not.toHaveBeenCalled();
  });

  it("returns an already-completed parent attempt for a repeated submit request", async () => {
    const previousRuntime = {
      attempt: { id: "parent-attempt-1", lifecycle: "graded" },
      test: { items: [] }
    };
    mocks.getTestRuntime
      .mockResolvedValueOnce({ attempt: null, test: { items: [] } })
      .mockResolvedValueOnce(previousRuntime);

    const response = await POST(new Request("http://test.local", { method: "POST" }) as never, {
      params: Promise.resolve({ courseId: "course-1", groupId: "group-1", activityId: "test-activity-1" })
    });

    expect(mocks.handler).not.toHaveBeenCalled();
    expect(mocks.submitTestAttempt).not.toHaveBeenCalled();
    await expect(response.json()).resolves.toEqual({ runtime: previousRuntime });
  });

  it("rechecks a live extension after obtaining the submission claim", async () => {
    mocks.readJson.mockResolvedValue({ parentAttemptId: "parent-attempt-1", sessionId: "session-1", onlyIfExpired: true });
    const runtime = { attempt: { id: "parent-attempt-1", lifecycle: "started" }, timing: { isExpired: false }, test: { items: [] } };
    mocks.getTestRuntime.mockResolvedValueOnce({ ...runtime, timing: { isExpired: true } }).mockResolvedValueOnce(runtime);
    const response = await POST(new Request("http://test.local", { method: "POST" }) as never, {
      params: Promise.resolve({ courseId: "course-1", groupId: "group-1", activityId: "test-activity-1" })
    });
    await expect(response.json()).resolves.toEqual({ runtime });
    expect(mocks.releaseTestAttemptSubmission).toHaveBeenCalledWith("parent-attempt-1");
    expect(mocks.handler).not.toHaveBeenCalled();
  });

  it("rejects a concurrent final submission before dispatching child handlers", async () => {
    mocks.claimTestAttemptSubmission.mockResolvedValue(false);

    await expect(POST(new Request("http://test.local", { method: "POST" }) as never, {
      params: Promise.resolve({ courseId: "course-1", groupId: "group-1", activityId: "test-activity-1" })
    })).rejects.toBeInstanceOf(Error);

    expect(mocks.handler).not.toHaveBeenCalled();
    expect(mocks.submitTestAttempt).not.toHaveBeenCalled();
  });
});
