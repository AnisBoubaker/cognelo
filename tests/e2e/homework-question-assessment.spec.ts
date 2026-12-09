import { prisma } from "@cognelo/db";
import type { APIRequestContext } from "@playwright/test";
import { test, expect } from "./fixtures/bank-course";
import { responseJson } from "./fixtures/activity-suite";
import { createAuthenticatedApi, createAuthenticatedApiWithCredentials, credentialsFor } from "./fixtures/auth";
import { homeworkModelFixture } from "./fixtures/homework-model";
import { openActivityReportActions, openAutomaticGradingOptions, runOnlyGradingOption } from "./fixtures/gradebook-ui";
import { homeworkAssessmentPolicy as policy, prepareHomeworkAssessment as prepare, submitHomeworkAnswers as submitAnswers } from "./fixtures/homework-assessment";
import { homeworkGradingPolicy } from "../../packages/plugin-activities/plugin-coding-homework-grader/src/rubric";

test("a student's challenge-answer action assesses only that student and leaves another eligible student untouched", async ({ bankCourse: data, teacherApi: api, browser }) => {
  test.setTimeout(120_000);
  const model = await homeworkModelFixture(data), student = await createAuthenticatedApi("student");
  let peer: APIRequestContext | undefined, peerId: string | undefined;
  try {
    const seed = await prisma.user.findUniqueOrThrow({ where: { email: credentialsFor("student").email } });
    const email = `answer-peer-${data.token}@example.test`;
    const account = await prisma.user.create({ data: { email, passwordHash: seed.passwordHash, firstName: "Other", lastName: "Student", isActive: true, emailVerifiedAt: new Date(), roles: { create: { role: { connect: { key: "student" } } } } } });
    peerId = account.id;
    await responseJson(await api.post(`/api/courses/${data.courseId}/groups/${data.groupId}/participants`, { data: { email, role: "student" } }));
    peer = await createAuthenticatedApiWithCredentials({ email, password: credentialsFor("student").password });
    const { course, id, attempt, endpoint } = await prepare(data, api, model, student, 0);
    const page = await model.page(browser);
    await page.goto(`/courses/${data.courseId}/gradebook/activities/${id}`);
    const peerRow = page.locator(".table-row-gradebook-detail").filter({ hasText: email });
    await peerRow.getByRole("button", { name: /^Actions for / }).click();
    await expect(page.getByRole("menuitem", { name: "Rerun automatic grading", exact: true })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await submitAnswers(peer, endpoint, 0);
    await page.reload();
    const studentRow = page.locator(".table-row-gradebook-detail").filter({ hasText: credentialsFor("student").email });
    const studentName = await studentRow.locator("strong").first().innerText();
    const openAction = async () => {
      await studentRow.getByRole("button", { name: /^Actions for / }).click();
      return openAutomaticGradingOptions(page);
    };
    const cancelled = await openAction();
    await expect(cancelled).toContainText(studentName);
    await expect(cancelled.getByRole("checkbox", { name: "Grade challenge answers with AI", exact: true })).toBeChecked();
    await cancelled.getByRole("button", { name: "Cancel", exact: true }).click();
    expect(model.requests.filter(request => request.systemPrompt?.includes("You assess programming homework"))).toHaveLength(0);
    const confirmation = await openAction();
    const creation = page.waitForRequest(request => request.method() === "POST" && request.url().endsWith(`/activities/${id}/ai-grading-runs`));
    await runOnlyGradingOption(confirmation, "Grade challenge answers with AI");
    expect((await creation).postDataJSON()).toEqual({ componentIds: ["challenge-answers"], attemptIds: [attempt.id] });
    await expect(studentRow.getByRole("button", { name: "Possible unauthorized assistance", exact: true })).toBeVisible({ timeout: 30_000 });
    await expect(peerRow.getByRole("button", { name: "Possible unauthorized assistance", exact: true })).toHaveCount(0);
    expect(model.requests.filter(request => request.systemPrompt?.includes("You assess programming homework"))).toHaveLength(2);
    const peerAttempt = await prisma.activityAttempt.findFirstOrThrow({ where: { activityId: id, userId: peerId } });
    const peerReview = (await responseJson<{ review: { feedback: { questionsScore: number | null } } }>(await api.get(`${course}/gradebook/attempts/${peerAttempt.id}/ai-feedback`))).review;
    expect(peerReview.feedback.questionsScore).toBeNull();
    expect(await prisma.grade.count({ where: { gradebookItemId: attempt.gradebookItemId } })).toBe(0);
  } finally { await student.dispose(); await peer?.dispose(); if (peerId) await prisma.user.deleteMany({ where: { id: peerId } }); await model.close(); }
});

test("challenge-only class assessment preserves code, updates answer grades, and shows a core warning icon under either threshold rule", async ({ bankCourse: data, teacherApi: api, browser }) => {
  test.setTimeout(120_000);
  const model = await homeworkModelFixture(data), student = await createAuthenticatedApi("student");
  try {
    const { course, id, base, attempt } = await prepare(data, api, model, student, 30, { includeTests: true });
    const page = await model.page(browser);
    await page.goto(`/courses/${data.courseId}/activities/${id}`);
    await page.getByRole("tab", { name: "Grading", exact: true }).click();
    await page.getByRole("tab", { name: "Challenge questions", exact: true }).click();
    await expect(page.getByRole("switch", { name: "Warn about low challenge-answer scores", exact: true })).toBeChecked();
    await page.getByLabel("Warning threshold (%)", { exact: true }).fill("60");
    await page.getByRole("combobox", { name: "Trigger warning when", exact: true }).selectOption("any");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect.poll(async () => (await responseJson<{ assignment: { settings: { grading: ReturnType<typeof policy> } } }>(await api.get(`${base}/authoring`))).assignment.settings.grading.questionWarning).toEqual({ enabled: true, thresholdPercent: 60, mode: "any" });
    const reviewPath = `${course}/gradebook/attempts/${attempt.id}/ai-feedback`;
    const draft = (await responseJson<{ review: { feedback: { code: { criteria: Array<{ scorePercent: number | null; feedback: string }> } } } }>(await api.get(reviewPath))).review.feedback;
    draft.code.criteria[0].scorePercent = 90; draft.code.criteria[0].feedback = "Preserve this teacher code assessment.";
    await responseJson(await api.patch(reviewPath, { data: { feedback: draft, expectedFeedbackHash: null } }));
    await page.goto(`/courses/${data.courseId}/gradebook/activities/${id}?groupId=${data.groupId}`);
    await openActivityReportActions(page);
    const confirmation = await openAutomaticGradingOptions(page);
    await expect(confirmation.getByRole("checkbox", { checked: true })).toHaveCount(3);
    await expect(confirmation.getByRole("checkbox", { name: "Re-run automated tests", exact: true })).toBeChecked();
    await runOnlyGradingOption(confirmation, "Grade challenge answers with AI");
    const flag = page.getByRole("button", { name: "Possible unauthorized assistance", exact: true });
    await expect(flag).toBeVisible({ timeout: 30_000 });
    await flag.focus();
    await expect(page.getByRole("tooltip")).toContainText("question scores (1: 40%) are below 60%");
    await page.screenshot({ path: test.info().outputPath("evaluation-flag-desktop.png"), fullPage: true });
    await page.keyboard.press("Escape");
    const saved = (await responseJson<{ review: { feedback: { codeScore: number; questionsScore: number; combinedScore: number; code: { criteria: Array<{ feedback: string }> } } } }>(await api.get(reviewPath))).review.feedback;
    expect(saved).toMatchObject({ codeScore: 90, questionsScore: 60, combinedScore: 81 });
    expect(saved.code.criteria[0].feedback).toBe("Preserve this teacher code assessment.");
    const assessments = model.requests.filter(request => request.systemPrompt?.includes("You assess programming homework"));
    expect(assessments).toHaveLength(2);
    expect(assessments.every(request => JSON.parse(request.userPrompt!).evidence.answer !== undefined)).toBe(true);
    const gradedRow = page.locator(".table-row-gradebook-detail").filter({ hasText: credentialsFor("student").email });
    await gradedRow.getByRole("button", { name: /^Actions for / }).click();
    await runOnlyGradingOption(await openAutomaticGradingOptions(page), "Grade the code according to the rubric with AI");
    await expect.poll(async () => (await (await api.get(reviewPath)).json()).review.feedback.combinedScore).toBe(74);
    const codeRun = (await (await api.get(reviewPath)).json()).review;
    expect(codeRun.feedback).toMatchObject({ codeScore: 80, questionsScore: 60 });
    expect(codeRun.submission.latestTestRun).toBeNull();
    expect(model.requests.filter(request => request.systemPrompt?.includes("You assess programming homework") && JSON.parse(request.userPrompt!).evidence.answer !== undefined)).toHaveLength(2);
    const authoring = await responseJson<{ assignment: Record<string, unknown> & { settings: Record<string, unknown> }; requirements: { requirements: unknown } }>(await api.get(`${base}/authoring`));
    const current = authoring.assignment, requirements = authoring.requirements.requirements;
    const runner = await prisma.executionRunner.findFirst({ where: { runnerType: "judge0", isEnabled: true }, orderBy: [{ position: "asc" }, { id: "asc" }] });
    if (runner && ["localhost", "127.0.0.1"].includes(new URL(runner.baseUrl).hostname)) {
      const grading = homeworkGradingPolicy(current.settings);
      await responseJson(await api.put(`${base}/authoring`, { data: { assignment: { ...current, settings: { ...current.settings, grading: {
        ...grading, codeWeightPercent: 50, testWeightPercent: 20, functionTests: grading.functionTests!.map(suite => ({ ...suite, weight: 1 }))
      } } }, requirements } }));
      const { run } = await responseJson<{ run: { id: string } }>(await model.api.post(`${course}/gradebook/activities/${id}/ai-grading-runs`, { data: {
        attemptIds: [attempt.id], componentIds: ["function-tests", "code-rubric", "challenge-answers"]
      } }));
      const runPath = `${course}/gradebook/ai-grading-runs/${run.id}`;
      await responseJson(await model.api.post(`${runPath}/attempts/${attempt.id}`));
      await responseJson(await model.api.patch(runPath, { data: { action: "finish" } }));
      const combined = (await (await api.get(reviewPath)).json()).review;
      expect(combined.feedback).toMatchObject({ codeScore: 80, questionsScore: 60, testScore: 100, combinedScore: 78 });
      expect(combined.submission.latestTestRun.cases[0]).toMatchObject({ title: "Addition", passed: true });
    }
    const meanPolicy = { ...policy(), questionWarning: { enabled: true, thresholdPercent: 60, mode: "mean" } };
    await responseJson(await api.put(`${base}/authoring`, { data: { assignment: { ...current, settings: { ...current.settings, grading: meanPolicy } }, requirements } }));
    await page.reload(); await expect(flag).toHaveCount(0);
    await responseJson(await api.put(`${base}/authoring`, { data: { assignment: { ...current, settings: { ...current.settings, grading: { ...meanPolicy, questionWarning: { ...meanPolicy.questionWarning, thresholdPercent: 65 } } } }, requirements } }));
    await page.reload(); await expect(flag).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 }); await flag.click();
    await expect(page.getByRole("tooltip")).toContainText("average 60% is below 65%");
    await page.screenshot({ path: test.info().outputPath("evaluation-flag-mobile.png"), fullPage: true });
    const bounds = await page.getByRole("tooltip").boundingBox(); expect(bounds!.x).toBeGreaterThanOrEqual(0); expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(391);
    await page.keyboard.press("Escape");
    await responseJson(await api.patch(`${course}/gradebook/items/${attempt.gradebookItemId}/release`, { data: { released: true } }));
    const learner = JSON.stringify(await responseJson(await student.get(`${course}/groups/${data.groupId}/grades`)));
    expect(learner).not.toContain("evaluationFlags"); expect(learner).not.toContain("possible_unauthorized_assistance");
    expect((await student.post(`${course}/gradebook/activities/${id}/ai-grading-runs`, { data: { actionId: "challenge-answers", attemptIds: [attempt.id] } })).status()).toBe(403);
    await responseJson(await api.put(`${base}/authoring`, { data: { assignment: { ...current, settings: { ...current.settings, grading: {
      ...meanPolicy, assessQuestions: false, codeWeightPercent: 100, questionsWeightPercent: 0
    } } }, requirements } }));
    await page.reload(); await expect(flag).toHaveCount(0);
    await openActivityReportActions(page);
    await expect(page.getByRole("menuitem", { name: "Assess challenge answers with AI", exact: true })).toHaveCount(0);
    await page.getByRole("menuitem", { name: "Rerun automatic grading", exact: true }).click();
    const single = page.getByRole("dialog", { name: "Prepare batch AI grading", exact: true });
    await expect(single).toBeVisible();
    await expect(page.getByRole("dialog", { name: "Rerun automatic grading", exact: true })).toHaveCount(0);
    await single.getByRole("button", { name: "Cancel", exact: true }).click();
    expect((await model.api.post(`${course}/gradebook/activities/${id}/ai-grading-runs`, { data: { actionId: "challenge-answers", attemptIds: [attempt.id] } })).status()).toBe(409);
  } finally { await student.dispose(); await model.close(); }
});

test("core warnings are visible before a grade exists and final overrides survive answer reassessment", async ({ bankCourse: data, teacherApi: api, browser }) => {
  test.setTimeout(120_000);
  const model = await homeworkModelFixture(data), student = await createAuthenticatedApi("student");
  try {
    const { course, id, attempt } = await prepare(data, api, model, student, 0);
    const runs = `${course}/gradebook/activities/${id}/ai-grading-runs`;
    expect((await model.api.post(runs, { data: { actionId: "unknown", attemptIds: [attempt.id] } })).status()).toBe(409);
    let firstAssessment = true;
    const assess = async () => {
      const { run } = await responseJson<{ run: { id: string } }>(await model.api.post(runs, { data: { actionId: "challenge-answers", attemptIds: [attempt.id] } }));
      const path = `${course}/gradebook/ai-grading-runs/${run.id}`;
      await responseJson(await model.api.post(`${path}/attempts/${attempt.id}`));
      if (firstAssessment) {
        const staged = await responseJson<{ gradebook: { rows: Array<{ evaluationFlags?: unknown[] }> } }>(await api.get(`${course}/gradebook?activityId=${id}`));
        expect(staged.gradebook.rows[0].evaluationFlags ?? []).toEqual([]);
      }
      await responseJson(await model.api.patch(path, { data: { action: "finish" } }));
      firstAssessment = false;
    };
    await assess();
    expect(await prisma.grade.count({ where: { selectedAttemptId: attempt.id } })).toBe(0);
    const page = await model.page(browser);
    await page.goto(`/courses/${data.courseId}/gradebook/activities/${id}`);
    const flag = page.getByRole("button", { name: "Possible unauthorized assistance", exact: true });
    await expect(flag).toBeVisible();
    const cell = flag.locator("xpath=ancestor::*[contains(@class, 'gradebook-grade-cell')]");
    await expect(cell.locator("strong")).toHaveText("-");
    const flags = await responseJson<{ gradebook: { rows: Array<{ evaluationFlags: unknown[]; score: number | null }> } }>(await api.get(`${course}/gradebook?activityId=${id}`));
    expect(flags.gradebook.rows[0].score).toBeNull(); expect(flags.gradebook.rows[0].evaluationFlags).toHaveLength(1);
    const reviewPath = `${course}/gradebook/attempts/${attempt.id}/ai-feedback`;
    const review = (await responseJson<{ review: { feedback: { questions: Array<{ criteria: Array<{ scorePercent: number }> }>; feedbackHash: string } } }>(await api.get(reviewPath))).review;
    for (const question of review.feedback.questions) question.criteria[0].scorePercent = 90;
    await responseJson(await api.patch(reviewPath, { data: { feedback: review.feedback, expectedFeedbackHash: review.feedback.feedbackHash } }));
    await page.reload(); await expect(flag).toHaveCount(0);
    expect(await prisma.grade.count({ where: { selectedAttemptId: attempt.id } })).toBe(0);
    await assess();
    await responseJson(await api.patch(`${course}/gradebook/items/${attempt.gradebookItemId}/participants/${attempt.participantId}/override`, { data: { score: 95, maxScore: 100, reason: "Teacher final decision", expectedGradeUpdatedAt: null } }));
    await assess();
    const grade = await prisma.grade.findFirstOrThrow({ where: { participantId: attempt.participantId, gradebookItemId: attempt.gradebookItemId } });
    expect(grade.normalizedScore).toBe(95); expect(grade.source).toBe("override");
  } finally { await student.dispose(); await model.close(); }
});
