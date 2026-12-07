import { prisma } from "@cognelo/db";
import type { Request } from "@playwright/test";
import { test, expect, createAuthenticatedApi } from "./fixtures/auth";
import { createCourseActivity, provisionActivitySuite, removeActivitySuite, responseJson } from "./fixtures/activity-suite";

for (const scope of ["course", "bank"] as const) {
  test(`Parsons Preview follows Concepts and retains local preview state (${scope})`, async ({ teacherPage: page }, info) => {
    const data = await provisionActivitySuite();
    const api = await createAuthenticatedApi("teacher");
    try {
      const title = "Trace a calculation";
      const config = {
        language: "python", prompt: "Put these statements in order.",
        solution: "number = 2\nresult = number * 2\nprint(result)",
        stripIndentation: false, groups: [], precedenceRules: []
      };
      const id = scope === "course"
        ? await createCourseActivity(data, { activityTypeKey: "parsons-problem", title, config })
        : (await responseJson<{ activity: { id: string } }>(await api.post(`/api/activity-banks/${data.activityBankId}/activities`, {
          data: { activityTypeKey: "parsons-problem", title, config }
        }))).activity.id;
      const href = scope === "course" ? `/courses/${data.courseId}/activities/${id}` : `/activity-banks/${data.activityBankId}/activities/${id}`;
      await page.goto(href);
      const tabs = page.getByRole("tablist", { name: "Activity editor", exact: true });
      await expect(tabs.getByRole("tab")).toHaveText(["Activity", "Concepts", "Preview"]);
      const preview = page.locator("#activity-editor-preview-panel");
      await expect(preview).toBeHidden();
      await expect(page.getByRole("heading", { name: "Rebuild the solution", exact: true })).toBeHidden();
      const draftPrompt = "Rebuild the program and explain how the result is computed.";
      await page.getByLabel("Prompt", { exact: true }).fill(draftPrompt);
      const writes: string[] = [];
      const recordWrite = (request: Request) => {
        if (!["GET", "HEAD", "OPTIONS"].includes(request.method())) writes.push(request.url());
      };
      page.on("request", recordWrite);
      await tabs.getByRole("tab", { name: "Preview", exact: true }).click();
      await expect(preview).toBeVisible();
      await expect(preview.getByText(draftPrompt, { exact: true })).toBeVisible();
      await expect(preview.locator(".parsons-block")).toHaveCount(3);
      const code = preview.locator(".parsons-block .code-renderer-line-content");
      const before = await code.allTextContents();
      await preview.locator(".parsons-block").first().getByRole("button", { name: "Move block down", exact: true }).click();
      await expect.poll(() => code.allTextContents()).not.toEqual(before);
      const moved = await code.allTextContents();
      await tabs.getByRole("tab", { name: "Concepts", exact: true }).click();
      await expect(preview).toBeHidden();
      await tabs.getByRole("tab", { name: "Concepts", exact: true }).focus();
      await page.keyboard.press("ArrowDown");
      await tabs.getByRole("tab", { name: "Preview", exact: true }).click();
      await expect(code).toHaveText(moved);
      await preview.getByRole("button", { name: "Check answer", exact: true }).click();
      await expect(preview.locator(".parsons-feedback")).toBeVisible();
      await preview.getByRole("button", { name: "Reset blocks", exact: true }).click();
      await expect(preview.locator(".parsons-feedback")).toHaveCount(0);
      await expect(preview.locator(".parsons-block")).toHaveCount(3);
      page.off("request", recordWrite);
      expect(writes).toEqual([]);
      expect(await prisma.activityAttempt.count({ where: { activityId: id } })).toBe(0);
      await page.setViewportSize({ width: 1440, height: 1000 });
      await preview.screenshot({ path: info.outputPath("preview-desktop.png") });
      await tabs.getByRole("tab", { name: "Activity", exact: true }).click();
      await expect(page.getByLabel("Prompt", { exact: true })).toHaveValue(draftPrompt);
      await page.getByRole("button", { name: "Save", exact: true }).click();
      await expect(page.getByText("Parsons problem saved.", { exact: true })).toBeVisible();
      await page.reload();
      await expect(page.getByLabel("Prompt", { exact: true })).toHaveValue(draftPrompt);
      await page.evaluate(() => localStorage.setItem("cognelo-locale", "fr"));
      await page.reload();
      await page.setViewportSize({ width: 390, height: 844 });
      const frenchTabs = page.getByRole("tablist", { name: "Éditeur d’activité", exact: true });
      await expect(frenchTabs.getByRole("tab")).toHaveText(["Activité", "Concepts", "Aperçu"]);
      await frenchTabs.getByRole("tab", { name: "Aperçu", exact: true }).click();
      await expect(preview.getByRole("heading", { name: "Reconstruire la solution", exact: true })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
      await preview.screenshot({ path: info.outputPath("preview-mobile.png") });
    } finally {
      await api.dispose();
      await removeActivitySuite(data);
    }
  });
}
