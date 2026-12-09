import { expect, test } from "./fixtures/bank-course";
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
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath("team-results-mobile.png") });
});
