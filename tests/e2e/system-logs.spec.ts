import { spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { Temporal } from "@js-temporal/polyfill";
import { prisma } from "@cognelo/db";
import { captureSystemLog } from "../../packages/core/src/system-log-events";
import { API_BASE_URL, WEB_BASE_URL, expect, test } from "./fixtures/auth";

test("system log filters align on desktop and fit narrow settings panels", async ({ adminPage: page }, testInfo) => {
  const panel = page.locator(".system-log-panel");
  const form = panel.locator("form");
  await page.route("**/api/settings/system-logs?*", route => {
    const type = new URL(route.request().url()).searchParams.get("type");
    return route.fulfill({ json: { from: "2026-12-10", to: "2026-12-12", next: null, events: type === "storage" ? [{
      id: "00000000-0000-4000-8000-000000000001", occurredAt: "2026-12-12T15:30:00.000Z",
      type, code: "UPLOAD_STORAGE_UNAVAILABLE", systemCode: "SYS-006", httpStatus: 507
    }] : [] } });
  });
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto("/settings/system-logs");
  await expect(panel.getByRole("status")).toHaveText("No system events match these filters.");
  const controls = form.locator("input, select, button");
  const bounds = await controls.evaluateAll(nodes => nodes.map(node => {
    const { y, height } = node.getBoundingClientRect();
    return { y, height };
  }));
  expect(bounds).toHaveLength(4);
  for (const box of bounds) {
    expect(Math.abs(box.y - bounds[0].y)).toBeLessThanOrEqual(1);
    expect(Math.abs(box.height - bounds[0].height)).toBeLessThanOrEqual(1);
  }
  await panel.screenshot({ path: testInfo.outputPath("system-logs-desktop.png") });
  await page.setViewportSize({ width: 390, height: 844 });
  await form.getByLabel("Event type").selectOption("storage");
  await form.getByRole("button", { name: "Apply filters" }).click();
  await expect(panel.getByRole("button", { name: "Show raw details" })).toBeVisible();
  const entry = panel.getByRole("row").filter({ hasText: "UPLOAD_STORAGE_UNAVAILABLE" });
  const summary = entry.getByRole("cell").filter({ hasText: "UPLOAD_STORAGE_UNAVAILABLE" });
  expect((await summary.boundingBox())!.width).toBeGreaterThan((await entry.boundingBox())!.width * .85);
  expect(await form.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await panel.screenshot({ path: testInfo.outputPath("system-logs-mobile.png") });
});

test("administrators filter system events and explicitly open raw details", async ({ adminPage, studentPage }) => {
  for (const address of [API_BASE_URL, WEB_BASE_URL, process.env.DATABASE_URL!]) {
    expect(["localhost", "127.0.0.1", "[::1]"]).toContain(new URL(address).hostname);
  }
  const clock = await (await adminPage.request.get(API_BASE_URL + "/api/application-time")).json();
  const today = Temporal.Instant.from(clock.serverNow).toZonedDateTimeISO(clock.timeZone).toPlainDate();
  const old = today.subtract({ days: 6 });
  const marker = randomUUID().replaceAll("-", "").toUpperCase();
  const raw = "Fixture exception\n  credential=fixture-" + marker + "\n  student answer: <strong>sample</strong>";
  const current = captureSystemLog("storage", "UPLOAD_STORAGE_UNAVAILABLE", raw, "SYS-006", 507);
  const historic = { id: createHash("sha256").update(marker).digest("hex"), code: "RUNNER_FIXTURE_" + marker };
  const journalMessage = `system_error { systemCode: 'SYS-006', code: '${historic.code}' } ${raw}`;
  const unit = "fixture-api.service";
  const journal = JSON.stringify({ __CURSOR: marker, _SYSTEMD_UNIT: unit, MESSAGE: journalMessage,
    __REALTIME_TIMESTAMP: String(old.toZonedDateTime({ timeZone: clock.timeZone, plainTime: "12:00" }).epochMilliseconds * 1000) });
  try {
    await expect.poll(() => prisma.systemLogEvent.count({ where: { id: current.id } })).toBe(1);
    for (const expectedCount of [1, 0]) {
      const run = spawnSync(process.execPath, ["--import", "tsx", "scripts/import-system-logs.ts", "--unit", unit], { input: journal, encoding: "utf8" });
      expect(run.status, run.stderr).toBe(0);
      expect(run.stdout).toContain(`Imported or restored ${expectedCount} system events`);
    }
    const url = API_BASE_URL + "/api/settings/system-logs";
    const detail = `${url}/${historic.id}/details`;
    expect((await studentPage.request.get(url)).status()).toBe(403);
    expect((await studentPage.request.get(detail)).status()).toBe(403);
    await studentPage.goto("/settings");
    await expect(studentPage.getByRole("link", { name: "System logs" })).toHaveCount(0);
    const reveals: string[] = [];
    adminPage.on("request", r => { if (r.method() === "GET" && r.url().endsWith("/details") && r.url().includes("/system-logs/")) reveals.push(r.url()); });
    await adminPage.goto("/settings");
    await adminPage.getByRole("link", { name: /System logs/ }).click();
    await expect(adminPage.getByLabel("From", { exact: true })).toHaveValue(today.subtract({ days: 2 }).toString());
    await expect(adminPage.getByLabel("Through", { exact: true })).toHaveValue(today.toString());
    await expect(adminPage.getByText(current.code, { exact: true }).first()).toBeVisible();
    await expect(adminPage.getByText(historic.code, { exact: true })).toHaveCount(0);
    await adminPage.getByLabel("From", { exact: true }).fill(old.toString());
    await adminPage.getByLabel("Through", { exact: true }).fill(old.toString());
    await adminPage.getByLabel("Event type").selectOption("storage");
    const storage = adminPage.waitForResponse(r => r.url().includes("/api/settings/system-logs?") && r.url().includes("type=storage"));
    await adminPage.getByRole("button", { name: "Apply filters" }).click();
    expect(await (await storage).text()).not.toContain(historic.code);
    await expect(adminPage.getByText(historic.code, { exact: true })).toHaveCount(0);
    await adminPage.getByLabel("Event type").selectOption("runner");
    const listing = adminPage.waitForResponse(r => r.url().includes("/api/settings/system-logs?") && r.url().includes("type=runner"));
    await adminPage.getByRole("button", { name: "Apply filters" }).click();
    const body = await (await listing).text();
    expect(body).toContain(historic.code);
    expect(body).not.toContain("credential=fixture");
    expect(body).not.toContain("rawDetails");
    const row = adminPage.getByRole("row").filter({ hasText: historic.code });
    await expect(row).toBeVisible();
    expect(reveals).toEqual([]);
    await row.getByRole("button", { name: "Show raw details" }).click();
    await expect(adminPage.locator("pre.system-log-raw")).toHaveText(journalMessage);
    expect(reveals).toEqual([detail]);
    await row.getByRole("button", { name: "Hide raw details" }).click();
    await expect(adminPage.locator("pre.system-log-raw")).toHaveCount(0);
  } finally {
    await prisma.systemLogEvent.deleteMany({ where: { id: { in: [current.id, historic.id] } } });
  }
});
