import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { prisma } from "@cognelo/db";
import { buildSafeExamBrowserConfiguration } from "../../apps/api/src/lib/safe-exam-browser";
import type { CourseActivityAssignmentSettings } from "../../apps/web/src/lib/api";
import { createAuthenticatedApi, credentialsFor } from "./fixtures/auth";
import { responseJson, setSeedStudentParticipantRole } from "./fixtures/activity-suite";
import { test, expect } from "./fixtures/bank-course";
import { openActivityReportActions } from "./fixtures/gradebook-ui";

test("teachers can download pre-start SEB passwords from both menus and replace only one", async ({
  bankCourse: data, teacherApi: teacher, teacherPage: page, studentPage
}, info) => {
  test.setTimeout(120_000);
  const api = await createAuthenticatedApi("student");
  const group = `/courses/${data.courseId}/groups/${data.groupId}`;
  const report = `/courses/${data.courseId}/gradebook/activities/${data.activityId}`;
  const assigned = `/api${group}/activities/assigned/${data.activityId}`;
  const passwordPath = `${data.courseActivityPath}/seb-passwords`;
  const settingsPath = `${data.courseActivityPath}/assign-all-groups`;
  const rosterButton = page.getByRole("menuitem", { name: "Download SEB quit passwords (PDF)", exact: true });
  const download = async (fileName: string) => {
    const event = page.waitForEvent("download");
    await rosterButton.click();
    const file = await event;
    const path = info.outputPath(fileName);
    await file.saveAs(path);
    return execFileSync("pdftotext", ["-layout", path, "-"], { encoding: "utf8" });
  };

  try {
    await responseJson(await teacher.post(`/api${group}/participants`, { data: {
      email: `pending-${data.token}@example.invalid`, firstName: "Pending", lastName: "Student", role: "student"
    } }));
    await page.goto(`${report}?settings=1`);
    const dialog = page.getByRole("dialog", { name: data.title, exact: true });
    await dialog.getByLabel("Assessment mode", { exact: true }).selectOption("summative");
    await dialog.getByLabel("Require Safe Exam Browser", { exact: true }).check();
    await dialog.getByLabel("Generate a separate quit password for each student").check();
    await dialog.getByRole("spinbutton", { name: /Password length/ }).fill("14");
    await dialog.getByLabel("Include symbols").check();
    await dialog.locator('select[id$="-attempts"]').selectOption("max_attempts");
    await dialog.locator('input[id$="-max-attempts"]').fill("2");
    await dialog.getByRole("button", { name: "Save settings" }).click();
    await expect(dialog).toBeHidden();
    await openActivityReportActions(page);
    const first = await download("pre-start.pdf");
    expect(first).toContain("Pending Student");
    const { settings } = await responseJson<{ settings: CourseActivityAssignmentSettings }>(await teacher.get(settingsPath));
    expect(settings.sebQuit).toMatchObject({ individualLength: 14, includeSymbols: true });
    const students = settings.groups.find(item => item.groupId === data.groupId)!.students;
    const enrolled = students.find(item => item.email === credentialsFor("student").email)!;
    const pending = students.find(item => item.id !== enrolled.id)!;
    const load = async (id: string) => responseJson<{ password: string; revision: string }>(
      await teacher.get(`${passwordPath}?participantId=${id}`)
    );
    const original = await load(enrolled.id);
    const other = await load(pending.id);
    expect(original.password).toHaveLength(14);
    expect(original.password).toMatch(/[^A-Za-z0-9]/);
    expect(first).toContain(original.password);
    expect(first).toContain(other.password);
    expect(first).not.toContain("undefined");
    expect(JSON.stringify(settings)).not.toContain(original.password);
    expect((await api.post(passwordPath, { data: { locale: "en" } })).status()).toBe(403);
    expect((await api.get(`${passwordPath}?participantId=${enrolled.id}`)).status()).toBe(403);
    expect((await api.patch(passwordPath, { data: { participantId: enrolled.id, revision: original.revision } })).status()).toBe(403);
    expect((await teacher.post(settingsPath, { data: {
      ...settings.general, groupAssignments: settings.groups, sebQuit: { mode: "individual", revision: settings.sebQuit!.revision, length: 8, includeSymbols: false }
    } })).status()).toBe(409);
    await page.goto(`/courses/${data.courseId}?tab=content`);
    await page.getByRole("button", { name: `Actions for ${data.title}`, exact: true }).click();
    const second = await download("from-content.pdf");
    expect(second).toContain(original.password);
    expect(second).toContain(other.password);
    expect(await prisma.activityAttempt.count({ where: { activityId: data.activityId } })).toBe(0);

    await page.goto(`${report}?report=students`);
    const row = page.locator(".table-row-gradebook-detail").filter({ hasText: enrolled.email });
    await row.getByRole("button", { name: /Actions for/ }).click();
    await page.getByRole("menuitem", { name: "Manage SEB quit password" }).click();
    const passwordDialog = page.getByRole("dialog", { name: "Manage SEB quit password" });
    await expect(passwordDialog.getByText(original.password, { exact: true })).toBeVisible();
    await passwordDialog.getByLabel("New quit password").fill("TestQuit!428");
    await passwordDialog.getByRole("button", { name: "Save", exact: true }).click();
    await page.getByRole("dialog", { name: "Please confirm" }).getByRole("button", { name: "Confirm", exact: true }).click();
    await expect(passwordDialog.getByText("TestQuit!428", { exact: true })).toBeVisible();
    expect((await load(pending.id)).password).toBe(other.password);
    expect((await teacher.patch(passwordPath, { data: { participantId: enrolled.id, revision: original.revision } })).status()).toBe(409);
    const { launch } = await responseJson<{ launch: { downloadUrl: string } }>(await api.post(`${assigned}/seb`, { data: {} }));
    const token = new URL(launch.downloadUrl).searchParams.get("token")!;
    const body = await (await api.get(launch.downloadUrl)).text();
    const hash = createHash("sha256").update("TestQuit!428").digest("hex");
    const config = buildSafeExamBrowserConfiguration({ courseId: data.courseId, groupId: data.groupId, activityId: data.activityId }, token, hash);
    expect(body).toBe(config.body);
    expect(body).not.toContain("TestQuit!428");
    const proof = createHash("sha256").update(config.startUrl + config.configKey).digest("hex");
    await responseJson(await api.post(`${assigned}/seb/activate`, { data: { token, configKeyHash: proof } }));
    expect(await responseJson(await api.get(`/api${group}/seb-exit`))).toEqual({ quitUrl: null });
    await studentPage.context().addCookies((await api.storageState()).cookies);
    await studentPage.goto(assigned.replace(/^\/api/, ""));
    await studentPage.getByLabel("Four", { exact: true }).check();
    await studentPage.getByRole("button", { name: "Submit", exact: true }).click();
    await studentPage.getByRole("dialog", { name: "Submit answers?" }).getByRole("button", { name: "Submit answers" }).click();
    await expect(studentPage).toHaveURL(group);
    const exit = studentPage.getByRole("link", { name: "Quit Safe Exam Browser", exact: true });
    await expect(exit).toHaveAttribute("href", body.match(/<key>quitURL<\/key><string>([^<]+)<\/string>/)![1]!);
    expect((await load(enrolled.id)).password).toBe("TestQuit!428");
    const nextLaunch = await responseJson<{ launch: { downloadUrl: string } }>(await api.post(`${assigned}/seb`, { data: {} }));
    const nextBody = await (await api.get(nextLaunch.launch.downloadUrl)).text();
    expect(nextBody).toContain(`<key>hashedQuitPassword</key><string>${hash}</string>`);
    expect(nextBody).not.toContain(config.quitId);
    const nextToken = new URL(nextLaunch.launch.downloadUrl).searchParams.get("token")!;
    const nextConfig = buildSafeExamBrowserConfiguration({ courseId: data.courseId, groupId: data.groupId, activityId: data.activityId }, nextToken, hash);
    const nextProof = createHash("sha256").update(nextConfig.startUrl + nextConfig.configKey).digest("hex");
    await studentPage.addInitScript(value => {
      Object.assign(window, { SafeExamBrowser: { security: { configKey: value } } });
    }, nextProof);
    await studentPage.goto(nextConfig.startUrl);
    await studentPage.getByLabel("Four", { exact: true }).check();
    await expect(exit).toHaveCount(0);
    await studentPage.getByRole("button", { name: "Submit", exact: true }).click();
    await studentPage.getByRole("dialog", { name: "Submit answers?" }).getByRole("button", { name: "Submit answers" }).click();
    await expect(studentPage).toHaveURL(group);
    await expect(exit).toHaveAttribute("href", nextBody.match(/<key>quitURL<\/key><string>([^<]+)<\/string>/)![1]!);
    expect(await prisma.activityAttempt.count({ where: { activityId: data.activityId } })).toBe(2);
  } finally {
    await api.dispose();
  }
});

test("section teachers can retrieve only their assigned roster and TAs cannot retrieve credentials", async ({
  bankCourse: data, teacherApi: teacher
}) => {
  const learner = await createAuthenticatedApi("student");
  const endpoint = `${data.courseActivityPath}/seb-passwords`;
  const update = `${data.courseActivityPath}/assign-all-groups`;
  const extra = await responseJson<{ group: { id: string } }>(await teacher.post(`/api/courses/${data.courseId}/groups`, {
    data: { title: `Other section ${data.token}` }
  }));
  try {
    for (const [groupId, name] of [[data.groupId, "Same"], [extra.group.id, "Other"]] as const) {
      await responseJson(await teacher.post(`/api/courses/${data.courseId}/groups/${groupId}/participants`, {
        data: { role: "student", firstName: name, lastName: "Section", email: `${name}-${data.token}@example.invalid` }
      }));
    }
    const { settings } = await responseJson<{ settings: CourseActivityAssignmentSettings }>(await teacher.get(update));
    await responseJson(await teacher.post(update, { data: {
      ...settings.general, assessmentMode: "summative", requireSafeExamBrowser: true,
      sebQuit: { mode: "individual", revision: null, length: 10, includeSymbols: false },
      groupAssignments: settings.groups.map(group => ({ ...group, assigned: true, overrideFields: [] }))
    } }));
    await setSeedStudentParticipantRole(data, "teacher");
    const local = settings.groups.find(group => group.groupId === data.groupId)!.students.find(student => student.firstName === "Same")!;
    const other = settings.groups.find(group => group.groupId === extra.group.id)!.students[0]!;
    const scoped = await responseJson<{ password: string }>(await learner.get(`${endpoint}?participantId=${local.id}`));
    expect(scoped.password).toMatch(/^[A-Za-z0-9]{10}$/);
    expect((await learner.get(`${endpoint}?participantId=${other.id}`)).status()).toBe(403);
    expect((await learner.post(endpoint, { data: { groupId: extra.group.id, locale: "fr" } })).status()).toBe(403);
    await setSeedStudentParticipantRole(data, "ta");
    expect((await learner.get(`${endpoint}?participantId=${local.id}`)).status()).toBe(403);
    expect((await learner.post(endpoint, { data: { locale: "en" } })).status()).toBe(403);
  } finally {
    await learner.dispose();
  }
});

test("shared password is write-only and can be replaced or cleared explicitly", async ({ bankCourse: data, teacherApi }) => {
  const student = await createAuthenticatedApi("student");
  try {
    const settingsPath = `${data.courseActivityPath}/assign-all-groups`;
    const assigned = `/api/courses/${data.courseId}/groups/${data.groupId}/activities/assigned/${data.activityId}`;
    const read = async () => (await responseJson<{ settings: CourseActivityAssignmentSettings }>(await teacherApi.get(settingsPath))).settings;
    const update = async (password?: string) => {
      const settings = await read();
      await responseJson(await teacherApi.post(settingsPath, { data: {
        ...settings.general, assessmentMode: "summative", requireSafeExamBrowser: true,
        sebQuit: { mode: "shared", password, revision: settings.sebQuit?.revision ?? null },
        groupAssignments: settings.groups.map(group => ({ ...group, overrideFields: [] }))
      } }));
    };
    const configuration = async () => {
      const { launch } = await responseJson<{ launch: { downloadUrl: string } }>(await student.post(`${assigned}/seb`, { data: {} }));
      return (await student.get(launch.downloadUrl)).text();
    };
    await update("Shared!827");
    await update();
    const hash = createHash("sha256").update("Shared!827").digest("hex");
    const body = await configuration();
    expect(body).toContain(`<key>hashedQuitPassword</key><string>${hash}</string>`);
    expect(body).not.toContain("Shared!827");
    const settings = JSON.stringify(await read());
    expect(settings).not.toContain(hash);
    expect(settings).not.toContain("Shared!827");
    await update("Changed!921");
    const replacement = await configuration();
    expect(replacement).toContain(createHash("sha256").update("Changed!921").digest("hex"));
    expect(replacement).not.toContain(hash);
    expect(replacement).not.toContain("Changed!921");
    await update("");
    expect(await configuration()).not.toContain("hashedQuitPassword");
  } finally { await student.dispose(); }
});
