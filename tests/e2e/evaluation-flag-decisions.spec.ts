import { prisma } from "@cognelo/db";
import type { EvaluationFlagReview } from "@cognelo/contracts";
import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures/bank-course";
import { responseJson } from "./fixtures/activity-suite";
import { createAuthenticatedApi, credentialsFor } from "./fixtures/auth";
import { homeworkModelFixture } from "./fixtures/homework-model";
import { prepareHomeworkAssessment, assessHomeworkAnswers } from "./fixtures/homework-assessment";

const title = "Review unauthorized assistance flag";
async function openReview(page: Page) {
  await page.getByRole("button", { name: /^Actions for / }).click();
  await page.getByRole("menuitem", { name: title, exact: true }).click();
  const dialog = page.getByRole("dialog", { name: title, exact: true });
  await expect(dialog.getByLabel("Teacher decision", { exact: true })).toBeVisible();
  return dialog;
}
async function saveDecision(page: Page, value: string, reason: string) {
  const dialog = await openReview(page);
  await dialog.getByLabel("Teacher decision", { exact: true }).selectOption(value);
  await dialog.getByLabel("Reason for this decision", { exact: true }).fill(reason);
  await dialog.getByRole("button", { name: "Save decision", exact: true }).click();
  await expect(dialog).toBeHidden();
}

test("teachers confirm, overrule and reset a Homework warning with private research history and no grade changes", async ({ bankCourse: data, teacherApi: api, browser }) => {
  test.setTimeout(120_000);
  const model = await homeworkModelFixture(data), student = await createAuthenticatedApi("student");
  try {
    const { course, id, attempt } = await prepareHomeworkAssessment(data, api, model, student, 0);
    await assessHomeworkAnswers(model.api, course, id, attempt.id);
    const path = `${course}/gradebook/attempts/${attempt.id}/evaluation-flag`;
    const initial = (await responseJson<{ review: EvaluationFlagReview }>(await api.get(path))).review;
    expect(initial.automaticFlagged).toBe(true);
    const page = await model.page(browser);
    await page.goto(`/courses/${data.courseId}/gradebook/activities/${id}`);
    await expect(page.getByRole("button", { name: "Possible unauthorized assistance", exact: true })).toBeVisible();
    const draft = await openReview(page);
    await draft.getByLabel("Reason for this decision", { exact: true }).fill("Unsaved review note");
    await draft.getByRole("button", { name: "Cancel", exact: true }).click();
    let discard = page.getByRole("dialog", { name: "Please confirm", exact: true });
    await discard.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(draft.getByLabel("Reason for this decision", { exact: true })).toHaveValue("Unsaved review note");
    await draft.getByRole("button", { name: "Cancel", exact: true }).click();
    discard = page.getByRole("dialog", { name: "Please confirm", exact: true });
    await discard.getByRole("button", { name: "Confirm", exact: true }).click();
    await expect(draft).toBeHidden();
    expect(await prisma.aiFeedbackResearchEvent.count({ where: { attemptId: attempt.id, eventType: "evaluation_flag_teacher_decision" } })).toBe(0);
    const dialog = await openReview(page);
    await expect(dialog.getByRole("button", { name: "Save decision", exact: true })).toBeDisabled();
    await dialog.getByLabel("Reason for this decision", { exact: true }).fill("Follow-up review supports the flag.");
    await page.screenshot({ path: test.info().outputPath("teacher-flag-review-desktop.png"), fullPage: true });
    await dialog.getByRole("button", { name: "Save decision", exact: true }).click();
    await expect(page.getByRole("button", { name: "Flag confirmed by teacher", exact: true })).toBeVisible();
    await page.screenshot({ path: test.info().outputPath("teacher-flag-confirmed-desktop.png"), fullPage: true });
    expect((await api.patch(path, { data: { decision: "not_flagged", reason: "Old review", expectedRevision: initial.revision } })).status()).toBe(409);
    await saveDecision(page, "not_flagged", "The student demonstrated understanding in an oral review.");
    await expect(page.getByRole("button", { name: "Not flagged — teacher reviewed", exact: true })).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("button", { name: "Not flagged — teacher reviewed", exact: true }).click();
    await expect(page.getByRole("tooltip")).toContainText("oral review");
    await page.screenshot({ path: test.info().outputPath("teacher-flag-cleared-mobile.png"), fullPage: true });
    await page.keyboard.press("Escape");
    await assessHomeworkAnswers(model.api, course, id, attempt.id);
    await page.reload(); await expect(page.getByRole("button", { name: "Not flagged — teacher reviewed", exact: true })).toBeVisible();
    expect(await prisma.grade.count({ where: { gradebookItemId: attempt.gradebookItemId } })).toBe(0);
    await saveDecision(page, "automatic", "Return to the automatic review signal.");
    await expect(page.getByRole("button", { name: "Possible unauthorized assistance", exact: true })).toBeVisible();
    const events = await prisma.aiFeedbackResearchEvent.findMany({ where: { attemptId: attempt.id, eventType: "evaluation_flag_teacher_decision" }, orderBy: { createdAt: "asc" } });
    expect(events.map(event => event.outcome)).toEqual(["confirmed", "overruled", "reset_to_automatic"]);
    expect(events.every(event => event.actorUserId === model.connection.ownerId && event.participantId === attempt.participantId && event.pluginKey === "coding-homework-grader")).toBe(true);
    expect(events[1].metadata).toMatchObject({ automaticFlagged: true, previousFlagged: true, nextFlagged: false, reason: "The student demonstrated understanding in an oral review." });
    expect(await prisma.courseAuditEvent.count({ where: { courseId: data.courseId, targetId: attempt.id, eventType: "evaluation_flag_decision_changed" } })).toBe(3);
    const research = await responseJson<{ events: Array<{ eventType: string; attemptId: string }> }>(await model.api.get(`${course}/ai-feedback/research-events`));
    expect(research.events.filter(event => event.eventType === "evaluation_flag_teacher_decision").every(event => event.attemptId.startsWith("attempt_"))).toBe(true);
    expect((await student.get(path)).status()).toBe(403);
    expect((await student.patch(path, { data: { decision: "flagged", reason: "Not staff", expectedRevision: initial.revision } })).status()).toBe(403);
  } finally { await student.dispose(); await model.close(); }
});

test("manual flags work for MCQ without an automatic detector, survive reload, remain private and reset for a new submission", async ({ bankCourse: data, teacherApi: api, teacherPage: page }) => {
  test.setTimeout(90_000);
  const student = await createAuthenticatedApi("student"), admin = await createAuthenticatedApi("admin");
  try {
    const course = `/api/courses/${data.courseId}`;
    const submit = async () => responseJson(await student.post(`${course}/groups/${data.groupId}/activities/assigned/${data.activityId}/mcq/submission`, { data: { answers: { "question-1": ["question-1-choice-1"] } } }));
    await submit();
    const attempt = await prisma.activityAttempt.findFirstOrThrow({ where: { activityId: data.activityId, assessmentMode: "summative" } });
    const grade = await prisma.grade.findFirstOrThrow({ where: { selectedAttemptId: attempt.id } });
    const path = `${course}/gradebook/attempts/${attempt.id}/evaluation-flag`;
    expect((await responseJson<{ review: EvaluationFlagReview }>(await api.get(path))).review.automaticFlagged).toBe(false);
    await page.goto(`/courses/${data.courseId}/gradebook/activities/${data.activityId}`);
    await saveDecision(page, "flagged", "Teacher observed prohibited collaboration.");
    await expect(page.getByRole("button", { name: "Flag confirmed by teacher", exact: true })).toBeVisible();
    await page.reload(); await expect(page.getByRole("button", { name: "Flag confirmed by teacher", exact: true })).toBeVisible();
    const unchanged = await prisma.grade.findUniqueOrThrow({ where: { id: grade.id } });
    expect(unchanged.normalizedScore).toBe(grade.normalizedScore); expect(unchanged.updatedAt).toEqual(grade.updatedAt);
    await responseJson(await api.patch(`${course}/gradebook/items/${attempt.gradebookItemId}/release`, { data: { released: true } }));
    const learner = JSON.stringify(await responseJson(await student.get(`${course}/groups/${data.groupId}/grades`)));
    expect(learner).not.toContain("evaluationFlag"); expect(learner).not.toContain("prohibited collaboration");
    const old = (await responseJson<{ review: EvaluationFlagReview }>(await api.get(path))).review;
    await responseJson(await admin.patch(path, { data: { decision: "not_flagged", reason: "A second reviewer cleared the concern.", expectedRevision: old.revision } }));
    expect((await api.patch(path, { data: { decision: "flagged", reason: "Stale concurrent save", expectedRevision: old.revision } })).status()).toBe(409);
    await page.reload(); await expect(page.getByRole("button", { name: "Not flagged — teacher reviewed", exact: true })).toBeVisible();
    const user = await prisma.user.findUniqueOrThrow({ where: { email: credentialsFor("student").email } });
    const { group } = await responseJson<{ group: { id: string } }>(await api.post(`${course}/groups`, { data: { title: "Other section" } }));
    await responseJson(await api.post(`${course}/groups/${group.id}/participants`, { data: { email: user.email, role: "ta" } }));
    expect((await student.get(path)).status()).toBe(403);
    expect((await student.patch(path, { data: { decision: "flagged", reason: "Outside section scope", expectedRevision: old.revision } })).status()).toBe(403);
    expect((await student.get(`${course}/ai-feedback/research-events`)).status()).toBe(403);
    await responseJson(await api.post(`${course}/gradebook/attempts/${attempt.id}/reopen`));
    expect((await api.get(path)).status()).toBe(409);
    await submit();
    const fresh = (await responseJson<{ review: EvaluationFlagReview }>(await api.get(path))).review;
    expect(fresh.decision).toBeNull(); expect(fresh.effectiveFlagged).toBe(false);
    expect(await prisma.activityEvaluationFlagDecision.count({ where: { attemptId: attempt.id } })).toBe(1);
    expect(await prisma.aiFeedbackResearchEvent.count({ where: { attemptId: attempt.id, eventType: "evaluation_flag_teacher_decision" } })).toBe(2);
  } finally { await student.dispose(); await admin.dispose(); }
});
