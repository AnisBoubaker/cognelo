import { prisma } from "@cognelo/db";
import { expect, test, createAuthenticatedApi, credentialsFor } from "./fixtures/auth";
import { createCourseActivity, provisionActivitySuite, removeActivitySuite, responseJson } from "./fixtures/activity-suite";

const cases = [
  { type: "mcq", input: "#mcq-title", config: { source: "## Addition\nWhat is two plus two?\n\n- [x] Four\n- [ ] Five" } },
  { type: "parsons-problem", input: "#activity-title", config: { language: "python", prompt: "Put these lines in order.", solution: "number = 2\nprint(number)", groups: [], precedenceRules: [] } },
  { type: "web-design-coding-exercise", input: "#web-design-title", config: {} },
  { type: "coding-homework-grader", input: "#coding-homework-title", config: {} },
  { type: "test", input: "#test-title", config: {} },
  { type: "placeholder", input: null, config: {} }
] as const;

for (const item of cases) {
  test(`shared authoring sections preserve ${item.type} editing and mobile layout`, async ({ teacherPage: page }, info) => {
    test.setTimeout(120_000);
    const data = await provisionActivitySuite();
    const api = await createAuthenticatedApi("teacher");
    let genericTypeId: string | undefined;
    try {
      await responseJson(await api.post(`/api/subjects/${data.subjectId}/concepts`, { data: {
        title: "Program reasoning", skills: "Trace a small program\nExplain a result"
      } }));
      const title = `Authoring sections ${item.type}`;
      let id: string;
      if (item.type === "test") {
        id = (await responseJson<{ test: { activity: { id: string } } }>(await api.post(`/api/courses/${data.courseId}/tests`, {
          data: { title, lifecycle: "draft", settings: { allowResume: true } }
        }))).test.activity.id;
      } else if (item.type === "placeholder") {
        const type = await prisma.activityType.create({ data: {
          key: `authoring-shell-${data.token}`, name: "Generic activity shell",
          description: "Disposable unsupported activity for checking the generic editor.", metadata: { e2e: true }
        } });
        genericTypeId = type.id;
        id = (await prisma.activity.create({ data: {
          course: { connect: { id: data.courseId } }, title, description: "", lifecycle: "draft", config: {},
          activityType: { connect: { id: type.id } },
          createdBy: { connect: { email: credentialsFor("teacher").email } }
        } })).id;
      } else {
        id = await createCourseActivity(data, { activityTypeKey: item.type, title, config: item.config });
      }
      await page.route("**/api/ai-agents", route => route.fulfill({ json: {
        connections: [{ id: "authoring-section-ui", isEnabled: true }],
        preferences: { questionAuthoringAiAgentConnectionId: "authoring-section-ui" }
      } }));
      await page.goto(`/courses/${data.courseId}/activities/${id}`);
      const tabs = page.getByRole("tablist", { name: "Activity editor", exact: true });
      if (item.input) {
        const titleInput = page.locator(item.input);
        await expect(titleInput).toHaveValue(title);
        await titleInput.fill(title + " revised");
        await tabs.getByRole("tab", { name: /^Concepts/ }).click();
        await expect(page.getByRole("checkbox", { name: "Trace a small program", exact: true })).toBeVisible();
        await tabs.getByRole("tab", { name: "Activity", exact: true }).click();
        await expect(titleInput).toHaveValue(title + " revised");
        const actions = page.locator(".edit-action-bar:visible");
        await actions.getByRole("button", { name: "Cancel", exact: true }).click();
        await expect(titleInput).toHaveValue(title);
        await titleInput.fill(title + " saved");
        await actions.getByRole("button", { name: /^Save/ }).click();
        await expect(actions.getByRole("button", { name: /^Save/ })).toBeDisabled({ timeout: 60_000 });
        await page.reload();
        await expect(titleInput).toHaveValue(title + " saved");
      }
      await expect(page.locator(".authoring-section:visible").first()).toBeVisible();
      if (item.type === "parsons-problem") {
        await page.getByLabel("Activity description", { exact: true }).fill("Generate a short program that prints a greeting.");
        await page.getByRole("button", { name: "Generate prompt automatically", exact: true }).click();
        const dialog = page.getByRole("dialog");
        await expect(dialog).toBeVisible();
        const backdrop = await dialog.evaluate(element => {
          const rect = element.closest(".dialog-backdrop")!.getBoundingClientRect();
          return { top: rect.top, left: rect.left, width: rect.width, viewportWidth: document.documentElement.clientWidth };
        });
        expect(backdrop.top).toBe(0);
        expect(backdrop.left).toBe(0);
        expect(backdrop.width).toBe(backdrop.viewportWidth);
        await dialog.getByRole("button", { name: "Close", exact: true }).click();
        await page.locator(".edit-action-bar:visible").getByRole("button", { name: "Cancel", exact: true }).click();
      }
      for (const width of [1440, 390]) {
        await page.setViewportSize({ width, height: 1050 });
        const activePanel = page.locator(".activity-editor-tabs > [role=tabpanel]:not([hidden])");
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
        if (item.type === "parsons-problem") {
          const lineSizes = await page.locator(".code-editor .code-renderer-line-content").evaluateAll(elements =>
            elements.map(element => ({
              height: element.getBoundingClientRect().height,
              lineHeight: Number.parseFloat(getComputedStyle(element).lineHeight)
            })));
          for (const size of lineSizes) expect(size.height).toBeLessThanOrEqual(size.lineHeight + 1);
        }
        await page.mouse.move(0, 0); await page.keyboard.press("Escape");
        await activePanel.screenshot({ path: info.outputPath(`activity-${width}.png`) });
        if (item.type === "web-design-coding-exercise") {
          const inner = page.locator(".activity-authoring-tabs");
          for (const label of ["Solution files", "Student starting files", "Playwright tests"]) {
            await inner.getByRole("tab", { name: label, exact: true }).click();
            await expect(page.locator(".authoring-section:visible").first()).toBeVisible();
            if (label !== "Playwright tests") await expect(page.locator(".monaco-editor").first()).toBeVisible();
            await expect(page.locator(".edit-action-bar:visible").getByRole("button", { name: /^Save/ })).toBeDisabled();
            expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
            await activePanel.screenshot({ path: info.outputPath(`${label.replaceAll(" ", "-")}-${width}.png`) });
          }
          await inner.getByRole("tab").first().click();
        }
        if (item.type === "coding-homework-grader") {
          for (const label of ["Teacher solution", "Submission requirements", "Question Generation", "Submission settings", "Simulation"]) {
            await page.getByRole("tab", { name: label, exact: true }).click();
            await expect(page.locator(".authoring-section:visible").first()).toBeVisible();
            expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
            await activePanel.screenshot({ path: info.outputPath(`${label.replaceAll(" ", "-")}-${width}.png`) });
          }
          await page.getByRole("tablist", { name: "Programming Homework settings" }).getByRole("tab", { name: "Activity", exact: true }).click();
        }
      }
    } finally {
      await api.dispose();
      try { await removeActivitySuite(data); }
      finally { if (genericTypeId) await prisma.activityType.delete({ where: { id: genericTypeId } }); }
    }
  });
}
