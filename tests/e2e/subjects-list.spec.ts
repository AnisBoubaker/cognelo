import { randomUUID } from "node:crypto";
import { prisma } from "@cognelo/db";
import { createAuthenticatedApi, createAuthenticatedApiWithCredentials, expect, test, WEB_BASE_URL } from "./fixtures/auth";
import { responseJson } from "./fixtures/activity-suite";

test("designers browse an alphabetical list and can delete only subjects without banks or courses", async ({ teacherPage: page }) => {
  const api = await createAuthenticatedApi("teacher");
  const token = randomUUID();
  const ids: string[] = [];
  const titles = [`Écologie 2 ${token}`, `Écologie 10 ${token}`, `Zoologie ${token}`];
  let bankId: string | undefined;
  let courseId: string | undefined;
  try {
    for (const title of titles) {
      const { subject } = await responseJson<{ subject: { id: string } }>(await api.post("/api/subjects", { data: { title } }));
      ids.push(subject.id);
    }
    const { course } = await responseJson<{ course: { id: string } }>(await api.post("/api/courses", {
      data: { subjectId: ids[1], title: `Cours ${token}`, status: "archived" }
    }));
    courseId = course.id;

    await page.addInitScript(() => localStorage.setItem("cognelo-locale", "fr"));
    await page.goto("/subjects");
    const rows = page.locator(".table-row-subject").filter({ hasText: token });
    await expect(rows.locator("strong")).toHaveText(titles);
    const search = page.getByRole("searchbox", { name: "Rechercher…" });
    await search.fill("ECOLOGIE");
    await expect(rows.locator("strong")).toHaveText(titles.slice(0, 2));
    await page.getByRole("button", { name: "Effacer la recherche" }).click();
    await expect(search).toBeFocused();
    await expect(rows.locator("strong")).toHaveText(titles);
    const menu = (index: number) => page.getByRole("button", { name: `Actions pour ${titles[index]}`, exact: true });
    const item = (name: string) => page.getByRole("menuitem", { name, exact: true });

    await menu(1).click();
    await expect(item("Supprimer")).toHaveCount(0);
    expect((await api.delete(`/api/subjects/${ids[1]}`)).status()).toBe(409);
    await item("Voir").click();
    await expect(page).toHaveURL(`/subjects/${ids[1]}`);
    const courses = page.getByRole("region", { name: "Ressources associées" }).locator("summary").filter({ hasText: "Cours" });
    await expect(page.getByRole("link", { name: new RegExp(`Cours ${token}`) })).toHaveCount(0);
    await courses.click();
    await expect(page.getByRole("link", { name: new RegExp(`Cours ${token}`) })).toHaveAttribute("href", `/courses/${courseId}`);
    await page.goto("/subjects");
    await menu(0).click();
    await item("Modifier").click();
    await expect(page.getByLabel("Titre", { exact: true })).toHaveValue(titles[0]!);
    await page.goto("/subjects");

    await page.setViewportSize({ width: 375, height: 760 });
    await menu(2).click();
    await item("Supprimer").click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: "Annuler" }).click();
    await expect(menu(2)).toBeVisible();
    await menu(2).click();
    await item("Supprimer").click();
    const { activityBank } = await responseJson<{ activityBank: { id: string } }>(await api.post("/api/activity-banks", {
      data: { subjectId: ids[2], title: `Banque ${token}` }
    }));
    bankId = activityBank.id;
    await dialog.getByRole("button", { name: "Supprimer" }).click();
    await expect(page.getByRole("main").getByRole("alert")).toContainText("Cette matière est liée");
    await expect(rows.last()).toContainText(/1 banque/);
    await menu(2).click();
    await expect(item("Supprimer")).toHaveCount(0);
    await page.keyboard.press("Escape");

    await menu(0).focus();
    await page.keyboard.press("ArrowDown");
    await expect(item("Voir")).toBeFocused();
    await page.keyboard.press("End");
    await expect(item("Supprimer")).toBeFocused();
    await page.keyboard.press("Enter");
    await dialog.getByRole("button", { name: "Supprimer" }).click();
    await expect(menu(0)).toHaveCount(0);
    expect((await api.get(`/api/subjects/${ids[0]}`)).status()).toBe(404);
    await page.reload();
    await expect(rows.locator("strong")).toHaveText(titles.slice(1));
  } finally {
    try {
      if (bankId) await responseJson(await api.delete(`/api/activity-banks/${bankId}`, { data: { action: "delete" } }));
      if (courseId) await prisma.course.deleteMany({ where: { id: courseId } });
      for (const id of ids) {
        const response = await api.delete(`/api/subjects/${id}`);
        if (response.status() !== 404) await responseJson(response);
      }
    } finally {
      await api.dispose();
    }
  }
});

test("a teacher without the designer role can pick a subject but cannot access its workspace", async ({ browser }) => {
  const admin = await createAuthenticatedApi("admin");
  const token = randomUUID();
  const credentials = { email: `subjects-${token}@cognelo.local`, password: "LocalSubjects123!" };
  let userId: string | undefined;
  let subjectId: string | undefined;
  try {
    const { user } = await responseJson<{ user: { id: string } }>(await admin.post("/api/users", {
      data: { ...credentials, firstName: "Subject", lastName: "Teacher", roles: ["teacher"] }
    }));
    userId = user.id;
    await responseJson(await admin.put(`/api/users/${userId}/email-verification`));
    const title = `Picker ${token}`;
    const { subject } = await responseJson<{ subject: { id: string } }>(await admin.post("/api/subjects", { data: { title } }));
    subjectId = subject.id;
    const teacher = await createAuthenticatedApiWithCredentials(credentials);
    try {
      const options = await responseJson<{ subjects: { id: string; title: string }[] }>(await teacher.get("/api/subjects?view=options"));
      expect(options.subjects.find(option => option.id === subjectId)).toEqual({ id: subjectId, title });
      expect((await teacher.get("/api/subjects")).status()).toBe(403);
      expect((await teacher.get(`/api/subjects/${subjectId}`)).status()).toBe(403);
      expect((await teacher.patch(`/api/subjects/${subjectId}`, { data: { title: "Renamed" } })).status()).toBe(403);
      expect((await teacher.delete(`/api/subjects/${subjectId}`)).status()).toBe(403);
      const context = await browser.newContext({ baseURL: WEB_BASE_URL, storageState: await teacher.storageState() });
      try {
        const page = await context.newPage();
        for (const path of ["/subjects", `/subjects/${subjectId}`, `/subjects/${subjectId}/edit`]) {
          await page.goto(path);
          await expect(page.getByRole("main")).toHaveText("Only course designers and administrators can access Subjects.");
          await expect(page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Subjects" })).toHaveCount(0);
        }
        await page.goto("/activity-banks");
        await page.getByRole("button", { name: "Add activity bank" }).click();
        await expect(page.getByLabel("Subject", { exact: true }).getByRole("option", { name: title })).toHaveCount(1);
      } finally {
        await context.close();
      }
    } finally {
      await teacher.dispose();
    }
  } finally {
    try {
      if (subjectId) await responseJson(await admin.delete(`/api/subjects/${subjectId}`));
      if (userId) await prisma.user.deleteMany({ where: { id: userId } });
    } finally {
      await admin.dispose();
    }
  }
});
