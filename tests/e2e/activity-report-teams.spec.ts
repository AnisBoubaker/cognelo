import { expect, test } from "./fixtures/bank-course";
import { prisma } from "@cognelo/db";
import { createCourseActivity, responseJson } from "./fixtures/activity-suite";

test("activity results group teammates and filter assigned sections from the tab bar", async ({ bankCourse: data, teacherApi: api, teacherPage: page }, testInfo) => {
  const course = `/api/courses/${data.courseId}`;
  const section = async (title: string) => (await responseJson<{ group: { id: string } }>(
    await api.post(`${course}/groups`, { data: { title, status: "published" } })
  )).group.id;
  const second = await section("Second section");
  const empty = await section("Empty assigned section");
  await section("Unassigned section");
  const addStudent = async (groupId: string, firstName: string) => (await responseJson<{ participant: { id: string } }>(
    await api.post(`${course}/groups/${groupId}/participants`, { data: {
      email: `${firstName.toLowerCase()}-${data.token}@example.test`, firstName, lastName: "Student", role: "student"
    } })
  )).participant.id;
  const one = await addStudent(data.groupId, "First");
  const two = await addStudent(data.groupId, "Second");
  const three = await addStudent(second, "Third");
  await addStudent(second, "Ungrouped");
  const grouping = async (groupId: string, title: string, teams: Array<{ title: string; participantIds: string[] }>) =>
    (await responseJson<{ grouping: { id: string } }>(
      await api.post(`${course}/groups/${groupId}/groupings`, { data: { title, teams } })
    )).grouping.id;
  const firstGrouping = await grouping(data.groupId, "Project teams", [{ title: "Blue", participantIds: [one, two] }]);
  await grouping(data.groupId, "Other grouping", [{ title: "Wrong team", participantIds: [one] }]);
  const secondGrouping = await grouping(second, "Project teams", [{ title: "Blue", participantIds: [three] }]);
  const emptyGrouping = await grouping(empty, "Project teams", []);
  const activityId = await createCourseActivity(data, { activityTypeKey: "coding-homework-grader", title: "Team results", config: {} });
  await responseJson(await api.post(`${course}/activities/${activityId}/assign-all-groups`, { data: {
    teamworkEnabled: true, assessmentMode: "summative",
    groupAssignments: [[data.groupId, firstGrouping], [second, secondGrouping], [empty, emptyGrouping]].map(([groupId, teamGroupingId]) =>
      ({ groupId, assigned: true, teamGroupingId, allowIndividualSubmission: true }))
  } }));

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`/courses/${data.courseId}/gradebook/activities/${activityId}?origin=content&report=students`);
  const toolbar = page.locator(".activity-report-toolbar");
  const filter = toolbar.getByRole("combobox", { name: "Section", exact: true });
  await expect(filter).toHaveValue("");
  await expect(filter.locator("option:checked")).toHaveText("All sections");
  await expect(filter.locator("option")).toHaveCount(4);
  await expect(filter.locator("option").filter({ hasText: "Unassigned section" })).toHaveCount(0);
  const teamGroups = page.getByRole("group", { name: "Blue", exact: true });
  await expect(teamGroups).toHaveCount(2);
  const firstTeam = teamGroups.filter({ hasText: "First Student" });
  await expect(firstTeam.getByText("Second Student", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Wrong team", exact: true })).toHaveCount(0);
  await expect(page.getByRole("group", { name: "Students without a team", exact: true }).filter({ hasText: "Ungrouped Student" })).toBeVisible();
  const menuButton = firstTeam.getByRole("button", { name: /Team actions for Blue/ });
  await expect(menuButton).toBeVisible();
  const desktopMenu = (await menuButton.boundingBox())!;
  const studentMenu = (await firstTeam.locator(".table-actions button").first().boundingBox())!;
  expect(Math.abs(desktopMenu.x + desktopMenu.width - studentMenu.x - studentMenu.width)).toBeLessThan(2);
  await expect(page.getByRole("group", { name: "Students without a team", exact: true }).getByRole("button", { name: /Team actions/ })).toHaveCount(0);
  await menuButton.click();
  await expect(page.getByRole("menuitem", { name: "Run automatic grading for team" })).toBeDisabled();
  await page.keyboard.press("Escape");
  const barBox = (await toolbar.boundingBox())!, filterBox = (await filter.boundingBox())!;
  const backBox = (await page.getByRole("link", { name: "Back to course content", exact: true }).boundingBox())!;
  expect(filterBox.y).toBeGreaterThan(backBox.y + backBox.height);
  expect(barBox.x + barBox.width - filterBox.x - filterBox.width).toBeLessThan(20);
  await page.screenshot({ path: testInfo.outputPath("team-results-desktop.png") });
  await filter.selectOption(second);
  await expect(page).toHaveURL(new RegExp(`groupId=${second}`));
  await expect(teamGroups).toHaveCount(1);
  await expect(teamGroups.getByText("Third Student", { exact: true })).toBeVisible();
  await expect(page.getByText("First Student", { exact: true })).toHaveCount(0);
  await expect(filter.locator("option")).toHaveCount(4);
  await filter.selectOption(empty);
  await expect(teamGroups).toHaveCount(0);
  await expect(filter.locator("option")).toHaveCount(4);
  await filter.selectOption("");
  await expect(teamGroups).toHaveCount(2);
  await expect(page.getByRole("tab", { name: "Student results", exact: true })).toHaveAttribute("aria-selected", "true");
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(filter).toBeVisible();
  await expect(firstTeam.getByText("First Student", { exact: true })).toBeVisible();
  const mobileHeader = (await firstTeam.locator("header").boundingBox())!;
  const mobileMenu = (await menuButton.boundingBox())!;
  const mobileTitle = (await firstTeam.getByRole("heading", { name: "Blue" }).boundingBox())!;
  expect(mobileMenu.x).toBeGreaterThan(mobileTitle.x + mobileTitle.width);
  expect(mobileHeader.x + mobileHeader.width - mobileMenu.x - mobileMenu.width).toBeLessThan(16);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath("team-results-mobile.png") });

  const teamId = (await prisma.studentTeam.findFirstOrThrow({ where: { groupingId: firstGrouping } })).id;
  const scope = { groupId: data.groupId, teamId };
  const items = await prisma.gradebookItem.findMany({ where: { courseId: data.courseId, activityId } });
  const attemptIds: string[] = [];
  try {
    for (const [groupId, participantId] of [[data.groupId, one], [data.groupId, two], [second, three]]) {
      const item = items.find(item => item.groupId === groupId)!;
      const attempt = await prisma.activityAttempt.create({ data: {
        courseId: data.courseId, groupId, participantId, activityId, gradebookItemId: item.id, groupActivityId: item.groupActivityId,
        pluginKey: "coding-homework-grader", pluginVersion: "test", attemptNumber: 1, lifecycle: "submitted", submittedAt: new Date()
      } });
      attemptIds.push(attempt.id);
    }
    await prisma.activityGradingReview.create({ data: { attemptId: attemptIds[0], targetKey: "attempt:" + attemptIds[0],
      pluginKey: "coding-homework-grader", reasonCode: "fixture.review", message: "Check the fixture submission." } });
    const report = `${course}/gradebook/activities/${activityId}`;
    const eligible = await responseJson<{ students: Array<{ participantId: string }> }>(await api.get(`${report}/answers-export?groupId=${scope.groupId}&teamId=${teamId}`));
    expect(eligible.students.map(student => student.participantId).sort()).toEqual([one, two].sort());
    expect((await api.post(`${report}/ai-grading-runs`, { data: { attemptIds, teamScope: scope } })).status()).toBe(409);
    expect((await api.post(`${report}/ai-grading-runs`, { data: { attemptIds: [attemptIds[0]], templateAttemptIds: [attemptIds[2]], teamScope: scope } })).status()).toBe(409);
    expect((await api.post(`${course}/gradebook/attempts/${attemptIds[2]}/regrade`, { data: { teamScope: scope } })).status()).toBe(409);
    expect((await api.post(`${report}/answers-export`, { data: { participantIds: [three], ...scope } })).status()).toBe(400);

    const options = [{ id: "tests", kind: "component", standaloneRegrade: true, labels: { en: "Run tests" }, attemptIds },
      { id: "code", kind: "component", batchGuidance: true, labels: { en: "Assess code" }, attemptIds }];
    let created: Record<string, unknown> | undefined;
    const testUnit = { attemptId: attemptIds[0], name: "Blue", status: "pending", error: null };
    const testRun = { id: "team-test-fixture", activityId, status: "running", testRun: "batch", stopReason: null, completed: 0, total: 1, students: [testUnit] };
    await page.route(`**${report}/ai-grading-runs*`, route => {
      if (route.request().method() === "POST") {
        created = route.request().postDataJSON();
        if (created?.testRun === "batch") return route.fulfill({ json: { run: testRun } });
        return route.fulfill({ status: 409, json: { error: { code: "FIXTURE_STOP", message: "Fixture stopped before grading." } } });
      }
      return route.fulfill({ json: { run: null, automaticGradingOptions: options } });
    });
    const regraded: string[] = [];
    await page.route("**/gradebook/ai-grading-runs/team-test-fixture/attempts/*", route => {
      regraded.push(new URL(route.request().url()).pathname.split("/").at(-1)!);
      return route.fulfill({ json: { run: { ...testRun, completed: 1, students: [{ ...testUnit, status: "completed" }] } } });
    });
    await page.route("**/gradebook/ai-grading-runs/team-test-fixture", route => route.fulfill({ json: { run: { ...testRun, status: "completed", completed: 1 } } }));
    await page.route(`**${report}/ai-grading-batch`, route => {
      expect(route.request().postDataJSON().attemptIds.sort()).toEqual(attemptIds.slice(0, 2).sort());
      return route.fulfill({ json: { available: true, instructions: "Grade these copies.", templates: [] } });
    });
    await page.reload();
    await menuButton.click();
    await expect(page.getByRole("menuitem", { name: "Review members needing teacher review (1)" })).toBeVisible();
    await page.getByRole("menuitem", { name: "Export team answers" }).click();
    const exportDialog = page.getByRole("dialog");
    await expect(exportDialog.getByText("First Student", { exact: true })).toBeVisible();
    await expect(exportDialog.getByText("Second Student", { exact: true })).toBeVisible();
    await expect(exportDialog.getByText("Third Student", { exact: true })).toHaveCount(0);
    await exportDialog.getByRole("button", { name: "Cancel", exact: true }).click();
    await menuButton.click();
    await page.getByRole("menuitem", { name: "Run automatic grading for team" }).click();
    const choice = page.getByRole("dialog", { name: "Rerun automatic grading" });
    await expect(choice.getByText(/Eligible students: 2/)).toBeVisible();
    await choice.getByLabel("Assess code").uncheck();
    await choice.getByRole("button", { name: "Rerun automatic grading" }).click();
    await expect.poll(() => regraded).toEqual([attemptIds[0]]);
    expect(created?.teamScope).toEqual(scope);
    expect((created?.attemptIds as string[]).sort()).toEqual(attemptIds.slice(0, 2).sort());
    await menuButton.click();
    await page.getByRole("menuitem", { name: "Run automatic grading for team" }).click();
    await choice.getByLabel("Run tests").uncheck();
    await choice.getByRole("button", { name: "Rerun automatic grading" }).click();
    await page.getByRole("button", { name: "Start AI grading" }).click();
    await expect.poll(() => created?.componentIds).toEqual(["code"]);
    expect(created?.teamScope).toEqual(scope);
    expect((created?.attemptIds as string[]).sort()).toEqual(attemptIds.slice(0, 2).sort());
  } finally {
    await prisma.activityAttempt.deleteMany({ where: { activityId, id: { in: attemptIds } } });
  }
});
