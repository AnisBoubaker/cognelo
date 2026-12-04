import { prisma } from "@cognelo/db";
import { parseMcqSource } from "@cognelo/plugin-mcq";
import { expect, test, ORIGINAL_SOURCE } from "./fixtures/bank-course";
import { assignCourseTest, responseJson } from "./fixtures/activity-suite";
import { createAuthenticatedApi } from "./fixtures/auth";
import { openActivityReportActions } from "./fixtures/gradebook-ui";
import type { CourseActivityAssignmentSettings, CourseTestRuntime } from "../../apps/web/src/lib/api";

test("Test runner deferral defaults on, preserves answers at hand-in and expiry, and allows later grading", async ({ bankCourse: data, teacherApi, teacherPage: page }) => {
  test.setTimeout(180_000);
  const student = await createAuthenticatedApi("student");
  try {
    const title = `Deferred runners ${data.token}`;
    const { test: created } = await responseJson<{ test: { activity: { id: string } } }>(await teacherApi.post(`/api/courses/${data.courseId}/tests`, { data: {
      title, lifecycle: "published", settings: { allowResume: true, timeLimitMinutes: 1 }, contentPlacement: { isVisible: true }
    } }));
    const activityId = created.activity.id;
    const path = `/api/courses/${data.courseId}/activities/${activityId}/test/items`;
    const create = async (value: Record<string, unknown>) => (await responseJson<{ item: { id: string; activityId: string } }>(await teacherApi.post(path, { data: { source: "local", ...value } }))).item;
    const mcq = await create({ activityTypeKey: "mcq", title: "Multiple choice", config: { source: ORIGINAL_SOURCE, randomizeChoices: false } });
    const code = await create({ activityTypeKey: "coding-exercise", title: "Programming question", config: { language: "python", prompt: "Print the number one.", starterCode: "", sampleTests: [] } });
    await responseJson(await teacherApi.put(`/api/courses/${data.courseId}/activities/${code.activityId}/coding-exercises/hidden-tests`, { data: {
      tests: [{ id: "output", name: "Output", stdin: "", expectedOutput: "1", isEnabled: true, weight: 1 }],
      referenceSolution: "print(1)", privateConfig: { templateSource: "{{ STUDENT_CODE }}" }
    } }));
    const files = [{ id: "html", path: "index.html", language: "html", starterCode: "<h1>Hello</h1>", isEditable: true, orderIndex: 0 }];
    const web = await create({ activityTypeKey: "web-design-coding-exercise", title: "Web question", config: { prompt: "Build the greeting page.", files, previewEntry: "index.html" } });
    await responseJson(await teacherApi.put(`/api/courses/${data.courseId}/activities/${web.activityId}/web-design-coding-exercises/tests`, { data: {
      referenceFiles: files, shouldCaptureExpectedResult: false, shouldCropExpectedResult: false,
      tests: [{ id: "heading", name: "Heading", kind: "hidden", testCode: 'await expect(page.locator("h1")).toHaveText("Hello");', isEnabled: true, weight: 1, metadata: {} }]
    } }));
    await assignCourseTest(data, activityId, title, 3);
    const settingsPath = `/api/courses/${data.courseId}/activities/${activityId}/assign-all-groups`;
    const getSettings = async () => (await responseJson<{ settings: CourseActivityAssignmentSettings }>(await teacherApi.get(settingsPath))).settings;
    expect((await getSettings()).general.deferTestRunnerExecutions).toBe(true);

    await page.goto(`/courses/${data.courseId}/gradebook/activities/${activityId}`);
    await openActivityReportActions(page);
    await page.getByRole("menuitem", { name: "Settings", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: title, exact: true });
    const toggle = dialog.getByRole("switch", { name: "Disable runner execution on submission" });
    await expect(toggle).toBeChecked();
    await toggle.uncheck();
    await dialog.getByRole("button", { name: "Cancel", exact: true }).last().click();
    expect((await getSettings()).general.deferTestRunnerExecutions).toBe(true);

    const assigned = `/api/courses/${data.courseId}/groups/${data.groupId}/activities/assigned/${activityId}`;
    const question = parseMcqSource(ORIGINAL_SOURCE, "none").questions[0];
    const answers = { [question.id]: [question.choices.find(choice => choice.isCorrect)!.id] };
    const start = async (sessionId: string) => (await responseJson<{ runtime: CourseTestRuntime }>(await student.post(`${assigned}/test`, { data: { sessionId } }))).runtime.attempt!.id;
    const answer = async (id: string, sessionId: string) => {
      for (const [item, state] of [[mcq, { answers }], [code, { sourceCode: "print(1)" }], [web, { files }]] as const) {
        await responseJson(await student.put(`${assigned}/test/items/${item.id}`, { data: { parentAttemptId: id, sessionId, state } }));
      }
    };
    const assertDeferred = async (id: string) => {
      const parent = await prisma.activityAttempt.findUniqueOrThrow({ where: { id }, include: { testItemAttempts: true } });
      expect(parent.lifecycle).toBe("submitted");
      expect(parent.testItemAttempts.find(item => item.testItemId === mcq.id)).toMatchObject({ lifecycle: "graded", rawScore: 1 });
      for (const child of [code, web]) expect(parent.testItemAttempts.find(item => item.testItemId === child.id)).toMatchObject({ lifecycle: "submitted", rawScore: null, pluginAttemptRef: null });
      expect(parent.testItemAttempts.find(item => item.testItemId === code.id)?.result).toMatchObject({ state: { sourceCode: "print(1)" } });
      expect(parent.testItemAttempts.find(item => item.testItemId === web.id)?.result).toMatchObject({ state: { files } });
      return parent;
    };
    const id = await start("manual");
    await answer(id, "manual");
    await responseJson(await student.post(`${assigned}/test/submit`, { data: { parentAttemptId: id, sessionId: "manual" } }));
    const before = await assertDeferred(id);
    const executions = await prisma.$queryRaw<Array<{ count: bigint }>>`SELECT count(*) FROM "PluginCodingExerciseExecution" WHERE "activityId"=${code.activityId} AND kind='submit'`;
    const webSubmissions = await prisma.$queryRaw<Array<{ count: bigint }>>`SELECT count(*) FROM "PluginWebDesignExerciseSubmission" WHERE "activityId"=${web.activityId} AND kind='submit'`;
    expect(Number(executions[0].count)).toBe(0);
    expect(Number(webSubmissions[0].count)).toBe(0);
    const graded = await responseJson<{ result: unknown; items: Array<{ status: string }> }>(await teacherApi.post(`/api/courses/${data.courseId}/gradebook/attempts/${id}/regrade`, { data: {} }));
    expect(graded.result).toBeTruthy();
    expect(graded.items.every(item => item.status === "graded")).toBe(true);
    const after = await prisma.activityAttempt.findUniqueOrThrow({ where: { id }, include: { testItemAttempts: true } });
    expect(after.lifecycle).toBe("graded");
    expect(after.submittedAt).toEqual(before.submittedAt);

    const timedId = await start("expired");
    await answer(timedId, "expired");
    await prisma.activityAttempt.update({ where: { id: timedId }, data: { startedAt: new Date(Date.now() - 120_000) } });
    await responseJson(await student.post(`${assigned}/test/submit`, { data: { parentAttemptId: timedId, sessionId: "expired", onlyIfExpired: true } }));
    await assertDeferred(timedId);
    const executionsAfterExpiry = await prisma.$queryRaw<Array<{ count: bigint }>>`SELECT count(*) FROM "PluginCodingExerciseExecution" WHERE "activityId"=${code.activityId} AND kind='submit'`;
    const webAfterExpiry = await prisma.$queryRaw<Array<{ count: bigint }>>`SELECT count(*) FROM "PluginWebDesignExerciseSubmission" WHERE "activityId"=${web.activityId} AND kind='submit'`;
    expect(Number(executionsAfterExpiry[0].count)).toBe(1);
    expect(Number(webAfterExpiry[0].count)).toBe(1);

    await openActivityReportActions(page);
    await page.getByRole("menuitem", { name: "Settings", exact: true }).click();
    await expect(toggle).toBeChecked();
    await toggle.uncheck();
    await dialog.getByRole("button", { name: "Save settings", exact: true }).click();
    await expect(dialog).toBeHidden();
    expect((await getSettings()).general.deferTestRunnerExecutions).toBe(false);
    const settings = await getSettings();
    const { deferTestRunnerExecutions: _unchanged, ...otherSettings } = settings.general;
    await responseJson(await teacherApi.post(settingsPath, { data: { ...otherSettings, groupAssignments: settings.groups } }));
    expect((await getSettings()).general.deferTestRunnerExecutions).toBe(false);
    const immediateId = await start("immediate");
    await answer(immediateId, "immediate");
    await responseJson(await student.post(`${assigned}/test/submit`, { data: { parentAttemptId: immediateId, sessionId: "immediate" } }));
    const immediate = await prisma.activityAttempt.findUniqueOrThrow({ where: { id: immediateId }, include: { testItemAttempts: true } });
    expect(immediate.lifecycle).toBe("graded");
    expect(immediate.testItemAttempts.every(item => item.lifecycle === "graded")).toBe(true);
  } finally { await student.dispose(); }
});
