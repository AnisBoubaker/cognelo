import { expect, test, createAuthenticatedApi } from "./fixtures/auth";
import { createCourseActivity, provisionActivitySuite, removeActivitySuite, responseJson } from "./fixtures/activity-suite";

test("programming authoring sections retain drafts and controls across desktop and mobile tabs", async ({ teacherPage: page }, info) => {
  test.setTimeout(150_000);
  const data = await provisionActivitySuite();
  const api = await createAuthenticatedApi("teacher");
  try {
    await responseJson(await api.post(`/api/subjects/${data.subjectId}/concepts`, { data: {
      title: "Functions and return values",
      skills: "Define a function with a parameter\nReturn a computed value\nCall a function with an argument",
      misconceptions: ["Printing a value and returning it have the same effect."]
    } }));
    const source = "def twice(number):\n    return number * 2\n\nprint(twice(int(input())))";
    const activityId = await createCourseActivity(data, {
      activityTypeKey: "coding-exercise", title: "Double an integer",
      config: {
        language: "python", prompt: "Write a function named twice that accepts an integer and returns twice its value. Read an integer, call the function, and print the result.",
        starterCode: "def twice(number):\n    # Complete the function\n    pass", maxTestRuns: 3, maxEditorSeconds: 120,
        sampleTests: []
      }
    });
    const path = `/api/courses/${data.courseId}/activities/${activityId}`;
    await responseJson(await api.put(`${path}/coding-exercises/hidden-tests`, { data: {
      tests: [], referenceSolution: source,
      privateConfig: {
        templateSource: "{{ STUDENT_CODE }}", aiFeedback: {
          enabled: true, instructions: "Explain the student's reasoning clearly and give concrete suggestions.",
          gradingEnabled: true, testsEnabled: true, testWeightPercent: 60, aiWeightPercent: 40,
          criteria: [
            { id: "function", title: "Function and return value", description: "The function accepts a parameter and returns the computed result.", weightPercent: 50 },
            { id: "input", title: "Input and function call", description: "Read the integer, call the function, and display its result.", weightPercent: 30 },
            { id: "clarity", title: "Code clarity", description: "Use descriptive names and straightforward expressions.", weightPercent: 20 }
          ]
        }
      }
    } }));
    await page.route("**/api/ai-agents", route => route.fulfill({ json: {
      connections: [{ id: "authoring-layout", isEnabled: true }],
      preferences: { questionAuthoringAiAgentConnectionId: "authoring-layout" }
    } }));
    await page.goto(path.replace("/api", ""));
    const tabs = page.getByRole("tablist", { name: "Activity editor", exact: true });
    await expect(page.getByLabel("Title", { exact: true })).toHaveValue("Double an integer");
    await page.getByLabel("Description", { exact: true }).fill("Read an integer and use a function to double it.");
    await tabs.getByRole("tab", { name: "Solution", exact: true }).click();
    await page.getByRole("textbox", { name: "Reference solution", exact: true }).fill(source + "\n# reviewed");
    await tabs.getByRole("tab", { name: "Grading", exact: true }).click();
    await page.getByLabel("Deterministic tests (%)", { exact: true }).fill("70");
    await expect(page.getByLabel("Rubric (%)", { exact: true })).toHaveValue("30");
    await page.getByRole("tab", { name: "Rubric", exact: true }).click();
    await page.getByLabel("Criterion title", { exact: true }).first().fill("Function correctness");
    await tabs.getByRole("tab", { name: /^Concepts/ }).click();
    await page.getByRole("checkbox", { name: "Return a computed value", exact: true }).check();
    await tabs.getByRole("tab", { name: "Activity", exact: true }).click();
    await expect(page.getByLabel("Description", { exact: true })).toHaveValue("Read an integer and use a function to double it.");
    await page.getByRole("button", { name: "Save coding exercise", exact: true }).click();
    await expect(page.getByText("Coding exercise saved.", { exact: true })).toBeVisible();
    await page.reload();

    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 1050 });
      for (const tab of ["Activity", "Solution", "Concepts", "General", "Rubric"]) {
        const top = ["General", "Rubric"].includes(tab) ? "Grading" : tab;
        await tabs.getByRole("tab", { name: top === "Concepts" ? /^Concepts/ : top, exact: top !== "Concepts" }).click();
        if (top === "Grading") await page.getByRole("tab", { name: tab, exact: true }).click();
        const panel = page.locator(".activity-editor-tabs > [role=tabpanel]:not([hidden])");
        if (tab === "Activity") await expect(page.getByRole("button", { name: "Generate prompt automatically", exact: true })).toBeVisible();
        if (tab === "Solution") await expect(page.getByRole("textbox", { name: "Reference solution", exact: true })).toHaveValue(source + "\n# reviewed");
        if (tab === "Concepts") await expect(page.getByRole("checkbox", { name: "Return a computed value", exact: true })).toBeChecked();
        if (tab === "General") await expect(page.getByLabel("Rubric (%)", { exact: true })).toHaveValue("30");
        if (tab === "Rubric") await expect(page.getByLabel("Criterion title", { exact: true }).first()).toHaveValue("Function correctness");
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
        await page.mouse.move(0, 0);
        await page.keyboard.press("Escape");
        await panel.screenshot({ path: info.outputPath(`${tab.toLowerCase()}-${width}.png`) });
      }
    }
    await page.evaluate(() => { document.documentElement.dir = "rtl"; });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    await page.getByRole("button", { name: "Add criterion", exact: true }).click();
    await expect(page.getByLabel("Criterion title", { exact: true })).toHaveCount(4);
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(page.getByLabel("Criterion title", { exact: true })).toHaveCount(3);
    await page.evaluate(() => localStorage.setItem("cognelo-locale", "fr"));
    await page.reload();
    await page.getByRole("tab", { name: "Évaluation", exact: true }).click();
    await page.getByRole("tab", { name: "Général", exact: true }).click();
    const compositionTitle = page.getByRole("heading", { name: "Composition de la note", exact: true });
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 1050 });
      const titleSize = await compositionTitle.evaluate(element => ({
        height: element.getBoundingClientRect().height,
        lineHeight: Number.parseFloat(getComputedStyle(element).lineHeight)
      }));
      expect(titleSize.height).toBeLessThanOrEqual(titleSize.lineHeight + 1);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    }
  } finally {
    await api.dispose();
    await removeActivitySuite(data);
  }
});
