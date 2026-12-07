import { expect, test, createAuthenticatedApi } from "./fixtures/auth";
import { createCourseActivity, provisionActivitySuite, removeActivitySuite, responseJson } from "./fixtures/activity-suite";

test("edit and validate individual cases from the programming test overview", async ({ teacherPage: page }, testInfo) => {
  test.setTimeout(150_000);
  const data = await provisionActivitySuite();
  const api = await createAuthenticatedApi("teacher");
  try {
    const sampleTests = [
      { id: "positive", title: "Adds two positive integers", input: "2 3", output: "5" },
      { id: "zero", title: "Accepts zero as an operand", input: "4 0", output: "4" }
    ];
    const hiddenTests = [
      { id: "negative", name: "Adds two negative integers", stdin: "-3 -4", expectedOutput: "-7", weight: 2, isEnabled: true },
      { id: "cancel", name: "Opposite values cancel out", stdin: "5 -5", expectedOutput: "0", weight: 2, isEnabled: true },
      { id: "large", name: "Handles large operands", stdin: "10000 1", expectedOutput: "10001", weight: 1, isEnabled: false }
    ];
    const id = await createCourseActivity(data, { activityTypeKey: "coding-exercise", title: "Adding integers",
      config: { prompt: "Read two integers and print their sum.", language: "python", sampleTests } });
    const path = `/api/courses/${data.courseId}/activities/${id}`;
    await responseJson(await api.put(`${path}/coding-exercises/hidden-tests`, { data: {
      tests: hiddenTests, sampleTests, referenceSolution: "print(sum(map(int, input().split())))",
      privateConfig: { templateSource: "{{ STUDENT_CODE }}" }
    } }));
    await page.goto(path.replace("/api", ""));
    await page.getByRole("tab", { name: "Grading", exact: true }).click();
    await page.getByRole("tab", { name: "Test cases", exact: true }).click();
    const manager = page.locator(".coding-test-manager");
    const openCase = (name: RegExp) => manager.getByRole("button", { name });
    const back = manager.getByRole("button", { name: "Back to test cases" });
    const save = page.getByRole("button", { name: "Save coding exercise", exact: true });
    await expect(openCase(/Handles large operands/)).toContainText("Disabled");
    await openCase(/Adds two negative integers/).click();
    await manager.getByLabel("Expected output", { exact: true }).fill("7");
    await back.click();
    await expect(openCase(/Adds two negative integers/)).toBeFocused();
    await save.click();
    await expect(openCase(/Adds two negative integers/)).toContainText("Failed");
    await page.getByRole("alert").filter({ hasText: /reference solution failed/i }).getByRole("button", { name: "Dismiss notification" }).click();
    await manager.getByRole("button", { name: "Review failed test" }).click();
    await expect(manager.getByText(/Validation failed/)).toBeVisible();
    await expect(manager.getByLabel("Expected output", { exact: true })).toHaveValue("7");
    await back.click();
    await page.setViewportSize({ width: 1280, height: 1200 });
    await manager.evaluate(element => element.scrollIntoView({ block: "start" }));
    await manager.screenshot({ path: testInfo.outputPath("test-overview.png") });
    await page.setViewportSize({ width: 390, height: 1160 });
    await manager.evaluate(element => element.scrollIntoView({ block: "start" }));
    await manager.screenshot({ path: testInfo.outputPath("test-overview-mobile.png") });
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await openCase(/Adds two negative integers/).click();
    await manager.getByLabel("Expected output", { exact: true }).fill("-7");
    await manager.getByLabel("Weight", { exact: true }).fill("3");
    await manager.getByLabel("Output matching", { exact: true }).selectOption("contains_lines");
    await manager.getByRole("switch", { name: "Require lines in this order" }).check();
    await manager.getByText("Test code and stable ID", { exact: true }).click();
    const stableId = manager.getByLabel("Stable id", { exact: true });
    await stableId.fill("negative-case");
    await expect(stableId).toBeFocused();
    await expect(manager.getByLabel("Test code", { exact: true })).toBeVisible();
    await manager.getByText("Test code and stable ID", { exact: true }).click();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.setViewportSize({ width: 1280, height: 1200 });
    await save.click();
    await expect(page.getByText("Coding exercise saved.", { exact: true })).toBeVisible();
    await page.getByRole("status").filter({ hasText: "Coding exercise saved." }).getByRole("button", { name: "Dismiss notification" }).click();
    await manager.evaluate(element => element.scrollIntoView({ block: "start" }));
    await manager.screenshot({ path: testInfo.outputPath("test-editor.png") });
    await page.reload();
    await page.getByRole("tab", { name: "Grading", exact: true }).click();
    await page.getByRole("tab", { name: "Test cases", exact: true }).click();
    await expect(openCase(/Adds two negative integers/)).toContainText("Passed");
    await openCase(/Adds two negative integers/).click();
    await expect(manager.getByLabel("Weight", { exact: true })).toHaveValue("3");
    await expect(manager.getByRole("switch", { name: "Require lines in this order" })).toBeChecked();
    await manager.getByRole("switch", { name: "Enabled" }).uncheck();
    await back.click();
    await expect(openCase(/Adds two negative integers/)).toContainText("Disabled");
    await manager.getByRole("button", { name: "Add hidden test" }).click();
    await manager.getByLabel("Name", { exact: true }).fill("Draft case");
    await back.click();
    await expect(openCase(/Draft case/)).toContainText("Unchecked");
    await openCase(/Draft case/).click();
    await manager.getByRole("button", { name: "Remove test" }).click();
    await expect(openCase(/Draft case/)).toHaveCount(0);
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(openCase(/Adds two negative integers/)).toContainText("Passed");
  } finally {
    await api.dispose();
    await removeActivitySuite(data);
  }
});
