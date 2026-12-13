import { spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { Temporal } from "@js-temporal/polyfill";
import { prisma } from "@cognelo/db";
import { captureSystemLog } from "../../packages/core/src/system-log-events";
import { API_BASE_URL, WEB_BASE_URL, expect, test } from "./fixtures/auth";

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
