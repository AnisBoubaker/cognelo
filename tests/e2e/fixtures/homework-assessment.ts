import { prisma } from "@cognelo/db";
import type { APIRequestContext } from "@playwright/test";
import { expect } from "./auth";
import { createCourseActivity, responseJson, type ActivitySuiteData } from "./activity-suite";
import { homeworkModelFixture } from "./homework-model";
import { defaultHomeworkGrading } from "../../../packages/plugin-activities/plugin-coding-homework-grader/src/rubric";

const criterion = { id: "understanding", title: "Understanding", description: "Assess demonstrated understanding.", weightPercent: 100 };
export function homeworkAssessmentPolicy(questionPoints = 30) {
  return { ...defaultHomeworkGrading(), enabled: true, codeWeightPercent: 100 - questionPoints, questionsWeightPercent: questionPoints,
    code: { criteria: [criterion], instructions: "Assess project quality." }, questions: { criteria: [criterion], instructions: "Assess this specific answer." },
    questionWarning: { enabled: true, thresholdPercent: 65, mode: "mean" as "mean" | "any" } };
}
export async function prepareHomeworkAssessment(data: ActivitySuiteData, api: APIRequestContext, model: Awaited<ReturnType<typeof homeworkModelFixture>>, student: APIRequestContext, points = 30, options?: { includeTests?: boolean }) {
  const course = `/api/courses/${data.courseId}`;
  const id = await createCourseActivity(data, { activityTypeKey: "coding-homework-grader", title: "Challenge-answer review", config: {} });
  const base = `${course}/activities/${id}/coding-homework-grader`;
  if (options?.includeTests) await responseJson(await api.put(`${base}/teacher-solution`, { data: {
    fileName: "main.c", base64: Buffer.from("int add(int a){return a+1;}").toString("base64")
  } }));
  const current = await responseJson<{ assignment: Record<string, unknown> }>(await api.get(`${base}/authoring`));
  const grading = { ...homeworkAssessmentPolicy(points), ...(options?.includeTests && { testsEnabled: true,
    functionTests: [{ filePath: "main.c", name: "add", weight: 0, cases: [{ title: "Addition", code: 'printf("%d", add(4));', expectedOutput: "5" }] }] }) };
  const requirements = options?.includeTests ? { requiredFunctions: [{ name: "add", filePath: "main.c" }] } : {};
  await responseJson(await api.put(`${base}/authoring`, { data: { assignment: { ...current.assignment, questionCount: 2, promptMarkdown: "Implement add one.", settings: { grading } }, requirements } }));
  await responseJson(await api.post(`${course}/groups/${data.groupId}/activities`, { data: { activityId: id, metadata: { assessmentMode: "summative" } } }));
  await responseJson(await model.api.put(`${base}/workflow-settings`, { data: { selected: [] } }));
  await responseJson(await model.api.post(`${base}/prepare-references`, { data: {} }));
  await responseJson(await model.api.put(`${base}/workflow-settings`, { data: { enabled: true } }));
  await prisma.course.update({ where: { id: data.courseId }, data: { metadata: { aiSettings: { automaticFeedbackEnabled: true, assessmentFeedbackAiAgentConnectionId: model.connection.id } } } });
  const endpoint = `${course}/groups/${data.groupId}/activities/assigned/${id}/coding-homework-grader`;
  await submitHomeworkAnswers(student, endpoint, points);
  const attempt = await prisma.activityAttempt.findFirstOrThrow({ where: { activityId: id, lifecycle: "submitted" } });
  return { course, id, base, attempt, endpoint };
}
export async function submitHomeworkAnswers(student: APIRequestContext, endpoint: string, points = 30) {
  await responseJson(await student.post(`${endpoint}/preparation`, { data: { kind: "file", path: "main.c", expectedRevision: 0, base64: Buffer.from("int add(int a){return a+1;}").toString("base64") } }));
  await responseJson(await student.post(`${endpoint}/hand-in`, { data: { expectedRevision: 1 } }));
  await expect.poll(async () => (await responseJson<{ submission: { status: string } }>(await student.get(`${endpoint}/workspace`))).submission.status, { timeout: 30_000 }).toBe("challenge_ready");
  const workspace = await responseJson<{ submission: { id: string } }>(await student.get(`${endpoint}/workspace`));
  const answering = await responseJson<{ questions: Array<{ id: string }> }>(await student.post(`${endpoint}/answering`, { data: { submissionId: workspace.submission.id } }));
  await responseJson(await student.post(`${endpoint}/challenge-answers`, { data: { submissionId: workspace.submission.id, answers: answering.questions.map((question, index) => ({ questionId: question.id, answer: points === 0 || index === 0 ? "weak explanation" : "It adds one to the argument." })) } }));
}
export async function assessHomeworkAnswers(api: APIRequestContext, course: string, activityId: string, attemptId: string) {
  const { run } = await responseJson<{ run: { id: string } }>(await api.post(`${course}/gradebook/activities/${activityId}/ai-grading-runs`, { data: { actionId: "challenge-answers", attemptIds: [attemptId] } }));
  const path = `${course}/gradebook/ai-grading-runs/${run.id}`;
  const result = await responseJson<{ run: { status: string } }>(await api.post(`${path}/attempts/${attemptId}`));
  expect(result.run.status).toBe("running");
  await responseJson(await api.patch(path, { data: { action: "finish" } }));
}
