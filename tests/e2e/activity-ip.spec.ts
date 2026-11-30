import { prisma } from "@cognelo/db";
import { test, expect, ORIGINAL_SOURCE } from "./fixtures/bank-course";
import { createAuthenticatedApi } from "./fixtures/auth";
import { assignCourseTest, responseJson } from "./fixtures/activity-suite";
import type { CourseActivityAssignmentSettings, CourseTestRuntime } from "../../apps/web/src/lib/api";
import type { EvaluationFlag } from "@cognelo/contracts";

const source = (ip: string) => ({ "x-cognelo-client-ip": ip });

test("IP settings reject disallowed Test starts, signal address changes and disable finished signals", async ({ bankCourse: data, teacherApi: teacher, teacherPage: page }) => {
  test.setTimeout(120_000);
  const student = await createAuthenticatedApi("student");
  const title = `IP controls ${data.token}`;
  try {
    const { test: parent } = await responseJson<{ test: { activity: { id: string } } }>(await teacher.post(`/api/courses/${data.courseId}/tests`, { data: {
      title, lifecycle: "published", settings: { allowResume: true }, contentPlacement: { isVisible: true }
    } }));
    const id = parent.activity.id;
    await responseJson(await teacher.post(`/api/courses/${data.courseId}/activities/${id}/test/items`, { data: {
      source: "local", activityTypeKey: "mcq", title: "Question", config: { source: ORIGINAL_SOURCE, randomizeChoices: false }
    } }));
    await assignCourseTest(data, id, title, 2);
    const policyPath = `/api/courses/${data.courseId}/activities/${id}/assign-all-groups`;
    async function settings() {
      await page.goto(`/courses/${data.courseId}?tab=content`);
      await page.getByRole("button", { name: `Actions for ${title}`, exact: true }).click();
      await page.getByRole("menuitem", { name: "Settings", exact: true }).click();
      const dialog = page.getByRole("dialog", { name: title, exact: true });
      await dialog.getByRole("tab", { name: "IP addresses", exact: true }).click();
      return dialog;
    }
    let dialog = await settings();
    await expect(dialog.getByRole("checkbox", { name: "Signal IP address changes", exact: true })).not.toBeChecked();
    await dialog.getByRole("checkbox", { name: "Signal IP address changes", exact: true }).check();
    await dialog.getByRole("checkbox", { name: "Limit access to IP address ranges", exact: true }).check();
    const ranges = dialog.getByRole("textbox", { name: "Allowed IP addresses or CIDR ranges", exact: true });
    await ranges.fill("192.0.2.0/33");
    await dialog.getByRole("button", { name: "Save settings", exact: true }).click();
    await expect(dialog.getByRole("alert")).toHaveText("Enter at least one valid IPv4 or IPv6 address or CIDR range.");
    await ranges.fill("192.0.2.0/24; 2001:db8::/32");
    await dialog.getByRole("button", { name: "Save settings", exact: true }).click();
    await expect(dialog).toBeHidden();
    const { settings: saved } = await responseJson<{ settings: CourseActivityAssignmentSettings }>(await teacher.get(policyPath));
    expect(saved.general.ipPolicy).toEqual({ signalChanges: true, restrictAccess: true, allowedRanges: ["192.0.2.0/24", "2001:db8::/32"] });
    const { ipPolicy: _policy, ...legacy } = saved.general;
    await responseJson(await teacher.post(policyPath, { data: { ...legacy,
      groupAssignments: saved.groups.map(group => ({ ...group, overrideFields: [] })) } }));
    const preserved = await responseJson<{ settings: CourseActivityAssignmentSettings }>(await teacher.get(policyPath));
    expect(preserved.settings.general.ipPolicy).toEqual(saved.general.ipPolicy);
    const assigned = `/api/courses/${data.courseId}/groups/${data.groupId}/activities/assigned/${id}`;
    const start = (ip?: string) => student.post(`${assigned}/test`, { headers: ip ? source(ip) : {}, data: { sessionId: "ip-test" } });
    const denied = await start("198.51.100.2");
    expect(denied.status()).toBe(403);
    expect((await denied.json()).error).toMatchObject({ code: "ACTIVITY_IP_RESTRICTED", message: expect.stringContaining("outside the allowed ranges") });
    expect((await (await start()).json()).error.code).toBe("ACTIVITY_IP_UNVERIFIED");
    expect(await prisma.activityAttempt.count({ where: { activityId: id } })).toBe(0);
    const { runtime } = await responseJson<{ runtime: CourseTestRuntime }>(await start("::ffff:192.0.2.5"));
    const attempt = runtime.attempt!;
    const flags = async () => {
      const body = await responseJson<{ gradebook: { rows: Array<{ evaluationFlags?: EvaluationFlag[] }> } }>(await teacher.get(`/api/courses/${data.courseId}/gradebook?activityId=${id}`));
      expect(JSON.stringify(body)).not.toContain("192.0.2.5");
      return body.gradebook.rows.flatMap(row => row.evaluationFlags ?? []);
    };
    await responseJson(await student.get(`${assigned}/test?sessionId=ip-test`, { headers: source("192.0.2.5") }));
    expect(await flags()).toEqual([]);
    await page.goto(`/courses/${data.courseId}/gradebook/activities/${id}`);
    await expect(page.getByRole("button", { name: /^Actions for / })).toBeVisible();
    const warning = page.getByRole("button", { name: "Possible unauthorized assistance", exact: true });
    await expect(warning).toHaveCount(0);
    const learner = await responseJson(await student.get(`${assigned}/test?sessionId=ip-test`, { headers: source("2001:0db8::5") }));
    expect(JSON.stringify(learner)).not.toContain("ipPolicy");
    expect(await flags()).toEqual([expect.objectContaining({ reasonCode: "multiple_ip_addresses" })]);
    await expect(warning).toBeVisible({ timeout: 20_000 });
    await warning.click();
    await expect(page.getByText("This student used 2 different IP addresses while working on this activity.", { exact: true })).toBeVisible();
    await responseJson(await student.post(`${assigned}/test/submit`, { headers: source("192.0.2.5"), data: { parentAttemptId: attempt.id, sessionId: "ip-test" } }));
    await responseJson(await student.get(`${assigned}/test?view=previous&sessionId=ip-test`, { headers: source("198.51.100.7") }));
    expect(await prisma.activityIpObservation.count({ where: { groupActivity: { activityId: id } } })).toBe(2);
    await page.getByRole("button", { name: "Activity actions", exact: true }).click();
    await page.getByRole("menuitem", { name: "Settings", exact: true }).click();
    dialog = page.getByRole("dialog", { name: title, exact: true });
    await dialog.getByRole("tab", { name: "IP addresses", exact: true }).click();
    await dialog.getByRole("checkbox", { name: "Signal IP address changes", exact: true }).uncheck();
    await dialog.getByRole("button", { name: "Save settings", exact: true }).click();
    await expect(dialog).toBeHidden();
    expect(await flags()).toEqual([]);
    await expect(page.getByRole("button", { name: "Possible unauthorized assistance", exact: true })).toHaveCount(0);
    const second = await responseJson<{ runtime: CourseTestRuntime }>(await start("2001:db8:2::123"));
    expect(second.runtime.attempt?.attemptNumber).toBe(2);
    expect(await prisma.activityIpObservation.count({ where: { groupActivity: { activityId: id } } })).toBe(2);
  } finally { await student.dispose(); }
});

test("standalone timed activities display a clear IP error and allow an authorized start", async ({ bankCourse: data, teacherApi: teacher, studentPage: page }) => {
  const student = await createAuthenticatedApi("student");
  const path = `/api/courses/${data.courseId}/activities/${data.activityId}/assign-all-groups`;
  try {
    const { settings } = await responseJson<{ settings: CourseActivityAssignmentSettings }>(await teacher.get(path));
    await responseJson(await teacher.post(path, { data: { ...settings.general, assessmentMode: "summative", timeLimitMinutes: 10,
      ipPolicy: { signalChanges: true, restrictAccess: true, allowedRanges: ["192.0.2.0/24"] },
      groupAssignments: settings.groups.map(group => ({ ...group, overrideFields: [] })) } }));
    const assigned = `/api/courses/${data.courseId}/groups/${data.groupId}/activities/assigned/${data.activityId}`;
    await page.route("**/api/**", route => route.continue({ headers: { ...route.request().headers(), ...source("198.51.100.9") } }));
    await page.goto(assigned.replace("/api", ""));
    await page.getByRole("button", { name: "Start timed attempt", exact: true }).click();
    await expect(page.getByText("Your current IP address is outside the allowed ranges for this activity.", { exact: true })).toBeVisible();
    expect(await prisma.activityAttempt.count({ where: { activityId: data.activityId } })).toBe(0);
    const started = await student.post(`${assigned}/timing`, { headers: source("192.0.2.9") });
    expect(started.status()).toBe(201);
    expect(await prisma.activityAttempt.count({ where: { activityId: data.activityId } })).toBe(1);
  } finally { await student.dispose(); }
});
