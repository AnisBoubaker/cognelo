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

test("review test context repairs a shared hand-in and lists cases that were not reached", async ({ bankCourse: data, teacherApi: api, teacherPage: page }) => {
  test.setTimeout(120_000);
  const runner = await prisma.executionRunner.findFirst({ where: { runnerType: "judge0", isEnabled: true }, orderBy: { position: "asc" } });
  test.skip(!runner || !["localhost", "127.0.0.1"].includes(new URL(runner.baseUrl).hostname), "Requires local Judge0");
  const student = await createAuthenticatedApi("student");
  const others: Array<{ id: string; email: string; participantId: string; client: APIRequestContext }> = [];
  try {
    const course = `/api/courses/${data.courseId}`;
    const seed = await prisma.user.findUniqueOrThrow({ where: { email: credentialsFor("student").email } });
    const own = await prisma.courseGroupParticipant.findFirstOrThrow({ where: { groupId: data.groupId, userId: seed.id } });
    for (const name of ["teammate", "individual"]) {
      const email = `test-context-${name}-${data.token}@example.test`;
      const user = await prisma.user.create({ data: { email, passwordHash: seed.passwordHash, emailVerifiedAt: new Date(),
        roles: { create: { role: { connect: { key: "student" } } } } } });
      const { participant } = await responseJson<{ participant: { id: string } }>(await api.post(`${course}/groups/${data.groupId}/participants`,
        { data: { email, role: "student" } }));
      const client = await createAuthenticatedApiWithCredentials({ email, password: credentialsFor("student").password });
      others.push({ id: user.id, email, participantId: participant.id, client });
    }
    const [teammate, individual] = others;
    const { grouping } = await responseJson<{ grouping: StudentGroupingDto }>(await api.post(`${course}/groups/${data.groupId}/groupings`, {
      data: { title: "Test context teams", teams: [{ title: "Context team", participantIds: [own.id, teammate.participantId] }] }
    }));
    const activityId = await createCourseActivity(data, { activityTypeKey: "coding-homework-grader", title: "Global test context", config: {} });
    const base = `${course}/activities/${activityId}/coding-homework-grader`;
    const reference = 'int glyph(void) { return 88; }\nint twice(int x) { return 2*x; }\n';
    const source = '#define SQUARE "X"\nint glyph(void) { return SQUARE[0]; }\nint twice(int x) { return 2*x; }\n';
    await responseJson(await api.put(base + "/teacher-solution", { data: { fileName: "solution.zip",
      base64: Buffer.from(zipSync({ "work.c": strToU8(reference) })).toString("base64") } }));
    const { assignment } = await responseJson<{ assignment: Record<string, unknown> }>(await api.get(base + "/authoring"));
    const grading = { ...defaultHomeworkGrading(false), enabled: true, testsEnabled: true, codeRubricEnabled: false, assessQuestions: false,
      testWeightPercent: 100, questionsWeightPercent: 0, codeWeightPercent: 0, functionTests: [
        { filePath: "work.c", name: "glyph", weight: 1, cases: [{ title: "Print the square", code: 'printf("%c", glyph());', expectedOutput: "X" }] },
        { filePath: "work.c", name: "twice", weight: 1, cases: [
          { title: "Double a number", code: 'printf("%d", twice(3));', expectedOutput: "6" },
          { title: "Double zero", code: 'printf("%d", twice(0));', expectedOutput: "0" }
        ] }
      ] };
    await responseJson(await api.put(base + "/authoring", { data: {
      assignment: { ...assignment, languageKey: "c", settings: { questionGenerationEnabled: false, grading } },
      requirements: { languageKey: "c", requiredFunctions: ["glyph", "twice"].map(name => ({ name, filePath: "work.c" })) }
    } }));
    await responseJson(await api.post(`${course}/groups/${data.groupId}/activities`, { data: { activityId, metadata: { assessmentMode: "summative" } } }));
    const settingsPath = `${course}/activities/${activityId}/assign-all-groups`;
    const { settings } = await responseJson<{ settings: CourseActivityAssignmentSettings }>(await api.get(settingsPath));
    await responseJson(await api.post(settingsPath, { data: { ...settings.general, assessmentMode: "summative", teamworkEnabled: true,
      groupAssignments: settings.groups.map(group => ({ ...group, teamGroupingId: grouping.id, allowIndividualSubmission: true })) } }));
    await responseJson(await api.put(base + "/workflow-settings", { data: { enabled: true } }));
    const endpoint = `${course}/groups/${data.groupId}/activities/assigned/${activityId}/coding-homework-grader`;
    for (const client of [student, individual.client]) {
      const { teamwork } = await responseJson<{ teamwork: { contextKey: string } }>(await client.get(endpoint + "/workspace"));
      await responseJson(await client.post(endpoint + "/preparation", { data: { kind: "file", path: "work.c",
        base64: Buffer.from(source).toString("base64"), contextKey: teamwork.contextKey, expectedRevision: 0 } }));
      await responseJson(await client.post(endpoint + "/hand-in", { data: { contextKey: teamwork.contextKey, expectedRevision: 1 } }));
    }
    const attempts = await prisma.activityAttempt.findMany({ where: { activityId } });
    expect(attempts).toHaveLength(3);
    const [ownAttempt, peerAttempt, soloAttempt] = [own.id, teammate.participantId, individual.participantId].map(id =>
      attempts.find(attempt => attempt.participantId === id)!);
    const review = async (id: string) => (await responseJson<{ review: {
      gradingReviews: Array<{ reasonCode: string }>;
      feedback: { testScore: number };
      submission: { testContext: { code: string; revision: string | null }; latestTestRun: { finishedAt: string; cases: Array<{ passed: boolean }> } | null;
        manualTestReview: { outcomes: Record<string, string>; version: string } | null };
    } }>(await api.get(`${course}/gradebook/attempts/${id}/ai-feedback`))).review;
    const code = 'static const char square[] = "X";\nstatic const char *square_label(void) { return square; }\n#define SQUARE square_label()';
    const input = { attemptId: ownAttempt.id, revision: null, code };
    expect((await student.put(endpoint + "/test-context", { data: input })).status()).toBe(403);
    await responseJson(await api.patch(`${course}/gradebook/items/${peerAttempt.gradebookItemId}/participants/${peerAttempt.participantId}/override`,
      { data: { score: 77, maxScore: 100, expectedGradeUpdatedAt: null } }));

    await page.setViewportSize({ width: 1280, height: 520 });
    await page.goto(`/courses/${data.courseId}/gradebook/activities/${activityId}?report=students`);
    const row = page.locator(".table-row-gradebook-detail").filter({ hasText: teammate.email });
    await row.getByRole("button", { name: /actions/i }).click();
    await page.getByRole("menuitem", { name: "Review and grade" }).click();
    const dialog = page.getByRole("dialog", { name: "Review and grade" });
    await dialog.getByRole("tab", { name: "Test results", exact: true }).click();
    await expect(page.locator("body")).toHaveCSS("overflow", "hidden");
    const reviewPane = dialog.locator(".answer-overlay");
    const pane = (await reviewPane.boundingBox())!;
    const backgroundScroll = await page.evaluate(() => window.scrollY);
    const reviewScroll = await reviewPane.evaluate(element => element.scrollTop);
    await page.mouse.move(pane.x + pane.width / 2, pane.y + pane.height / 2);
    await page.mouse.wheel(0, 260);
    await expect.poll(() => reviewPane.evaluate(element => element.scrollTop)).toBeGreaterThan(reviewScroll);
    await page.mouse.move(4, 320);
    await page.mouse.wheel(0, 260);
    await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    expect(await page.evaluate(() => window.scrollY)).toBe(backgroundScroll);
    const run = dialog.getByRole("button", { name: "Run tests", exact: true });
    const results = dialog.getByRole("region", { name: "Test results" });
    const glyph = results.getByRole("tab", { name: /glyph/ });
    const twice = results.getByRole("tab", { name: /twice/ });
    const outcomeFor = (title: string) => results.locator(".homework-test-run-case")
      .filter({ has: page.getByRole("heading", { name: title, exact: true }) }).getByRole("combobox", { name: "Override result" });
    const contextSection = dialog.locator("summary").filter({ hasText: "Global test context" });
    const editor = dialog.getByRole("textbox", { name: "Global test context" });
    await expect(editor).toBeVisible();
    await expect(editor).toHaveValue("");
    for (const fn of [glyph, twice]) {
      await expect(fn.locator(".status-pill.is-neutral")).toContainText("Not run");
      await fn.click();
      const cases = fn === glyph ? 1 : 2;
      await expect(results.locator(".homework-test-run-case .status-pill")).toHaveText(Array(cases).fill("Not run"));
      await expect(results.getByRole("combobox", { name: "Override result" }).locator("option:checked")).toHaveText(Array(cases).fill("Not run"));
    }
    expect((await review(peerAttempt.id)).submission.latestTestRun).toBeNull();
    expect(await prisma.aiGradingRun.count({ where: { activityId } })).toBe(0);
    await contextSection.click();
    await expect(editor).toBeHidden();
    const contextLabel = contextSection.locator(".help-label");
    await expect(contextLabel).toHaveCSS("display", "inline-flex");
    await expect.poll(async () => contextSection.evaluate(summary =>
      summary.getBoundingClientRect().height - summary.querySelector(".help-label")!.getBoundingClientRect().height
    )).toBeLessThan(4);
    await run.click();
    await expect(results.getByText(/loses required context \(SQUARE\)/)).toBeVisible({ timeout: 30_000 });
    expect((await review(ownAttempt.id)).gradingReviews).toEqual([expect.objectContaining({ reasonCode: "coding-homework-grader.isolation" })]);
    await expect(glyph.locator(".status-pill.is-pending")).toHaveText("Needs decision");
    await twice.click();
    await expect(twice.locator(".status-pill.is-neutral")).toHaveText("Not run · 2");
    await expect(results.getByText("Double a number")).toBeVisible();
    const originalReview = (await review(peerAttempt.id)).submission.manualTestReview!;
    const saveOutcomes = dialog.getByRole("button", { name: "Save test outcomes" });
    await outcomeFor("Double a number").selectOption("passed");
    await expect(twice.locator(".status-pill")).toHaveText(["Passed · 1", "Not run · 1"]);
    await saveOutcomes.click();
    await expect(saveOutcomes).toBeDisabled();
    expect((await review(ownAttempt.id)).submission.manualTestReview?.outcomes).toEqual({ 1: "passed" });
    expect(await prisma.grade.findFirst({ where: { participantId: own.id, gradebookItem: { activityId } } })).toBeNull();
    expect((await review(ownAttempt.id)).gradingReviews).toHaveLength(1);
    expect((await api.put(endpoint + "/test-outcomes", { data: { attemptId: peerAttempt.id, version: originalReview.version, outcomes: {} } })).status()).toBe(409);
    const interruptedAt = (await review(ownAttempt.id)).submission.latestTestRun?.finishedAt;
    await run.click();
    await expect.poll(async () => (await review(ownAttempt.id)).submission.latestTestRun?.finishedAt, { timeout: 30_000 }).not.toBe(interruptedAt);
    await expect(run).toBeEnabled();
    expect((await review(ownAttempt.id)).submission.manualTestReview?.outcomes).toEqual({ 1: "passed" });
    await twice.click();
    await outcomeFor("Double zero").selectOption("passed");
    await glyph.click();
    await outcomeFor("Print the square").selectOption("failed");
    await expect(glyph.locator(".status-pill.is-disabled")).toHaveText("Failed");
    await expect(twice.locator(".status-pill.is-enabled")).toHaveText("Passed · 2");
    await saveOutcomes.click();
    await expect(saveOutcomes).toBeDisabled();
    expect((await review(ownAttempt.id)).submission.manualTestReview?.outcomes).toEqual({ 0: "failed", 1: "passed", 2: "passed" });
    expect((await review(ownAttempt.id)).gradingReviews).toEqual([]);
    expect((await review(peerAttempt.id)).gradingReviews).toEqual([]);
    expect((await review(ownAttempt.id)).submission.latestTestRun?.cases).toHaveLength(1);
    const recordedGrade = (participantId: string) => prisma.grade.findFirst({ where: { participantId, gradebookItem: { activityId } } });
    expect((await recordedGrade(own.id))?.normalizedScore).toBe(50);
    expect(await recordedGrade(teammate.participantId)).toMatchObject({ normalizedScore: 77, source: "override" });
    await contextSection.click();
    await editor.fill(code);
    const highlightedContext = dialog.locator(".homework-test-context .code-editor-overlay");
    await expect(highlightedContext.locator("pre")).toHaveClass(/language-c\b/);
    await expect(highlightedContext.locator(".code-renderer-line-number")).toHaveText(["1", "2", "3"]);
    await expect(highlightedContext.locator(".token.keyword").first()).toHaveText("static");
    await expect(run).toBeDisabled();
    await dialog.getByRole("button", { name: "Save test context" }).click();
    await expect(run).toBeEnabled();
    await expect(editor).toHaveValue(code);
    const ownContext = (await review(ownAttempt.id)).submission.testContext;
    expect(ownContext).toMatchObject({ code, revision: expect.any(String) });
    expect((await review(peerAttempt.id)).submission.testContext).toEqual(ownContext);
    expect((await review(soloAttempt.id)).submission.testContext).toMatchObject({ code: "", revision: null });
    expect((await api.put(endpoint + "/test-context", { data: input })).status()).toBe(409);

    const { run: staged } = await responseJson<{ run: AiGradingRunSummary }>(
      await api.post(`${course}/gradebook/activities/${activityId}/ai-grading-runs`, { data: { attemptIds: [ownAttempt.id], testRun: "single" } }));
    const stagedPath = `${course}/gradebook/ai-grading-runs/${staged.id}`;
    await responseJson(await api.post(`${stagedPath}/attempts/${staged.students[0].attemptId}`));
    await responseJson(await api.put(endpoint + "/test-context", { data: {
      attemptId: peerAttempt.id, revision: ownContext.revision, code: code + "\n/* Shared context updated */"
    } }));
    expect((await api.patch(stagedPath, { data: { action: "finish" } })).status()).toBe(409);
    expect((await recordedGrade(own.id))?.normalizedScore).toBe(50);
    await responseJson(await api.patch(stagedPath, { data: { action: "discard" } }));

    await run.click();
    await expect.poll(async () => (await review(ownAttempt.id)).submission.latestTestRun?.cases.length, { timeout: 30_000 }).toBe(3);
    await expect(glyph.locator(".status-pill.is-enabled")).toHaveText("Passed");
    await expect(twice.locator(".status-pill.is-enabled")).toHaveText("Passed · 2");
    for (const id of [ownAttempt.id, peerAttempt.id]) {
      const updated = await review(id);
      expect(updated.gradingReviews).toEqual([]);
      expect(updated.submission.latestTestRun?.cases).toEqual(Array(3).fill(expect.objectContaining({ passed: true })));
    }
    const grades = await prisma.grade.findMany({ where: { gradebookItem: { activityId } } });
    expect(grades.find(grade => grade.participantId === own.id)?.normalizedScore).toBe(100);
    expect(grades.find(grade => grade.participantId === teammate.participantId)).toMatchObject({ normalizedScore: 77, source: "override" });
    expect(grades.find(grade => grade.participantId === individual.participantId)).toBeUndefined();
    const beforeOverride = await review(peerAttempt.id);
    await glyph.click();
    await outcomeFor("Print the square").selectOption("failed");
    await saveOutcomes.click();
    await expect(saveOutcomes).toBeDisabled();
    expect((await recordedGrade(own.id))?.normalizedScore).toBe(50);
    expect(await recordedGrade(teammate.participantId)).toMatchObject({ normalizedScore: 77, source: "override" });
    for (const id of [ownAttempt.id, peerAttempt.id]) {
      const updated = await review(id);
      expect(updated.feedback.testScore).toBe(50);
      expect(updated.submission.manualTestReview?.outcomes).toEqual({ 0: "failed" });
      expect(updated.submission.latestTestRun).toEqual(beforeOverride.submission.latestTestRun);
    }
    expect((await api.put(endpoint + "/test-outcomes", { data: {
      attemptId: ownAttempt.id, version: beforeOverride.submission.manualTestReview!.version, outcomes: {}
    } })).status()).toBe(409);
    await outcomeFor("Print the square").selectOption("");
    await saveOutcomes.click();
    await expect(saveOutcomes).toBeDisabled();
    expect((await recordedGrade(own.id))?.normalizedScore).toBe(100);
    expect((await review(peerAttempt.id)).feedback.testScore).toBe(100);
    expect(await recordedGrade(teammate.participantId)).toMatchObject({ normalizedScore: 77, source: "override" });
    expect((await review(soloAttempt.id)).submission.latestTestRun).toBeNull();
    await dialog.getByRole("button", { name: "Close", exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(page.locator("body")).not.toHaveCSS("overflow", "hidden");
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.mouse.move(500, 320);
    await page.mouse.wheel(0, 260);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  } finally {
    await student.dispose();
    for (const entry of others) await entry.client.dispose();
    await prisma.user.deleteMany({ where: { id: { in: others.map(entry => entry.id) } } });
  }
});
