import { strToU8, zipSync } from "fflate";
import { openHomeworkEditorSection } from "./fixtures/homework-editor";
import { homeworkModelFixture } from "./fixtures/homework-model";
import { prisma } from "@cognelo/db";
import { test, expect } from "./fixtures/bank-course";
import { createCourseActivity, responseJson } from "./fixtures/activity-suite";
import { createAuthenticatedApi } from "./fixtures/auth";
import { defaultHomeworkGrading } from "../../packages/plugin-activities/plugin-coding-homework-grader/src/rubric";

for (const language of ["c", "python"] as const) {
  test(`grade isolated ${language} homework functions with Judge0`, async ({ bankCourse: data, teacherApi: api, browser }) => {
    test.setTimeout(150_000);
    const runner = await prisma.executionRunner.findFirst({ where: { runnerType: "judge0", isEnabled: true }, orderBy: [{ position: "asc" }, { id: "asc" }] });
    test.skip(!runner || !["localhost", "127.0.0.1"].includes(new URL(runner.baseUrl).hostname), "Requires local Judge0");
    const student = await createAuthenticatedApi("student");
    const model = await homeworkModelFixture(data);
    try {
      const page = await model.page(browser);
      const course = "/api/courses/" + data.courseId;
      const id = await createCourseActivity(data, { activityTypeKey: "coding-homework-grader", title: "Function grade", config: {} });
      const apiBase = course + "/activities/" + id + "/coding-homework-grader";
      const path = language === "c" ? "src/exercise.c" : "src/exercise.py";
      const helper = language === "c" ? "src/helper.c" : "src/helper.py";
      const extras = Array.from({ length: 8 }, (_, i) => "exercise_" + i);
      const extraSource = extras.map(name => language === "c" ? `int ${name}(void){return 0;}` : `def ${name}(): return 0`).join("\n");
      const ref = (language === "c" ? "int step(void); int starter(void){return 9;} int dep(int x){return x+step();} int target(int x){return dep(x)*2;}" : "from .helper import step\ndef starter(): return 9\ndef dep(x):\n    return x + step()\n\ndef target(x):\n    return dep(x) * 2\n") + "\n" + extraSource;
      const submitted = ref.replace(/x\s*\+\s*step\(\)/, "0");
      const archive = (text: string, dependency: number) => Buffer.from(zipSync({ [path]: strToU8(text),
        [helper]: strToU8(language === "c" ? `int step(void){return ${dependency};}` : `def step(): return ${dependency}`) })).toString("base64");
      const code = language === "c" ? 'printf("%d", target(4));' : "print(target(4))";
      await responseJson(await api.put(apiBase + "/teacher-solution", { data: { fileName: "solution.zip", base64: archive(ref, 1) } }));
      const current = await responseJson<{ assignment: Record<string, unknown> }>(await api.get(apiBase + "/authoring"));
      const requirements = { languageKey: language, allowedExtensions: [language === "c" ? ".c" : ".py"], requiredFunctions: [{ name: "target", filePath: path }, { name: "dep", filePath: path }, { name: "starter", filePath: path }, ...extras.map(name => ({ name, filePath: path }))] };
      const grading = { ...defaultHomeworkGrading(false), enabled: true, assessQuestions: false, codeWeightPercent: 0, testWeightPercent: 100,
        functionTests: [{ name: "starter", filePath: path, weight: 20, cases: [{ title: "Dormant provided test", code: "invalid case", stdin: "", expectedOutput: "unused" }] }, { name: "dep", filePath: path, weight: 1, cases: [{ title: "Dependency", code: code.replace("target", "dep"), stdin: "", expectedOutput: "5" }] }] };
      await responseJson(await api.put(apiBase + "/authoring", { data: { assignment: { ...current.assignment, languageKey: language, settings: { questionGenerationEnabled: false, grading } }, requirements } }));
      await page.goto(`/courses/${data.courseId}/activities/${id}`);
      await openHomeworkEditorSection(page, "Teacher solution");
      const selector = page.locator(".homework-solution-selector");
      await selector.getByRole("tab", { name: path, exact: true }).click();
      await selector.getByRole("checkbox", { name: "Provided · " + path + ":starter", exact: true }).check();
      await selector.getByRole("tab", { name: helper, exact: true }).click();
      await selector.getByRole("checkbox", { name: "Provided file", exact: true }).check();
      await page.getByRole("button", { name: "Save", exact: true }).click();
      await expect.poll(async () => (await (await api.get(apiBase + "/authoring")).json()).requirements.requirements.providedFiles).toEqual([helper]);
      await page.getByRole("tab", { name: "Grading", exact: true }).click();
      await page.getByRole("tab", { name: "Tests", exact: true }).click();
      const picker = page.getByRole("combobox", { name: "Required function", exact: true });
      await expect(picker.getByRole("option", { name: "target · 0 tests" })).toHaveCount(1);
      await expect(picker.getByRole("option", { name: /starter/ })).toHaveCount(0);
      await page.getByRole("searchbox", { name: "Find a function" }).fill("target");
      await expect(picker.getByRole("option")).toHaveCount(1);
      await page.getByRole("searchbox", { name: "Find a function" }).fill("");
      await picker.selectOption(path + ":target");
      await page.getByRole("button", { name: "Generate tests with AI" }).click();
      await expect(page.getByLabel("Test name")).toHaveValue("Depends on reference helper");
      await page.getByLabel("Function weight").fill("3");
      await page.getByRole("combobox", { name: "Output matching" }).selectOption(language === "c" ? "contains_lines" : "regex");
      const expected = page.getByLabel(language === "c" ? "Expected output" : "Output pattern", { exact: true });
      await expected.fill("does-not-match");
      await page.getByRole("button", { name: "Back to tests" }).click();
      await page.getByRole("button", { name: "Check with teacher solution" }).click();
      await page.getByRole("button", { name: "Review failed test" }).click();
      await expect(page.locator(".hw-test-diagnostic pre").first()).toHaveText("10");
      await expected.fill(language === "c" ? "0" : "^1[0-9]\\s*$");
      await page.getByRole("button", { name: "Back to tests" }).click();
      await expect(picker.getByRole("option", { name: "target · 1 test" })).toHaveCount(1);
      await expect(page.getByRole("button", { name: /Depends on reference helper/ })).toContainText(language === "c" ? "Contains lines" : "Regular expression");
      await page.getByRole("button", { name: "Check with teacher solution" }).click();
      await expect(page.getByText("Passed", { exact: true })).toBeVisible({ timeout: 30000 });
      await page.screenshot({ path: test.info().outputPath("function-tests.png"), fullPage: true });
      if (language === "python") {
        await page.setViewportSize({ width: 390, height: 844 });
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
      }
      await page.getByRole("button", { name: "Save", exact: true }).click();
      await expect.poll(async () => (await (await api.get(apiBase + "/authoring")).json()).assignment.settings.grading.functionTests.length).toBe(3);
      await responseJson(await api.post(`${course}/groups/${data.groupId}/activities`, { data: { activityId: id, metadata: { assessmentMode: "summative" } } }));
      await responseJson(await api.put(apiBase + "/workflow-settings", { data: { enabled: true } }));
      const endpoint = `${course}/groups/${data.groupId}/activities/assigned/${id}/coding-homework-grader`;
      await responseJson(await student.post(endpoint + "/preparation", { data: { kind: "zip", fileName: "submission.zip", expectedRevision: 0, base64: archive(submitted, 99) } }));
      const handIn = await responseJson<{ submission: { coreAttemptId: string } }>(await student.post(endpoint + "/hand-in", { data: { expectedRevision: 1 } }));
      const attemptId = handIn.submission.coreAttemptId;
      await responseJson(await api.post(`${course}/gradebook/attempts/${attemptId}/regrade`, { data: { reason: "Function tests" } }));
      const grade = await prisma.grade.findFirstOrThrow({ where: { selectedAttemptId: attemptId } });
      expect(grade.rawScore).toBe(75);
      const review = await responseJson<{ review: { feedback: { testResults: { name: string; passed: number }[] } } }>(await api.get(`${course}/gradebook/attempts/${attemptId}/ai-feedback`));
      expect(review.review.feedback.testResults).toEqual(expect.arrayContaining([expect.objectContaining({ name: "dep", passed: 0 }), expect.objectContaining({ name: "target", passed: 1 })]));
      expect(review.review.feedback.testResults.map(item => item.name)).not.toContain("starter");
      await responseJson(await api.patch(`${course}/gradebook/items/${grade.gradebookItemId}/release`, { data: { released: true } }));
      const released = JSON.stringify(await responseJson(await student.get(`${course}/groups/${data.groupId}/grades`)));
      expect(released).toContain("testScore");
      expect(released).not.toContain("Depends on reference helper");
      expect(released).not.toContain("privateTestCases");
      expect(released).not.toContain("expectedOutput");
    } finally { await model.close(); await student.dispose(); }
  });
}
