import { randomUUID } from "node:crypto";
import type { APIRequestContext } from "@playwright/test";
import { prisma } from "@cognelo/db";
import type { ActivityBankRights } from "@cognelo/contracts";
import { createAuthenticatedApiWithCredentials, credentialsFor } from "./fixtures/auth";
import { responseJson } from "./fixtures/activity-suite";
import { test as base, expect, ORIGINAL_SOURCE } from "./fixtures/bank-course";

type Collaborator = { id: string; email: string; api: APIRequestContext };
const test = base.extend<{ collaborator: Collaborator }>({
  collaborator: [async ({}, provide) => {
    const teacher = credentialsFor("teacher");
    const { passwordHash } = await prisma.user.findUniqueOrThrow({ where: { email: teacher.email }, select: { passwordHash: true } });
    const email = `shared-bank-${randomUUID()}@example.invalid`;
    const { id } = await prisma.user.create({ data: {
      email, passwordHash, emailVerifiedAt: new Date(), firstName: "Robin", lastName: "Designer", name: "Robin Designer",
      roles: { create: { role: { connect: { key: "course_manager" } } } }
    } });
    try {
      const api = await createAuthenticatedApiWithCredentials({ email, password: teacher.password });
      try { await provide({ id, email, api }); } finally { await api.dispose(); }
    } finally { await prisma.user.delete({ where: { id } }); }
  }, { auto: true }]
});

const read = { canEdit: false, canCreate: false, canDelete: false };
const edit = { ...read, canEdit: true };
const create = { ...edit, canCreate: true };
const remove = { ...edit, canDelete: true };

test("owner shares a private bank, changes rights and revokes access while course copies stay independent", async ({
  bankCourse: data, teacherPage: owner, teacherApi, collaborator, browser
}) => {
  const { api, id, email } = collaborator;
  const bank = `/api/activity-banks/${data.activityBankId}`;
  const access = bank + "/access";
  const editor = data.bankActivityPath;
  const course = `/api/courses/${data.courseId}`;
  const imported = { activityTypeKey: "mcq", bankActivityId: data.bankActivityId, title: "A shared activity", lifecycle: "published" };
  await prisma.courseMembership.create({ data: { courseId: data.courseId, userId: id, role: "teacher", source: "explicit" } });
  expect((await api.get(bank)).status()).toBe(403);
  expect((await api.get(editor)).status()).toBe(403);
  expect((await api.get(access)).status()).toBe(403);
  expect((await api.post(course + "/activities", { data: imported })).status()).toBe(403);
  expect(JSON.stringify(await responseJson(await api.get("/api/activity-banks")))).not.toContain(data.activityBankId);
  expect(JSON.stringify(await responseJson(await api.get(`/api/subjects/${data.subjectId}`)))).not.toContain(data.activityBankId);
  await owner.goto("/activity-banks");
  const ownerBank = owner.getByRole("link", { name: new RegExp(data.activityBankTitle) });
  await expect(ownerBank.getByRole("img", { name: "Not shared" })).toHaveText("0");
  await owner.getByRole("button", { name: `Actions for ${data.activityBankTitle}`, exact: true }).click();
  await owner.getByRole("menuitem", { name: "Manage access" }).click();
  const dialog = owner.getByRole("dialog", { name: "Manage access" });
  await dialog.getByRole("searchbox").fill(email);
  await dialog.getByRole("button", { name: /Robin Designer/ }).click();
  await expect(dialog.getByLabel("Read", { exact: true })).toBeChecked();
  await expect(dialog.getByLabel("Create", { exact: true })).toBeDisabled();
  await expect(dialog.getByLabel("Delete", { exact: true })).toBeDisabled();
  await dialog.getByRole("button", { name: "Grant access" }).click();
  const row = dialog.getByRole("button", { name: /Robin Designer/ });
  await expect(row).toContainText("Read");
  await expect(ownerBank.getByRole("img", { name: "Shared with 1 person" })).toHaveText("1");
  const context = await browser.newContext({ storageState: await api.storageState() });
  try {
    const page = await context.newPage();
    await page.goto("/activity-banks");
    const shared = page.getByRole("region", { name: "Shared with me" });
    await expect(shared.getByRole("img", { name: "Shared with 1 person" })).toHaveText("1");
    await shared.getByRole("link", { name: new RegExp(data.activityBankTitle) }).click();
    await expect(page.getByRole("button", { name: "Add activity", exact: true })).toHaveCount(0);
    await page.getByRole("link", { name: data.title, exact: true }).click();
    await expect(page.getByText("Read only", { exact: true })).toBeVisible();
    await expect(page.getByText("Four", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Save", exact: true })).toHaveCount(0);
    expect((await api.patch(editor, { data: { title: "Unauthorized change" } })).status()).toBe(403);
    expect((await api.get(access + "?history=1")).status()).toBe(403);
    const { activity } = await responseJson<{ activity: { id: string } }>(await api.post(course + "/activities", { data: imported }));
    const sync = course + "/activities/" + activity.id + "/bank-sync";
    expect((await api.post(sync, { data: { action: "publish_to_bank" } })).status()).toBe(403);
    await row.click();
    await dialog.getByLabel("Edit", { exact: true }).check();
    await dialog.getByLabel("Create", { exact: true }).check();
    await dialog.getByRole("button", { name: "Save", exact: true }).click();
    await expect(row).toContainText("Create");
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(page.getByRole("combobox", { name: "Publication status", exact: true })).toBeVisible();
    await responseJson(await api.patch(course + "/activities/" + activity.id, { data: { description: "Course update" } }));
    await responseJson(await api.post(sync, { data: { action: "publish_to_bank" } }));
    await row.click();
    await dialog.getByRole("button", { name: "Revoke access" }).click();
    await owner.getByRole("button", { name: "Confirm", exact: true }).click();
    await expect(dialog.getByRole("searchbox")).toBeEnabled();
    await expect(row).toHaveCount(0);
    await expect(ownerBank.getByRole("img", { name: "Not shared" })).toHaveText("0");
    expect((await api.get(editor)).status()).toBe(403);
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(page).toHaveURL("/activity-banks");
    expect((await api.get(sync)).status()).toBe(403);
    expect((await api.post(sync, { data: { action: "retrieve_latest" } })).status()).toBe(403);
    const copy = await responseJson<{ activity: { config: { source: string } } }>(await api.get(course + "/activities/" + activity.id));
    expect(copy.activity.config.source).toBe(ORIGINAL_SOURCE);
    expect(copy.activity).not.toHaveProperty("bankActivity");
    await dialog.getByRole("button", { name: "History" }).click();
    for (const action of ["Access granted", "Permissions changed", "Activity published", "Access revoked"]) {
      await expect(dialog.getByText(new RegExp(action))).toBeVisible();
    }
    const history = await responseJson(await teacherApi.get(access + "?history=1"));
    expect(JSON.stringify(history)).not.toContain(ORIGINAL_SOURCE);
  } finally { await context.close(); }
});

test("Create and Delete are independent, require Edit and cannot grant bank administration", async ({
  bankCourse: data, teacherApi, collaborator
}) => {
  const { api, id } = collaborator;
  const bank = `/api/activity-banks/${data.activityBankId}`;
  const access = bank + "/access";
  const activity = data.bankActivityPath;
  let revision: string | null = null;
  const grant = async (rights: ActivityBankRights) => {
    const result = await responseJson<{ grants: { revision: string }[] }>(await teacherApi.put(access, { data: { userId: id, rights, revision } }));
    revision = result.grants[0].revision;
  };
  const student = await prisma.user.findUniqueOrThrow({ where: { email: credentialsFor("student").email } });
  expect((await teacherApi.put(access, { data: { userId: student.id, revision, rights: read } })).status()).toBe(400);
  expect((await teacherApi.put(access, { data: { userId: id, revision, rights: { ...read, canDelete: true } } })).status()).toBe(400);
  await grant(edit);
  await responseJson(await api.patch(activity, { data: { title: "Edited" } }));
  expect((await api.post(activity + "/duplicate", { data: { title: "Copy" } })).status()).toBe(403);
  expect((await api.post(bank + "/folders", { data: { title: "Folder" } })).status()).toBe(403);
  expect((await api.post(activity + "/variation", { data: { title: "Variation", instructions: "Create a new version", locale: "en" } })).status()).toBe(403);
  expect((await api.delete(activity, { data: { force: true } })).status()).toBe(403);
  const previous = revision;
  await grant(create);
  expect((await teacherApi.put(access, { data: { userId: id, revision: previous, rights: null } })).status()).toBe(409);
  const { activity: copy } = await responseJson<{ activity: { id: string } }>(await api.post(activity + "/duplicate", { data: { title: "Copy" } }));
  const { folder } = await responseJson<{ folder: { id: string } }>(await api.post(bank + "/folders", { data: { title: "Folder" } }));
  const folderPath = bank + "/folders/" + folder.id;
  await responseJson(await api.patch(folderPath, { data: { title: "Updated folder" } }));
  expect((await api.delete(folderPath)).status()).toBe(403);
  const copyPath = bank + "/activities/" + copy.id;
  expect((await api.delete(copyPath, { data: {} })).status()).toBe(403);
  const move = { data: { targetActivityBankId: data.secondaryActivityBankId } };
  expect((await api.post(copyPath + "/move", move)).status()).toBe(403);
  await grant(remove);
  expect((await api.post(copyPath + "/move", move)).status()).toBe(403);
  expect((await api.patch(bank, { data: { title: "Rename bank" } })).status()).toBe(403);
  expect((await api.delete(bank, { data: { action: "delete", force: true } })).status()).toBe(403);
  expect((await api.post(copyPath + "/duplicate", { data: { title: "New copy" } })).status()).toBe(403);
  await responseJson(await api.delete(copyPath, { data: {} }));
  await responseJson(await api.delete(folderPath));
  const destination = `/api/activity-banks/${data.secondaryActivityBankId}`;
  await responseJson(await teacherApi.put(destination + "/access", { data: { userId: id, rights: create, revision: null } }));
  await responseJson(await api.post(activity + "/move", move));
  expect((await api.get(activity)).status()).toBe(404);
  expect((await api.get(destination + "/activities/" + data.bankActivityId)).status()).toBe(200);
});

test("a teacher can inspect private grading material and needs Create to publish a new course activity", async ({
  bankCourse: data, teacherApi: owner, collaborator: { api, id }, browser
}) => {
  await prisma.userRole.create({ data: { user: { connect: { id } }, role: { connect: { key: "teacher" } } } });
  await prisma.courseMembership.create({ data: { courseId: data.courseId, userId: id, role: "teacher", source: "explicit" } });
  await prisma.userRole.deleteMany({ where: { userId: id, role: { key: "course_manager" } } });
  const bank = `/api/activity-banks/${data.activityBankId}`;
  const { activity } = await responseJson<{ activity: { id: string } }>(await owner.post(bank + "/activities", { data: {
    activityTypeKey: "coding-exercise", title: "Private coding exercise", lifecycle: "draft", config: {}
  } }));
  const uid = randomUUID();
  await prisma.$executeRaw`INSERT INTO "PluginBankCodingExerciseReferenceSolution" (id,"bankActivityId","sourceCode","privateConfig","updatedAt")
    VALUES (${uid},${activity.id},'int answer = 42;', '{"aiFeedback":{"enabled":true,"instructions":"Review carefully","gradingEnabled":true,"criteria":[{"id":"a","title":"Clarity","description":"Readable code","weightPercent":100}]}}'::jsonb,NOW())`;
  await prisma.$executeRaw`INSERT INTO "PluginBankCodingExerciseHiddenTest" (id,"bankActivityId",name,"expectedOutput","updatedAt")
    VALUES (${randomUUID()},${activity.id},'Private test','Expected value',NOW())`;
  const coding = bank + "/activities/" + activity.id;
  const tests = coding + "/coding-exercises/hidden-tests";
  expect((await api.get(tests)).status()).toBe(403);
  const { grants } = await responseJson<{ grants: { revision: string }[] }>(await owner.put(bank + "/access", {
    data: { userId: id, revision: null, rights: read }
  }));
  expect((await api.get(tests)).status()).toBe(200);
  expect((await api.put(tests, { data: {} })).status()).toBe(403);
  const context = await browser.newContext({ storageState: await api.storageState() });
  try {
    const page = await context.newPage();
    await page.goto(coding.slice(4));
    await expect(page.getByText("Reference solution", { exact: true })).toBeVisible();
    await expect(page.locator("main")).toContainText("int answer = 42;");
    await page.getByText("Private test", { exact: true }).click();
    await expect(page.locator("main")).toContainText("Expected value");
    await expect(page.locator("main")).toContainText("Clarity");
    const course = `/api/courses/${data.courseId}/activities`;
    const input = { title: "New course MCQ", activityTypeKey: "mcq", config: { source: ORIGINAL_SOURCE }, lifecycle: "draft" };
    const { activity: original } = await responseJson<{ activity: { id: string } }>(await owner.post(course, { data: input }));
    const publish = course + "/" + original.id + "/publish-to-bank";
    const payload = { data: { activityBankId: data.activityBankId } };
    expect((await api.post(publish, payload)).status()).toBe(403);
    await responseJson(await owner.put(bank + "/access", { data: { userId: id, revision: grants[0].revision, rights: create } }));
    const { bankActivityId } = await responseJson<{ bankActivityId: string }>(await api.post(publish, payload));
    expect((await api.post(publish, payload)).status()).toBe(409);
    const published = await prisma.bankActivity.findUniqueOrThrow({ where: { id: bankActivityId } });
    expect(published.bankId).toBe(data.activityBankId);
    expect(published.lifecycle).toBe("published");
    expect((await prisma.activity.findUniqueOrThrow({ where: { id: original.id } })).bankActivityId).toBe(published.id);
  } finally { await context.close(); }
});
