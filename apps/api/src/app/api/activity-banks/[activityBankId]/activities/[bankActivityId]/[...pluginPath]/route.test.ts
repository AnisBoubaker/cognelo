import { beforeEach, describe, expect, it, vi } from "vitest";

const routeHandler = vi.hoisted(() => vi.fn());

const mocks = vi.hoisted(() => ({
  aiContext: vi.fn((_scope: unknown, handler: () => unknown) => handler()),
  assertActivityTypePluginEnabled: vi.fn(),
  assertCanManageActivityBank: vi.fn(),
  getBankActivity: vi.fn(),
  recordEdit: vi.fn(),
  requireUser: vi.fn(),
  resolvePluginRoute: vi.fn()
}));

vi.mock("@cognelo/core", () => ({
  withTestAiAuthoringContext: mocks.aiContext,
  AppError: class AppError extends Error {
    constructor(
      public status: number,
      public code: string,
      message: string,
      public details?: unknown
    ) {
      super(message);
    }
  },
  assertActivityTypePluginEnabled: mocks.assertActivityTypePluginEnabled,
  assertCanManageActivityBank: mocks.assertCanManageActivityBank,
  recordBankPluginEdit: mocks.recordEdit,
  getBankActivity: mocks.getBankActivity
}));

vi.mock("@cognelo/activity-sdk/server", () => ({
  resolvePluginRoute: mocks.resolvePluginRoute
}));

vi.mock("@/lib/http", () => ({
  handleRoute: async (handler: () => Promise<Response>) => handler(),
  json: (data: unknown, init?: ResponseInit) => Response.json(data, init),
  options: () => new Response(null, { status: 204 }),
  requireUser: mocks.requireUser
}));

const { GET, PATCH, POST, PUT } = await import("./route");

describe("bank activity plugin dispatch route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireUser.mockResolvedValue({ id: "user-1", roles: ["teacher"] });
    mocks.getBankActivity.mockResolvedValue({
      id: "bank-activity-1",
      title: "Activity",
      description: "",
      lifecycle: "draft",
      config: { prompt: "Solve it" },
      metadata: {},
      activityType: { key: "coding-exercise", name: "Coding exercise", description: "" }
    });
    routeHandler.mockResolvedValue({ ok: true });
    mocks.resolvePluginRoute.mockReturnValue({ methods: { POST: routeHandler } });
  });

  it("dispatches supported plugin methods with bank activity context", async () => {
    const response = await POST(new Request("http://test.local", { method: "POST", body: "{}" }) as never, {
      params: Promise.resolve({ activityBankId: "bank-1", bankActivityId: "bank-activity-1", pluginPath: ["tests"] })
    });

    await expect(response.json()).resolves.toEqual({ ok: true });
    expect(mocks.aiContext).toHaveBeenCalledWith(expect.objectContaining({ activityBankId: "bank-1", activityId: "bank-activity-1" }), expect.any(Function));
    expect(mocks.getBankActivity).toHaveBeenCalledWith({ id: "user-1", roles: ["teacher"] }, "bank-1", "bank-activity-1");
    expect(mocks.assertActivityTypePluginEnabled).toHaveBeenCalledWith("coding-exercise");
    expect(routeHandler).toHaveBeenCalledWith(
      expect.objectContaining({
        context: expect.objectContaining({
          activityBankId: "bank-1",
          activityId: "bank-activity-1",
          activity: expect.objectContaining({ id: "bank-activity-1" })
        })
      })
    );
  });

  it("rejects missing bank activities before dispatching to plugins", async () => {
    mocks.getBankActivity.mockRejectedValue(Object.assign(new Error("not found"), { status: 404, code: "BANK_ACTIVITY_NOT_FOUND" }));

    await expect(
      PATCH(new Request("http://test.local", { method: "PATCH" }) as never, {
        params: Promise.resolve({ activityBankId: "bank-1", bankActivityId: "missing", pluginPath: ["tests"] })
      })
    ).rejects.toMatchObject({ status: 404, code: "BANK_ACTIVITY_NOT_FOUND" });

    expect(mocks.resolvePluginRoute).not.toHaveBeenCalled();
  });

  it("fails before loading private plugin data when the user cannot manage the bank", async () => {
    mocks.assertCanManageActivityBank.mockRejectedValueOnce(new Error("forbidden"));
    await expect(
      POST(new Request("http://test.local", { method: "POST" }) as never, {
        params: Promise.resolve({ activityBankId: "bank-1", bankActivityId: "bank-activity-1", pluginPath: ["fake", "run"] })
      })
    ).rejects.toThrow("forbidden");
    expect(mocks.getBankActivity).not.toHaveBeenCalled();
    expect(mocks.resolvePluginRoute).not.toHaveBeenCalled();
  });

  it("permits only declared read-only GETs with bank Read", async () => {
    const params = Promise.resolve({ activityBankId: "bank-1", bankActivityId: "bank-activity-1", pluginPath: ["tests"] });
    mocks.resolvePluginRoute.mockReturnValue({ bankReadable: true, methods: { GET: routeHandler } });
    await GET(new Request("http://test.local") as never, { params });
    expect(mocks.assertCanManageActivityBank).not.toHaveBeenCalled();
    expect(routeHandler).toHaveBeenCalledTimes(1);
    mocks.resolvePluginRoute.mockReturnValue({ methods: { GET: routeHandler } });
    mocks.assertCanManageActivityBank.mockRejectedValueOnce(new Error("forbidden"));
    await expect(GET(new Request("http://test.local") as never, { params })).rejects.toThrow("forbidden");
    expect(routeHandler).toHaveBeenCalledTimes(1);
  });

  it("audits a saved private edit and excludes a validation-only result", async () => {
    const params = Promise.resolve({ activityBankId: "bank-1", bankActivityId: "bank-activity-1", pluginPath: ["tests"] });
    mocks.resolvePluginRoute.mockReturnValue({
      path: "tests", bankWriteMethods: { PUT: (result: { saved: boolean }) => result.saved }, methods: { PUT: routeHandler }
    });
    routeHandler.mockResolvedValueOnce({ saved: false }).mockResolvedValueOnce({ saved: true });
    const request = new Request("http://test.local", { method: "PUT" }) as never;
    await PUT(request, { params });
    expect(mocks.recordEdit).not.toHaveBeenCalled();
    await PUT(request, { params });
    expect(mocks.recordEdit).toHaveBeenCalledTimes(1);
  });
});
