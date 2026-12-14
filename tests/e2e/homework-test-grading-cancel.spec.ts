import type { APIRequestContext } from "@playwright/test";
import { strToU8, zipSync } from "fflate";
import { prisma } from "@cognelo/db";
import type { AiGradingRunSummary, StudentGroupingDto } from "@cognelo/contracts";
import { defaultHomeworkGrading } from "../../packages/plugin-activities/plugin-coding-homework-grader/src/rubric";
import type { CourseActivityAssignmentSettings } from "../../apps/web/src/lib/api";
import { createCourseActivity, responseJson } from "./fixtures/activity-suite";
import { createAuthenticatedApi, createAuthenticatedApiWithCredentials, credentialsFor } from "./fixtures/auth";
import { expect, test } from "./fixtures/bank-course";
import { homeworkModelFixture } from "./fixtures/homework-model";

test("homework test cancellation keeps complete hand-ins, runs team code once, and discards a single rerun", async ({ bankCourse: data, teacherApi: api, teacherPage: page }) => {
  test.setTimeout(150_000);
  const runner = await prisma.executionRunner.findFirst({ where: { runnerType: "judge0", isEnabled: true }, orderBy: [{ position: "asc" }, { id: "asc" }] });
  test.skip(!runner || !["localhost","127.0.0.1"].includes(new URL(runner.baseUrl).hostname), "Requires local Judge0");
  const userIds: string[] = [], clients: APIRequestContext[] = [];
  const course = `/api/courses/${data.courseId}`;
  try {
    clients.push(await createAuthenticatedApi("student"));
    const seed = await prisma.user.findUniqueOrThrow({ where: { email: credentialsFor("student").email } });
    const teammates: string[] = [];
    for (const firstName of ["Alpha","Beta"]) {
      const email = `${firstName.toLowerCase()}-${data.token}@example.test`;
      const user = await prisma.user.create({ data: { email, firstName, lastName: "Member", passwordHash: seed.passwordHash, emailVerifiedAt: new Date(),
        roles: { create: { role: { connect: { key: "student" } } } } } });
      userIds.push(user.id);
      const { participant } = await responseJson<{ participant: { id: string } }>(await api.post(`${course}/groups/${data.groupId}/participants`, { data: { email, firstName, lastName: "Member", role: "student" } }));
      teammates.push(participant.id);
      clients.push(await createAuthenticatedApiWithCredentials({ email, password: credentialsFor("student").password }));
    }
    const { grouping } = await responseJson<{ grouping: StudentGroupingDto }>(await api.post(`${course}/groups/${data.groupId}/groupings`, { data: {
      title: "Test teams", teams: [{ title: "Team Blue", participantIds: teammates }]
    } }));
    const activityId = await createCourseActivity(data, { activityTypeKey: "coding-homework-grader", title: "Test cancellation", config: {} });
    const base = `${course}/activities/${activityId}/coding-homework-grader`;
    const source = "#include <unistd.h>\nint twice(int x) { return 2*x; }\n";
    await responseJson(await api.put(base+"/teacher-solution", { data: { fileName: "solution.zip", base64: Buffer.from(zipSync({ "work.c": strToU8(source) })).toString("base64") } }));
    const { assignment } = await responseJson<{ assignment: Record<string, unknown> }>(await api.get(base+"/authoring"));
    const grading = { ...defaultHomeworkGrading(false), enabled: true, testsEnabled: true, codeRubricEnabled: false, assessQuestions: false,
      testWeightPercent: 100, questionsWeightPercent: 0, codeWeightPercent: 0, functionTests: [{ filePath: "work.c", name: "twice", weight: 1,
        cases: [1,2,3].map(i => ({ title: "Double " + i, code: `usleep(300000); printf("%d", twice(${i}));`, stdin: "", expectedOutput: String(2*i) })) }] };
    await responseJson(await api.put(base+"/authoring", { data: { assignment: { ...assignment, languageKey: "c", settings: { questionGenerationEnabled: false, grading } },
      requirements: { languageKey: "c", requiredFunctions: [{ name: "twice", filePath: "work.c" }] } } }));
    await responseJson(await api.post(`${course}/groups/${data.groupId}/activities`, { data: { activityId, metadata: { assessmentMode: "summative" } } }));
    const settingsPath = `${course}/activities/${activityId}/assign-all-groups`;
    const { settings } = await responseJson<{ settings: CourseActivityAssignmentSettings }>(await api.get(settingsPath));
    await responseJson(await api.post(settingsPath, { data: { ...settings.general, assessmentMode: "summative", teamworkEnabled: true,
      groupAssignments: settings.groups.map(group => ({ ...group, teamGroupingId: grouping.id, allowIndividualSubmission: true })) } }));
    await responseJson(await api.put(base+"/workflow-settings", { data: { enabled: true } }));
    const endpoint = `${course}/groups/${data.groupId}/activities/assigned/${activityId}/coding-homework-grader`;
    for (const client of clients.slice(0,2)) {
      const { teamwork } = await responseJson<{ teamwork: { contextKey: string } }>(await client.get(endpoint+"/workspace"));
      await responseJson(await client.post(endpoint+"/preparation", { data: { kind: "file", path: "work.c", base64: Buffer.from(source).toString("base64"), contextKey: teamwork.contextKey, expectedRevision: 0 } }));
      await responseJson(await client.post(endpoint+"/hand-in", { data: { contextKey: teamwork.contextKey, expectedRevision: 1 } }));
    }
    const attempts = await prisma.activityAttempt.findMany({ where: { activityId }, select: { id: true, participantId: true } });
    expect(attempts).toHaveLength(3);
    const solo = attempts.find(a => !teammates.includes(a.participantId))!;
    const team = attempts.filter(a => teammates.includes(a.participantId));
    const runPath = `${course}/gradebook/ai-grading-runs`;
    const newRun = async () => (await responseJson<{ run: AiGradingRunSummary }>(await api.post(`${course}/gradebook/activities/${activityId}/ai-grading-runs`,
      { data: { attemptIds: attempts.map(a => a.id), testRun: "batch" } }))).run;
    const read = async (id: string) => (await responseJson<{ run: AiGradingRunSummary }>(await api.get(`${runPath}/${id}`))).run;
    const gradeIds = () => prisma.grade.findMany({ where: { gradebookItem: { activityId } }, select: { participantId: true, normalizedScore: true, updatedAt: true }, orderBy: { participantId: "asc" } });
    const reports = () => prisma.$queryRaw<Array<{ id: string; report: unknown }>>`SELECT id,metadata->'privateLatestTestRun' AS report FROM "PluginCodingHomeworkSubmission" WHERE "activityId"=${activityId} AND kind='final' ORDER BY id`;
    const original = await reports();
    for (const decision of ["Discard this run", "Keep completed grading"]) {
      const run = await newRun();
      expect(run.total).toBe(2);
      const shared = run.students.find(s => s.name.includes("Team Blue"))!;
      const first = decision.startsWith("Discard") ? run.students.find(s => s.attemptId === solo.id)! : shared;
      const next = first === shared ? solo.id : shared.attemptId;
      await responseJson(await api.post(`${runPath}/${run.id}/attempts/${first.attemptId}`));
      const completed = await read(run.id);
      expect(completed.testProgress?.filter(p => p.stage === "starting")).toHaveLength(3);
      expect(await gradeIds()).toEqual([]);
      expect(await reports()).toEqual(original);
      await page.goto(`/courses/${data.courseId}/gradebook/activities/${activityId}?report=students`);
      const dialog = page.getByRole("dialog", { name: "Running homework tests" });
      await dialog.getByRole("button", { name: "Show details" }).click();
      await expect(dialog.getByRole("log")).toContainText("Double 3");
      const processing = api.post(`${runPath}/${run.id}/attempts/${next}`);
      await expect.poll(async () => (await read(run.id)).testProgress?.some(line => line.unit !== first.name && line.stage === "passed")).toBe(true);
      await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
      const stopped = page.getByRole("dialog", { name: "Test grading stopped" });
      await expect(stopped.getByText(first.name, { exact: true })).toBeVisible();
      await processing;
      if (decision.startsWith("Keep")) { await page.reload(); await expect(stopped).toBeVisible(); }
      await stopped.getByRole("button", { name: decision, exact: true }).click();
      await expect(stopped).toHaveCount(0);
      expect(await prisma.stagedTestResult.count({ where: { runId: run.id } })).toBe(0);
      if (decision.startsWith("Discard")) { expect(await reports()).toEqual(original); expect(await gradeIds()).toEqual([]); }
    }
    expect((await gradeIds()).map(g => g.participantId).sort()).toEqual(team.map(t => t.participantId).sort());
    const teamReports = (await reports()).filter(r => r.report !== null);
    expect(teamReports).toHaveLength(2);
    expect(teamReports[0].report).toEqual(teamReports[1].report);
    // Keep an individual while this already-graded team is interrupted mid-suite.
    const nextRun = await newRun(), shared = nextRun.students.find(s => s.name.includes("Team Blue"))!;
    await responseJson(await api.post(`${runPath}/${nextRun.id}/attempts/${solo.id}`));
    const partialTeam = api.post(`${runPath}/${nextRun.id}/attempts/${shared.attemptId}`);
    await expect.poll(async () => (await read(nextRun.id)).testProgress?.some(line => line.unit === shared.name && line.stage === "passed")).toBe(true);
    await responseJson(await api.patch(`${runPath}/${nextRun.id}`, { data: { action: "cancel" } }));
    await partialTeam;
    await responseJson(await api.patch(`${runPath}/${nextRun.id}`, { data: { action: "keep" } }));
    const before = await gradeIds(), kept = await reports();
    expect(before).toHaveLength(3);
    expect(before.every(g => g.normalizedScore === 100)).toBe(true);
    expect(kept.filter(r => teamReports.some(t => t.id === r.id))).toEqual(teamReports);
    const ownRow = page.locator(".table-row-gradebook-detail").filter({ hasText: credentialsFor("student").email });
    await ownRow.getByRole("button", { name: /^Actions for/ }).click();
    await page.getByRole("menuitem", { name: "Review and grade" }).click();
    const review = page.getByRole("dialog", { name: "Review and grade", exact: true });
    await review.getByRole("tab", { name: "Test results" }).click();
    await review.getByRole("button", { name: "Run tests", exact: true }).click();
    const single = page.getByRole("dialog", { name: "Run tests", exact: true });
    await single.getByRole("button", { name: "Show details" }).click();
    await expect(single.getByRole("log")).toContainText("Double");
    await single.screenshot({ path: test.info().outputPath("single-test-progress.png") });
    await single.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(single).toHaveCount(0);
    await expect.poll(async () => (await prisma.aiGradingRun.findFirstOrThrow({ where: { activityId }, orderBy: { createdAt: "desc" } })).status).toBe("discarded");
    expect(await gradeIds()).toEqual(before);
    expect(await reports()).toEqual(kept);

    // A batch selecting every teammate executes one suite and assesses the code once.
    const model = await homeworkModelFixture(data);
    try {
      const current = await responseJson<{ assignment: Record<string, unknown>; requirements: { requirements: Record<string, unknown> } }>(await api.get(base+"/authoring"));
      await responseJson(await api.put(base+"/authoring", { data: { assignment: { ...current.assignment, settings: { questionGenerationEnabled: false,
        grading: { ...grading, codeRubricEnabled: true, codeWeightPercent: 20, testWeightPercent: 80,
          code: { instructions: "Assess the submitted function.", criteria: [{ id: "quality", title: "Quality", description: "Correct result", weightPercent: 100 }] } } } },
        requirements: current.requirements.requirements } }));
      await prisma.course.update({ where: { id: data.courseId }, data: { metadata: { aiSettings: { automaticFeedbackEnabled: true, assessmentFeedbackAiAgentConnectionId: model.connection.id } } } });
      const { run } = await responseJson<{ run: AiGradingRunSummary }>(await model.api.post(`${course}/gradebook/activities/${activityId}/ai-grading-runs`, {
        data: { testRun: "batch", attemptIds: team.map(member => member.id), componentIds: ["function-tests","code-rubric"] }
      }));
      expect(run.total).toBe(1);
      expect(run.students[0].name).toContain("Team Blue");
      const result = await responseJson<{ run: AiGradingRunSummary }>(await model.api.post(`${runPath}/${run.id}/attempts/${run.students[0].attemptId}`));
      expect(result.run.students[0].error).toBeNull();
      expect(result.run.testProgress?.filter(line => line.stage === "passed")).toHaveLength(3);
      expect(model.requests.filter(request => request.systemPrompt?.includes("Apply this general rubric to the student-authored project"))).toHaveLength(1);
      expect(await reports()).toEqual(kept);
      await responseJson(await model.api.patch(`${runPath}/${run.id}`, { data: { action: "finish" } }));
      const changed = (await reports()).filter(r => teamReports.some(t => t.id === r.id));
      expect(changed[0].report).toEqual(changed[1].report);
      expect(changed).not.toEqual(teamReports);
      expect((await gradeIds()).filter(g => team.some(t => t.participantId === g.participantId)).map(g => g.normalizedScore)).toEqual([96,96]);
    } finally { await model.close(); }
  } finally {
    for (const client of clients) await client.dispose();
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  }
});
