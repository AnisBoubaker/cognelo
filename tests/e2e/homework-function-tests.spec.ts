import { textPdf } from "./fixtures/pdf";
import { execFileSync } from "node:child_process";
import { strToU8, zipSync } from "fflate";
import { openHomeworkEditorSection } from "./fixtures/homework-editor";
import { homeworkModelFixture } from "./fixtures/homework-model";
import { prisma, type Prisma } from "@cognelo/db";
import { test, expect } from "./fixtures/bank-course";
import { createCourseActivity, responseJson } from "./fixtures/activity-suite";
import { createAuthenticatedApi, credentialsFor } from "./fixtures/auth";
import { defaultHomeworkGrading } from "../../packages/plugin-activities/plugin-coding-homework-grader/src/rubric";

for (const language of ["c", "python"] as const) {
  test(`grade isolated ${language} homework functions with Judge0`, async ({ bankCourse: data, teacherApi: api, browser }) => {
    test.setTimeout(200_000);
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
      const extraPath = language === "c" ? "src/labyrinth.c" : "src/labyrinth.py";
      const extras = ["lab_afficher_grille", "lab_calculer_deplacements_possibles", "lab_choisir_deplacement", "lab_est_cases_adjacentes", "lab_est_une_sortie", "lab_resoudre_profondeur", "pile_empiler", "pile_depiler"];
      const sharedHelper = language === "c" ? "int shared_choice(void){return 0;}" : "def shared_choice(): return 0";
      const extraSource = extras.map(name => language === "c" ? `int ${name}(void){return 0;}` : `def ${name}(): return 0`).join("\n");
      const ref = (language === "c" ? "#define HW_ARG int\nint target(HW_ARG x); int step(void); int starter(void){return 9;} int dep(int x){return x+step();} int target(HW_ARG x){return dep(x)*2;}" : "from .helper import step\ndef starter(): return 9\ndef dep(x):\n    return x + step()\n\ndef target(x):\n    return dep(x) * 2\n");
      const submitted = (language === "c" ? '#include "constants.h"\n' : "FACTOR = 2\n") + ref.replace("#define HW_ARG int", "#define HW_ARG long").replace(/x\s*\+\s*step\(\)/, "0").replace(/\*\s*2/, "* FACTOR");
      const supportingFiles: Record<string, Uint8Array> = language === "c" ? {
        "src/student_support.h": strToU8("typedef struct { int value; } StudentValue;\nStudentValue student_helper(StudentValue value);\n"),
        "src/student_support.c": strToU8("#include \"student_support.h\"\nstatic const int student_bias = 4;\nstatic int add_bias(int value){return value + student_bias;}\nStudentValue student_helper(StudentValue value){value.value = add_bias(value.value); return value;}\n")
      } : {
        "src/student_support.py": strToU8("from .support_values import student_bias\ndef adjust(value): return value + student_bias\n"),
        "src/support_values.py": strToU8("student_bias = 4\n")
      };
      const studentExtraSource = language === "c"
        ? '#include "student_support.h"\nint shared_choice(int value){return value;}\n' + extraSource
          .replace("lab_afficher_grille(void){return 0;}", "lab_afficher_grille(void){return student_helper((StudentValue){-4}).value;}")
          .replace("lab_est_cases_adjacentes(void){return 0;}", "lab_est_cases_adjacentes(void){return shared_choice(0);}")
        : "from .student_support import adjust\ndef student_helper(value): return adjust(value)\ndef shared_choice(value): return value\n" + extraSource
          .replace("lab_afficher_grille(): return 0", "lab_afficher_grille(): return student_helper(-4)")
          .replace("lab_est_cases_adjacentes(): return 0", "lab_est_cases_adjacentes(): return shared_choice(0)");
      const archive = (text: string, dependency: number) => Buffer.from(zipSync({
        [path]: strToU8(text), [extraPath]: strToU8(dependency === 99 ? studentExtraSource : language === "c" ? extraSource : sharedHelper + "\n" + extraSource),
        ...(language === "c" && dependency !== 99 ? { "src/shared_choice.c": strToU8(sharedHelper) } : {}),
        ...(dependency === 99 ? supportingFiles : {}),
        ...(language === "c" && dependency === 99 ? { "src/constants.h": strToU8("#define FACTOR 2\n") } : {}),
        [helper]: strToU8(language === "c" ? `int step(void){return ${dependency};}` : `def step(): return ${dependency}`)
      })).toString("base64");
      const code = language === "c" ? 'printf("%d", target(4));' : "print(target(4))";
      await responseJson(await api.put(apiBase + "/teacher-solution", { data: { fileName: "solution.zip", base64: archive(ref, 1) } }));
      await responseJson(await api.post(apiBase + "/assignment-pdf", { data: { fileName: "assignment.pdf", mimeType: "application/pdf",
        base64: textPdf("For every integer x, add one then double the sum.").toString("base64") } }));
      const publicHeader = language === "c" ? "target.h" : "target.pyi";
      await responseJson(await api.post(apiBase + "/provided-files", { data: { fileName: publicHeader, base64: Buffer.from(
        language === "c" ? "/* Accept all integers. */\nint target(int x);" : "# Accept all integers.\ndef target(x: int) -> int: ..."
      ).toString("base64") } }));
      const current = await responseJson<{ assignment: Record<string, unknown> }>(await api.get(apiBase + "/authoring"));
      const requirements = { languageKey: language, allowedExtensions: language === "c" ? [".c", ".h"] : [".py"], requiredFunctions: [{ name: "target", filePath: path }, { name: "dep", filePath: path }, { name: "starter", filePath: path }, ...extras.map(name => ({ name, filePath: extraPath }))] };
      const grading = { ...defaultHomeworkGrading(false), enabled: true, assessQuestions: false, codeWeightPercent: 10, testWeightPercent: 90,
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
      const picker = page.getByRole("button", { name: /^Required function / });
      const chooser = page.getByRole("dialog", { name: "Required function", exact: true });
      const option = (count: number, weight: number | null) => chooser.getByRole("option", { name: `target, Tests ${count}, ${weight === null ? "No weight" : "Weight " + weight}`, exact: true });
      async function inspectTarget(count: number, weight: number | null) {
        await picker.click();
        await expect(option(count, weight)).toHaveAttribute("aria-selected", "true");
        await expect(option(count, weight).locator(".hw-function-weight")).toHaveText(weight === null ? "—" : String(weight));
        await page.keyboard.press("Escape");
        await expect(picker).toBeFocused();
      }
      await picker.click();
      await expect(option(0, null)).toBeVisible();
      await expect(chooser.getByRole("option", { name: /starter/ })).toHaveCount(0);
      await chooser.screenshot({ path: test.info().outputPath("function-picker.png") });
      const filter = chooser.getByRole("searchbox", { name: "Find a function" });
      await filter.fill("nonexistent function");
      await expect(chooser.getByRole("status")).toHaveText("No matching functions");
      await filter.fill("labyrinth");
      await expect(chooser.getByRole("option")).toHaveCount(extras.length);
      await filter.fill("target");
      await expect(chooser.getByRole("option")).toHaveCount(1);
      await filter.press("ArrowDown");
      await expect(option(0, null)).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(chooser).toBeHidden();
      await expect(picker).toContainText("target");
      const beforeManual = model.requests.length;
      const addButton = page.getByRole("button", { name: "Add test", exact: true });
      await addButton.click();
      const newCase = page.getByRole("dialog", { name: "Add test" });
      await expect(newCase.getByLabel("Test name")).toBeFocused();
      await newCase.getByLabel("Test name").fill("Temporary");
      await newCase.getByLabel("Test name").fill("");
      await page.keyboard.press("Escape");
      await expect(newCase).toHaveCount(0);
      await addButton.click();
      await newCase.getByLabel("Test name").fill("Abandoned case");
      await page.keyboard.press("Escape");
      const discard = page.getByRole("dialog", { name: "Discard test changes?" });
      await expect(discard.getByRole("button", { name: "Keep editing" })).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(discard).toHaveCount(0);
      await expect(newCase.getByLabel("Test name")).toHaveValue("Abandoned case");
      await newCase.getByRole("button", { name: "Cancel", exact: true }).click();
      await discard.getByRole("button", { name: "Discard changes" }).click();
      await expect(newCase).toHaveCount(0);
      await expect(addButton).toBeFocused();
      await inspectTarget(0, null);

      await addButton.click();
      await newCase.getByLabel("Test name").fill("Manual test");
      await expect(newCase.locator(".hw-test-conformance")).toHaveCount(0);
      const comment = (language === "c" ? "// " : "# ") + "manual-case-only marker";
      await newCase.getByRole("textbox", { name: "Test code", exact: true }).fill(comment + "\n" + code);
      const highlighted = newCase.locator(".code-editor-overlay");
      await expect(highlighted.locator(".code-renderer-line-number")).toHaveText(["1", "2"]);
      await expect(highlighted.locator(".token.comment")).toHaveText(comment);
      const size = await newCase.evaluate(el => ({
        width: el.getBoundingClientRect().width / window.innerWidth,
        height: el.getBoundingClientRect().height / window.innerHeight
      }));
      expect(size.width).toBeCloseTo(0.8, 2);
      expect(size.height).toBeCloseTo(0.8, 2);
      await newCase.getByLabel("Expected output", { exact: true }).fill("10");
      await newCase.getByRole("button", { name: "Run test", exact: true }).click();
      await expect(newCase.locator(".hw-test-status")).toHaveText("Passed", { timeout: 30000 });
      await newCase.getByRole("button", { name: "Add test", exact: true }).click();
      await inspectTarget(1, 1);
      await page.getByRole("button", { name: "Save", exact: true }).click();
      await expect.poll(async () => {
        const stored = (await (await api.get(apiBase + "/authoring")).json()).assignment.settings.grading.functionTests;
        const manual = stored.find((suite: { name: string }) => suite.name === "target")?.cases[0];
        return manual && [manual.origin, manual.referenceCheck?.passed, Boolean(manual.conformance)];
      }).toEqual(["manual", true, false]);
      await page.getByRole("button", { name: /^Manual test/ }).click();
      const manual = page.getByRole("dialog", { name: "Edit test case" });
      await expect(manual.getByLabel("Test name")).toHaveValue("Manual test");
      await expect(manual.locator(".hw-test-conformance")).toHaveCount(0);
      expect(model.requests).toHaveLength(beforeManual);
      await expect(manual.getByRole("textbox", { name: "Test code", exact: true })).toHaveValue(comment + "\n" + code);
      await manual.getByRole("button", { name: "Remove test" }).click();
      await inspectTarget(0, null);

      const generate = page.getByRole("button", { name: "Generate tests with AI" });
      const settings = page.getByRole("dialog", { name: "Generate tests with AI" });
      await generate.click();
      await settings.getByRole("button", { name: "Cancel" }).click();
      const calls = () => model.requests.filter(item => item.systemPrompt?.includes("independent deterministic tests"));
      expect(calls()).toHaveLength(0);
      await generate.click();
      await settings.getByLabel("Minimum new tests").fill("3");
      await settings.getByLabel("Maximum new tests").fill("2");
      await expect(settings.getByRole("button", { name: "Generate tests", exact: true })).toBeDisabled();
      await settings.getByLabel("Minimum new tests").fill("2");
      await settings.getByLabel("Directions for the AI (optional)").fill("Include a negative input.");
      await settings.screenshot({ path: test.info().outputPath("generation-dialog.png") });
      const generationResponse = page.waitForResponse(response => response.url().endsWith("/generate-function-tests") && response.request().method() === "POST");
      await settings.getByRole("button", { name: "Generate tests", exact: true }).click();
      const streamed = await generationResponse;
      expect(streamed.headers()["content-type"]).toContain("application/x-ndjson");
      const progressDialog = page.getByRole("dialog", { name: "Generate tests with AI" });
      await expect(progressDialog.getByText(/Checking and repairing test cases…/)).toBeVisible();
      const editor = page.getByRole("dialog", { name: "Edit test case" });
      const generatedRow = page.getByRole("button", { name: /^Depends on reference helper/ });
      await expect(generatedRow).toBeVisible({ timeout: 30000 });
      await expect(editor).toHaveCount(0);
      await expect(generatedRow).toContainText(language === "c" ? "Passed" : "Failed");
      await generatedRow.click();
      await expect(editor.getByLabel("Test name")).toHaveValue("Depends on reference helper");
      const resultBadge = editor.locator(".hw-test-run-controls .hw-test-status");
      await expect(resultBadge).toHaveText(language === "c" ? "Passed" : "Failed");
      const viewport = page.viewportSize()!;
      await page.setViewportSize(language === "c" ? { width: 1024, height: 550 } : { width: 390, height: 568 });
      const fields = editor.locator(".hw-test-fields");
      await fields.evaluate(el => { el.scrollTop = 0; });
      const beforeScroll = await resultBadge.boundingBox();
      expect(await fields.evaluate(el => { el.scrollTop = el.scrollHeight; return el.scrollTop; })).toBeGreaterThan(0);
      await expect(resultBadge).toBeInViewport({ ratio: 1 });
      expect(await resultBadge.boundingBox()).toEqual(beforeScroll);
      await page.setViewportSize(viewport);
      expect(model.requests.slice(beforeManual).every(call => !call.userPrompt?.includes("manual-case-only marker"))).toBe(true);
      const afterGeneration = model.requests.length;
      const repairs = model.requests.filter(item => item.systemPrompt?.includes("Repair the single failed"));
      const extraction = JSON.parse(model.requests.find(call => call.systemPrompt?.startsWith("Extract the student-facing contract"))!.userPrompt!);
      expect(extraction.sources).toEqual(expect.arrayContaining([
        expect.objectContaining({ source: "PDF p. 1", text: expect.stringContaining("double the sum") }),
        expect.objectContaining({ source: "Starter: " + publicHeader, text: expect.stringContaining("Accept all integers") })
      ]));
      expect(extraction).not.toHaveProperty("project");
      expect(model.requests[beforeManual].systemPrompt).toContain("must conform to the teacher’s assignment");
      expect(repairs).toHaveLength(2);
      expect(model.requests.filter(call => call.systemPrompt?.startsWith("Independently audit"))).toHaveLength(4);
      expect(repairs.some(call => JSON.parse(call.userPrompt!).assignmentReview.status === "needs_review" && JSON.parse(call.userPrompt!).diagnostic === null)).toBe(true);
      expect(repairs.some(call => JSON.parse(call.userPrompt!).diagnostic?.error.includes("missing_helper"))).toBe(true);
      await editor.screenshot({ path: test.info().outputPath("case-dialog.png") });
      expect(calls().at(-1)?.systemPrompt).toContain("between 2 and 2");
      expect(JSON.parse(calls().at(-1)!.userPrompt!).teacherDirectives).toBe("Include a negative input.");
      await editor.getByLabel("Test name").fill("Discard this change");
      await editor.getByRole("button", { name: "Cancel" }).click();
      await discard.getByRole("button", { name: "Keep editing" }).click();
      await expect(editor.getByLabel("Test name")).toHaveValue("Discard this change");
      await editor.getByRole("button", { name: "Close", exact: true }).click();
      await discard.getByRole("button", { name: "Discard changes" }).click();
      await expect(editor).toHaveCount(0);
      await inspectTarget(2, 1);
      await page.getByRole("spinbutton", { name: "Function weight", exact: true }).fill("3");
      await inspectTarget(2, 3);
      const row = (title: string) => page.locator(".hw-test-list li").filter({ has: page.getByRole("button", { name: new RegExp("^" + title) }) });
      const titles = page.locator(".hw-test-list .hw-test-edit strong");
      await expect(row("Depends on reference helper").getByRole("button", { name: /^Move test up/ })).toBeDisabled();
      await expect(row("Negative input").getByRole("button", { name: /^Move test down/ })).toBeDisabled();
      if (language === "c") await row("Depends on reference helper").getByRole("button", { name: /^Move test down/ }).click();
      else await row("Negative input").getByRole("button", { name: /^Move test up/ }).press("Enter");
      await expect(titles).toHaveText(["Negative input", "Depends on reference helper"]);
      await expect(row("Negative input").locator(".hw-test-status")).toHaveText("Passed");
      if (language === "python") {
        // Retain a tried-and-failed AI correction across an ordinary save and reload.
        await page.getByRole("button", { name: "Save", exact: true }).click();
        await expect.poll(async () => (await (await api.get(apiBase + "/authoring")).json()).assignment.settings.grading.functionTests.find((s: { name: string }) => s.name === "target")?.cases.find((item: { title: string }) => item.title === "Depends on reference helper")?.referenceCheck.passed).toBe(false);
        await page.reload();
        await page.getByRole("tab", { name: "Grading", exact: true }).click();
        await page.getByRole("tab", { name: "Tests", exact: true }).click();
        await picker.click();
        await option(2, 3).click();
        await expect(titles).toHaveText(["Negative input", "Depends on reference helper"]);
        await expect(row("Depends on reference helper").locator(".hw-test-status")).toHaveText("Failed");
      }
      const singleRequest = page.waitForRequest(req => req.url().endsWith("/validate-function-tests") && req.method() === "POST");
      await row("Negative input").getByRole("button", { name: /^Run test/ }).click();
      expect((await singleRequest).postDataJSON().cases).toHaveLength(1);
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await page.getByRole("button", { name: /^Depends on reference helper/ }).click();
      if (language === "python") {
        await expect(editor.locator(".hw-test-diagnostic")).toContainText("still_missing");
        await editor.getByRole("textbox", { name: "Test code", exact: true }).fill(code);
        await expect(editor.locator(".hw-test-status")).toHaveText("Not checked");
        await editor.getByRole("button", { name: "Run test", exact: true }).click();
        await expect(editor.locator(".hw-test-status")).toHaveText("Passed", { timeout: 30000 });
      }
      await page.getByRole("combobox", { name: "Output matching" }).selectOption(language === "c" ? "contains_lines" : "regex");
      const expected = page.getByLabel(language === "c" ? "Expected output" : "Output pattern", { exact: true });
      await expected.fill("does-not-match");
      await editor.getByRole("button", { name: "Run test", exact: true }).click();
      await expect(editor.locator(".hw-test-status")).toHaveText("Failed", { timeout: 30000 });
      await editor.getByRole("button", { name: "Apply changes" }).click();
      await page.getByRole("button", { name: "Check with teacher solution" }).click();
      await page.getByRole("button", { name: "Review failed test" }).click();
      await expect(page.locator(".hw-test-diagnostic pre").first()).toHaveText("10");
      await expected.fill(language === "c" ? "0" : "^1[0-9]\\s*$");
      await editor.getByRole("button", { name: "Approve this test for grading" }).click();
      await expect(editor.locator(".hw-test-conformance")).toContainText("Teacher approved");
      await editor.getByRole("button", { name: "Apply changes" }).click();
      await inspectTarget(2, 3);
      await expect(page.getByRole("button", { name: /^Depends on reference helper/ })).toContainText(language === "c" ? "Contains lines" : "Regular expression");
      await page.getByRole("button", { name: "Check with teacher solution" }).click();
      await expect(page.locator(".hw-test-list").getByText("Passed", { exact: true })).toHaveCount(2, { timeout: 30000 });
      await page.screenshot({ path: test.info().outputPath("function-tests.png"), fullPage: true });
      if (language === "python") {
        await page.setViewportSize({ width: 390, height: 844 });
        await picker.click();
        await expect(chooser).toBeInViewport({ ratio: 1 });
        expect(await chooser.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
        await chooser.screenshot({ path: test.info().outputPath("function-picker-mobile.png") });
        await filter.press("Enter");
        await expect(picker).toContainText("target");
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
        await page.getByRole("button", { name: /^Depends on reference helper/ }).click();
        expect(await editor.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
        await editor.getByRole("button", { name: "Close", exact: true }).click();
      }
      await page.getByRole("button", { name: "Save", exact: true }).click();
      await expect.poll(async () => {
        const saved = (await (await api.get(apiBase + "/authoring")).json()).assignment.settings.grading.functionTests;
        return saved.find((suite: { name: string }) => suite.name === "target")?.cases.map((c: { origin: string }) => c.origin);
      }).toEqual(["ai", "ai"]);
      // Saving real cases must succeed even while a contributing rubric is still empty.
      const draftSettings = (await (await api.get(apiBase + "/authoring")).json()).assignment.settings.grading;
      expect(draftSettings).toMatchObject({ codeWeightPercent: 10, testWeightPercent: 90, code: { criteria: [] } });
      await responseJson(await api.post(`${course}/groups/${data.groupId}/activities`, { data: { activityId: id, metadata: { assessmentMode: "summative" } } }));
      await responseJson(await api.put(apiBase + "/workflow-settings", { data: { enabled: true } }));
      const endpoint = `${course}/groups/${data.groupId}/activities/assigned/${id}/coding-homework-grader`;
      await responseJson(await student.post(endpoint + "/preparation", { data: { kind: "zip", fileName: "submission.zip", expectedRevision: 0, base64: archive(submitted, 99) } }));
      const handIn = await responseJson<{ submission: { coreAttemptId: string } }>(await student.post(endpoint + "/hand-in", { data: { expectedRevision: 1 } }));
      const attemptId = handIn.submission.coreAttemptId;
      const solutionPath = apiBase + "/teacher-solution";
      const solutionBefore = await responseJson<{ revision: string; locked: boolean; files: Array<{ path: string; sha256: string }>; functions: Array<{ key: string; signature?: object }> }>(await api.get(solutionPath));
      const requirementsBefore = (await (await api.get(apiBase + "/authoring")).json()).requirements;
      const attemptBefore = await prisma.activityAttempt.findUniqueOrThrow({ where: { id: attemptId } });
      expect(solutionBefore.locked).toBe(true);
      const depKey = path + ":dep", functionPath = solutionPath + "?function=" + encodeURIComponent(depKey);
      const depBefore = await responseJson<{ declaration: string; body: string }>(await api.get(functionPath));
      expect((await student.patch(endpoint + "/teacher-solution", { data: { key: depKey, body: depBefore.body, expectedRevision: solutionBefore.revision } })).status()).toBe(403);
      await responseJson(await api.put(apiBase + "/workflow-settings", { data: { enabled: false } }));
      expect((await api.put(solutionPath, { data: { fileName: "replace." + (language === "c" ? "c" : "py"), base64: Buffer.from(ref).toString("base64") } })).status()).toBe(409);
      expect((await api.delete(solutionPath, { data: { kind: "function", key: depKey, expectedRevision: solutionBefore.revision } })).status()).toBe(409);
      await page.reload();
      await openHomeworkEditorSection(page, "Teacher solution");
      const editDep = selector.getByRole("button", { name: "Edit function: " + depKey, exact: true });
      const editFunction = page.getByRole("dialog", { name: "Edit function", exact: true });
      await expect(selector.locator('input[type="file"][accept=".zip"]')).toBeDisabled();
      await editDep.click();
      const editorBody = editFunction.getByRole("textbox", { name: "Function body", exact: true });
      await expect(editorBody).toHaveValue(depBefore.body);
      await expect(editFunction.getByText("Fixed declaration", { exact: true })).toBeVisible();
      await expect(editFunction.locator(".code-renderer-line-number").first()).toBeVisible();
      const brokenBody = language === "c" ? "\n  return x + step() + 1;\n" : "\n    return x + step() + 1";
      await editorBody.fill(brokenBody);
      await page.keyboard.press("Escape");
      await page.getByRole("dialog", { name: "Discard function changes?" }).getByRole("button", { name: "Keep editing" }).click();
      await expect(editorBody).toHaveValue(brokenBody);
      await editFunction.getByRole("button", { name: "Save function" }).click();
      await expect(editFunction).toHaveCount(0);
      expect((await api.patch(solutionPath, { data: { key: depKey, body: depBefore.body, expectedRevision: solutionBefore.revision } })).status()).toBe(409);
      const gradeEndpoint = `${course}/gradebook/attempts/${attemptId}/regrade`;
      const withBrokenReference = await api.post(gradeEndpoint, { data: { reason: "Broken reference check" } });
      expect(withBrokenReference.status()).toBe(409);
      expect((await withBrokenReference.json()).error.code).toBe("HOMEWORK_TEST_SETUP");
      await editDep.click();
      await expect(editorBody).toHaveValue(brokenBody);
      const correctedBody = language === "c" ? "\n  return x + step();\n" : "\n    return x + step()  # corrected";
      await editorBody.fill(correctedBody);
      await editFunction.getByRole("button", { name: "Save function" }).click();
      await expect(editFunction).toHaveCount(0);
      const solutionAfter = await responseJson<typeof solutionBefore>(await api.get(solutionPath));
      expect(solutionAfter.revision).not.toBe(solutionBefore.revision);
      expect(solutionAfter.locked).toBe(true);
      expect(solutionAfter.files.map(file => file.path)).toEqual(solutionBefore.files.map(file => file.path));
      expect(solutionAfter.files.filter(file => file.path !== path)).toEqual(solutionBefore.files.filter(file => file.path !== path));
      expect(solutionAfter.functions.map(fn => [fn.key, fn.signature])).toEqual(solutionBefore.functions.map(fn => [fn.key, fn.signature]));
      expect(await responseJson<{ declaration: string; body: string }>(await api.get(functionPath))).toMatchObject({ declaration: depBefore.declaration, body: correctedBody });
      expect((await (await api.get(apiBase + "/authoring")).json()).requirements).toEqual(requirementsBefore);
      expect(await prisma.activityAttempt.findUnique({ where: { id: attemptId } })).toEqual(attemptBefore);
      if (language === "c") {
        const reportPath = endpoint.replace(/\/coding-homework-grader$/, "") + "/grading-report";
        const beforeGrading = await api.post(reportPath, { data: { participantId: attemptBefore!.participantId, attemptId, locale: "en" } });
        expect(beforeGrading.ok()).toBe(true);
        const summary = execFileSync("pdftotext", ["-layout", "-f", "1", "-l", "1", "-", "-"], { input: await beforeGrading.body(), encoding: "utf8" });
        expect(summary).toContain("Not graded");
        expect(summary).toContain("Pending");
      }
      await page.getByRole("tab", { name: "Grading", exact: true }).click();
      await responseJson(await api.post(`${course}/gradebook/attempts/${attemptId}/regrade`, { data: { reason: "Function tests" } }));
      const partial = await prisma.grade.findFirstOrThrow({ where: { selectedAttemptId: attemptId } });
      expect(partial.rawScore).toBe(67.5);
      expect((await api.patch(`${course}/gradebook/items/${partial.gradebookItemId}/release`, { data: { released: true } })).status()).toBe(409);
      await page.getByRole("tab", { name: "General", exact: true }).click();
      await page.getByRole("switch", { name: "Use code rubric", exact: true }).uncheck();
      await expect(page.getByLabel("Test points", { exact: true })).toHaveValue("100");
      await page.getByRole("button", { name: "Save", exact: true }).click();
      await expect.poll(async () => (await (await api.get(apiBase + "/authoring")).json()).assignment.settings.grading.codeRubricEnabled).toBe(false);
      await responseJson(await api.post(`${course}/gradebook/attempts/${attemptId}/regrade`, { data: { reason: "Tests only" } }));
      const grade = await prisma.grade.findFirstOrThrow({ where: { selectedAttemptId: attemptId } });
      expect(grade.rawScore).toBe(75);
      expect(model.requests).toHaveLength(afterGeneration);
      if (language === "c") {
        // The fixture returns one case with empty directions, fewer than the requested minimum.
        const before = calls().length;
        const invalidCount = await model.api.post(apiBase + "/generate-function-tests", { data: { filePath: path, name: "target", prompt: "", minTests: 2, maxTests: 2, directives: "" } });
        expect(invalidCount.status()).toBe(422);
        expect(calls()).toHaveLength(before + 2);
      }
      const beforeRetiredRoute = model.requests.length;
      const retiredRoute = await model.api.post(apiBase + "/review-function-tests", { data: {
        filePath: path, name: "target", prompt: "", cases: [{ title: "Manual case", origin: "manual", code, stdin: "", expectedOutput: "10" }]
      } });
      expect(retiredRoute.status()).toBe(404);
      expect(model.requests).toHaveLength(beforeRetiredRoute);
      const review = await responseJson<{ review: { feedback: { testResults: { name: string; passed: number }[] } } }>(await api.get(`${course}/gradebook/attempts/${attemptId}/ai-feedback`));
      expect(review.review.feedback.testResults).toEqual(expect.arrayContaining([expect.objectContaining({ name: "dep", passed: 0 }), expect.objectContaining({ name: "target", passed: 1, total: 1 })]));
      expect(review.review.feedback.testResults.map(item => item.name)).not.toContain("starter");
      await responseJson(await api.patch(`${course}/gradebook/items/${grade.gradebookItemId}/release`, { data: { released: true } }));
      const released = JSON.stringify(await responseJson(await student.get(`${course}/groups/${data.groupId}/grades`)));
      expect(released).toContain("testScore");
      expect(released).not.toContain("Depends on reference helper");
      expect(released).not.toContain("privateTestCases");
      expect(released).not.toContain("privateLatestTestRun");
      expect(released).not.toContain("expectedOutput");
      if (language === "c") {
        const courseRecord = await prisma.course.findUniqueOrThrow({ where: { id: data.courseId } });
        await prisma.course.update({ where: { id: data.courseId }, data: { metadata: {
          ...courseRecord.metadata as Prisma.InputJsonObject,
          aiSettings: { automaticFeedbackEnabled: true, assessmentFeedbackAiAgentConnectionId: model.connection.id }
        } } });
        const getLatest = async () => (await responseJson<{ review: { submission: { latestTestRun: { finishedAt: string } } } }>(
          await api.get(`${course}/gradebook/attempts/${attemptId}/ai-feedback`))).review.submission.latestTestRun;
        const earlier = await getLatest();
        const { run } = await responseJson<{ run: { id: string } }>(await model.api.post(`${course}/gradebook/activities/${id}/ai-grading-runs`, { data: { attemptIds: [attemptId] } }));
        const runPath = `${course}/gradebook/ai-grading-runs/${run.id}`;
        await responseJson(await model.api.post(`${runPath}/attempts/${attemptId}`));
        expect(await getLatest()).toEqual(earlier);
        await responseJson(await model.api.patch(runPath, { data: { action: "finish" } }));
        expect((await getLatest()).finishedAt > earlier.finishedAt).toBe(true);
      }
      const openTestResults = async () => {
        await page.goto(`/courses/${data.courseId}/gradebook/activities/${id}?report=students`);
        const row = page.locator(".table-row-gradebook-detail").filter({ hasText: credentialsFor("student").email });
        await row.getByRole("button", { name: /^Actions for / }).click();
        await page.getByRole("menuitem", { name: "Review and grade", exact: true }).click();
        const dialog = page.getByRole("dialog", { name: "Review and grade", exact: true });
        await dialog.getByRole("tab", { name: "Test results", exact: true }).click();
        return { dialog, panel: dialog.getByRole("tabpanel", { name: "Test results", exact: true }) };
      };
      if (language === "c") {
        const { dialog, panel } = await openTestResults();
        await panel.getByRole("tab", { name: /^dep\b/ }).click();
        await expect(panel.getByLabel("Expected output", { exact: true })).toHaveText("5");
        await expect(panel.getByLabel("Actual output", { exact: true })).toHaveText("0");
        await panel.getByRole("tab", { name: /^target\b/ }).click();
        const targetCase = panel.locator(".homework-test-run-case").filter({ hasText: "Depends on reference helper" });
        await expect(targetCase.getByLabel("Expected output", { exact: true })).toHaveText("0");
        await expect(targetCase.getByLabel("Actual output", { exact: true })).toHaveText("10");
        const downloading = page.waitForEvent("download");
        await dialog.getByRole("button", { name: "Download grading report (PDF)", exact: true }).click();
        const report = test.info().outputPath("homework-function-grading-report.pdf");
        await (await downloading).saveAs(report);
        const summary = execFileSync("pdftotext", ["-layout", "-f", "1", "-l", "1", report, "-"], { encoding: "utf8" });
        const details = execFileSync("pdftotext", ["-layout", "-f", "2", report, "-"], { encoding: "utf8" });
        expect(summary).toContain("75 / 100");
        expect(summary).not.toContain("Depends on reference helper");
        expect(details).toContain("Contribution to total 0 / 25");
        expect(details).toContain("Contribution to total 75 / 75");
        expect(details).toMatch(/Dependency\s+Failed/);
        expect(details).toMatch(/Depends on reference helper\s+Passed/);
        expect(details).not.toContain("Actual output");
        await panel.getByRole("tab", { name: /^dep\b/ }).click();
        const dependency = panel.locator(".homework-test-run-case").filter({ hasText: "Dependency" });
        await dependency.getByRole("combobox", { name: "Override result", exact: true }).selectOption("passed");
        await expect(dependency).toContainText("Recorded result · Failed");
        await expect(dependency.getByLabel("Actual output", { exact: true })).toHaveText("0");
        await dialog.getByRole("tab", { name: "Grade overview", exact: true }).click();
        await expect(dialog.locator('output[aria-label="Final grade"]')).toHaveText("100 / 100");
        await dialog.getByRole("button", { name: "Save review", exact: true }).click();
        const savedGrade = async () => prisma.grade.findFirstOrThrow({ where: { selectedAttemptId: attemptId } });
        await expect.poll(async () => (await savedGrade()).normalizedScore).toBe(100);
        await dialog.getByRole("spinbutton", { name: /Tests.*Score/ }).fill("90");
        await dialog.getByRole("button", { name: "Save review", exact: true }).click();
        await expect.poll(async () => (await savedGrade()).normalizedScore).toBe(90);

        // Simulate a legacy result whose pass/fail snapshot predates saved outputs.
        await prisma.$executeRaw`UPDATE "PluginCodingHomeworkSubmission" SET metadata=metadata-'privateLatestTestRun' WHERE "coreAttemptId"=${attemptId}`;
        const legacy = await openTestResults();
        await expect(legacy.panel.getByText("Only pass and fail results were saved for this run.")).toBeVisible();
        expect((await student.post(`${course}/gradebook/attempts/${attemptId}/regrade`, { data: {} })).status()).toBe(403);
        await legacy.panel.getByRole("button", { name: "Run tests", exact: true }).click();
        await expect.poll(async () => (await savedGrade()).normalizedScore, { timeout: 30_000 }).toBe(75);
        const latest = legacy.panel.getByRole("region", { name: "Test results", exact: true });
        await latest.getByRole("tab", { name: /^dep\b/ }).click();
        await expect(latest.getByLabel("Expected output", { exact: true })).toHaveText("5");
        await expect(latest.getByLabel("Actual output", { exact: true })).toHaveText("0");
        await expect(latest.getByRole("combobox", { name: "Override result", exact: true })).toHaveValue("");
        await expect(legacy.panel.getByRole("tablist", { name: "Tested functions", exact: true })).toHaveCount(1);
        await page.setViewportSize({ width: 390, height: 844 });
        expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
        await page.setViewportSize({ width: 1280, height: 900 });
        await page.goto(`/courses/${data.courseId}/activities/${id}`);
        await page.getByRole("tab", { name: "Grading", exact: true }).click();
      }
      await page.getByRole("tab", { name: "Tests", exact: true }).click();
      await picker.click();
      await chooser.getByRole("option", { name: "dep, Tests 1, Weight 1", exact: true }).click();
      await page.getByRole("spinbutton", { name: "Function weight", exact: true }).fill("0");
      await picker.click();
      await expect(chooser.getByRole("option", { name: "dep, Tests 1, Weight 0", exact: true })).toBeVisible();
      await page.keyboard.press("Escape");
      await page.getByRole("button", { name: "Save", exact: true }).click();
      async function waitForWeight(name: string, weight: number) {
        await expect.poll(async () => (await (await api.get(apiBase + "/authoring")).json()).assignment.settings.grading.functionTests
          .find((item: { name: string }) => item.name === name)?.weight).toBe(weight);
      }
      await waitForWeight("dep", 0);
      await responseJson(await api.post(`${course}/gradebook/attempts/${attemptId}/regrade`, { data: { reason: "Grade with an unscored function" } }));
      const scoredGrade = await prisma.grade.findFirstOrThrow({ where: { selectedAttemptId: attemptId } });
      expect(scoredGrade.rawScore).toBe(100);
      const unscoredReview = await responseJson<{ review: { feedback: { privateTestCases: unknown[] } } }>(await api.get(`${course}/gradebook/attempts/${attemptId}/ai-feedback`));
      expect(unscoredReview.review.feedback.privateTestCases).toEqual(expect.arrayContaining([
        expect.objectContaining({ name: "dep", title: "Dependency", weight: 0, passed: false, referencePassed: true })
      ]));
      await picker.click();
      await option(2, 3).click();
      await page.getByRole("spinbutton", { name: "Function weight", exact: true }).fill("0");
      await page.getByRole("button", { name: "Save", exact: true }).click();
      await waitForWeight("target", 0);
      const reportOnly = await responseJson<{ deferred: string }>(await api.post(`${course}/gradebook/attempts/${attemptId}/regrade`, { data: { reason: "Report all unscored tests" } }));
      expect(reportOnly.deferred).toContain("Unscored function test results");
      const report = await responseJson<{ review: { submission: { unscoredTestRun: { testResults: unknown[] } } } }>(await api.get(`${course}/gradebook/attempts/${attemptId}/ai-feedback`));
      expect(report.review.submission.unscoredTestRun.testResults).toEqual(expect.arrayContaining([
        expect.objectContaining({ name: "dep", weight: 0, passed: 0, total: 1 }),
        expect.objectContaining({ name: "target", weight: 0, passed: 1, total: 1 })
      ]));
      expect(await prisma.grade.findUnique({ where: { id: scoredGrade.id } })).toEqual(scoredGrade);
      const releasedUnscored = JSON.stringify(await responseJson(await student.get(`${course}/groups/${data.groupId}/grades`)));
      expect(releasedUnscored).toContain("unscoredTestResults");
      expect(releasedUnscored).not.toContain("privateTestCases");
      if (language === "c") {
        const { dialog, panel } = await openTestResults();
        const latest = panel.getByRole("region", { name: "Test results", exact: true });
        await latest.getByRole("tab", { name: /^dep\b/ }).click();
        await latest.getByRole("combobox", { name: "Override result", exact: true }).selectOption("passed");
        await dialog.getByRole("button", { name: "Save review", exact: true }).click();
        await expect.poll(async () => {
          const saved = (await (await api.get(`${course}/gradebook/attempts/${attemptId}/ai-feedback`)).json()).review.feedback;
          return saved.privateUnscoredTestOverrides?.values;
        }).toEqual({ 0: "passed" });
        expect((await prisma.grade.findUniqueOrThrow({ where: { id: scoredGrade.id } })).rawScore).toBe(100);
      }
      // Pull in the helper and its declarations without using the student's changed reference signature.
      const saved = await responseJson<{ assignment: Record<string, unknown> & { settings: Record<string, unknown> }; requirements: { requirements: unknown } }>(await api.get(apiBase + "/authoring"));
      const dependencyCases = ["lab_afficher_grille", "lab_est_cases_adjacentes"].map(name => ({
        filePath: extraPath, name, weight: 1, cases: [{ title: "Check supporting code", stdin: "", expectedOutput: "0",
          code: language === "c" ? `printf("%d", ${name}());` : `print(${name}())` }]
      }));
      await responseJson(await api.put(apiBase + "/authoring", { data: { assignment: { ...saved.assignment, settings: {
        ...saved.assignment.settings, grading: { ...grading, testWeightPercent: 100, codeWeightPercent: 0, functionTests: dependencyCases }
      } }, requirements: saved.requirements.requirements } }));
      await responseJson(await api.post(`${course}/gradebook/attempts/${attemptId}/regrade`, { data: { reason: "Verify supporting code and teacher precedence" } }));
      expect(await prisma.activityGradingReview.count({ where: { attemptId, status: "required" } })).toBe(0);
      expect((await prisma.grade.findFirstOrThrow({ where: { selectedAttemptId: attemptId } })).rawScore).toBe(50);
      const { panel } = await openTestResults();
      const latest = panel.getByRole("region", { name: "Test results", exact: true });
      await expect(latest.getByRole("tab", { name: /^lab_afficher_grille/ }).locator(".status-pill")).toHaveText("Passed");
      await expect(latest.getByLabel("Actual output", { exact: true })).toHaveText("0");
      await latest.getByRole("tab", { name: /^lab_est_cases_adjacentes/ }).click();
      await expect(latest.getByLabel("Expected output", { exact: true })).toHaveText("0");
      await expect(latest.getByLabel(language === "c" ? "Compiler output" : "Standard error", { exact: true })).toContainText("shared_choice");
      if (language === "c") {
        const reviewPath = `${course}/gradebook/attempts/${attemptId}/ai-feedback`;
        const saved = await responseJson<{ review: { feedback: Record<string, unknown> & { feedbackHash: string } } }>(await api.get(reviewPath));
        await responseJson(await api.patch(reviewPath, { data: { expectedFeedbackHash: saved.review.feedback.feedbackHash,
          feedback: { ...saved.review.feedback, privateComponentOverrides: { tests: 37 } } } }));
        await prisma.activityGradingReview.create({ data: { targetKey: `attempt:${attemptId}`, attemptId, pluginKey: "coding-homework-grader",
          reasonCode: "coding-homework-grader.isolation", message: "An earlier execution requires review." } });
        const pending = await responseJson<{ result: null; componentSaved: boolean }>(await api.post(`${course}/gradebook/attempts/${attemptId}/regrade`, { data: {} }));
        expect(pending).toMatchObject({ result: null, componentSaved: true });
        expect((await prisma.grade.findFirstOrThrow({ where: { selectedAttemptId: attemptId } })).rawScore).toBe(37);
        const updated = await responseJson<{ review: { feedback: { testScore: number }; gradingReviews: unknown[] } }>(await api.get(reviewPath));
        expect(updated.review.feedback.testScore).toBe(50);
        expect(updated.review.gradingReviews).toHaveLength(1);
      }
    } finally { await model.close(); await student.dispose(); }
  });
}
