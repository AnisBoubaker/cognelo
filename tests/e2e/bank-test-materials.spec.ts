import { rm } from "node:fs/promises";
import path from "node:path";
import type { Page } from "@playwright/test";
import type { TestLayoutElement } from "@cognelo/contracts";
import { expect, test, createAuthenticatedApi } from "./fixtures/auth";
import { provisionActivitySuite, removeActivitySuite, responseJson } from "./fixtures/activity-suite";

async function addMaterial(page: Page, type: string) {
  await page.getByRole("button", { name: "Add activity", exact: true }).click();
  const picker = page.getByRole("dialog", { name: "Add activity to Test" });
  await picker.getByRole("tab", { name: "Material", exact: true }).click();
  await picker.getByRole("button", { name: new RegExp("^" + type) }).click();
  return page.getByRole("form", { name: "Add material", exact: true });
}

test("publishes embedded bank materials and downloads the imported Test attachment", async ({ teacherPage: page }) => {
  test.setTimeout(120_000);
  const data = await provisionActivitySuite();
  const teacher = await createAuthenticatedApi("teacher");
  let uploadedId: string | undefined;
  try {
    const owner = `/api/activity-banks/${data.activityBankId}`;
    const { test: shell } = await responseJson<{ test: { bankActivityId: string } }>(await teacher.post(`${owner}/tests`, {
      data: { title: "Test with supporting material", lifecycle: "draft" }
    }));
    const base = `${owner}/activities/${shell.bankActivityId}/test`;
    await responseJson(await teacher.post(`${base}/items`, { data: {
      source: "local", activityTypeKey: "mcq", title: "Use the reference",
      config: { source: "## Reference\nChoose one\n\n- [x] One\n- [ ] Two" }
    } }));
    await page.goto(`/activity-banks/${data.activityBankId}/activities/${shell.bankActivityId}`);

    const fileName = `reference-${data.token}.txt`;
    const bytes = Buffer.from("Example material\n", "utf8");
    const fileForm = await addMaterial(page, "File");
    await fileForm.getByLabel("File", { exact: true }).setInputFiles({ name: fileName, mimeType: "text/plain", buffer: bytes });
    const uploadResponse = page.waitForResponse(response => response.request().method() === "POST" && new URL(response.url()).pathname === base + "/material-files");
    await fileForm.getByRole("button", { name: "Save material" }).click();
    const upload = await uploadResponse;
    expect(upload.ok()).toBe(true);
    uploadedId = (await upload.json()).metadata.fileId;
    await expect(page.getByRole("article").filter({ hasText: fileName })).toBeVisible();

    const linkForm = await addMaterial(page, "Link");
    await linkForm.getByLabel("Title", { exact: true }).fill("Reference website");
    await linkForm.getByLabel("URL", { exact: true }).fill("https://example.org/guide");
    await linkForm.getByLabel("Description (optional)", { exact: true }).fill("Quick reference");
    await linkForm.getByLabel("Open in a new tab").uncheck();
    await linkForm.getByRole("button", { name: "Save material" }).click();
    await expect(page.getByRole("article").filter({ hasText: "Reference website" })).toBeVisible();

    const repoForm = await addMaterial(page, "GitHub repo");
    await repoForm.getByLabel("Title", { exact: true }).fill("Course repository");
    await repoForm.getByLabel("URL", { exact: true }).fill("https://github.com/example/course");
    await repoForm.getByRole("button", { name: "Save material" }).click();
    await expect(page.getByRole("article").filter({ hasText: "Course repository" })).toBeVisible();
    await page.reload();
    await expect(page.getByRole("article").filter({ hasText: fileName })).toBeVisible();

    await responseJson(await teacher.patch(base, { data: { lifecycle: "published" } }));
    const course = `/api/courses/${data.courseId}`;
    const { test: imported } = await responseJson<{ test: { activityId: string; settings: { layout: TestLayoutElement[] } } }>(
      await teacher.post(`${course}/tests/from-bank`, { data: { bankActivityId: shell.bankActivityId, lifecycle: "published" } }));
    const materials = imported.settings.layout.filter(element => element.kind === "material");
    expect(materials).toMatchObject([
      { contentTypeKey: "file", title: fileName, metadata: { fileId: uploadedId, originalName: fileName, size: bytes.length } },
      { contentTypeKey: "link", title: "Reference website", metadata: { url: "https://example.org/guide", description: "Quick reference", openInNewTab: false } },
      { contentTypeKey: "github-repo", title: "Course repository", metadata: { url: "https://github.com/example/course" } }
    ]);
    await responseJson(await teacher.post(`${course}/groups/${data.groupId}/activities`, { data: {
      activityId: imported.activityId, metadata: { assessmentMode: "summative" },
      gradebookSettings: { pointsPossible: 10, gradeStrategy: "latest", attemptLimitMode: "max_attempts", maxAttempts: 1 }
    } }));
    const downloadPath = `${course}/groups/${data.groupId}/student-preview/activities/${imported.activityId}/test/material-files/${materials[0].id}`;
    const download = await teacher.get(downloadPath);
    expect(download.status()).toBe(200);
    expect(download.headers()["content-disposition"]).toContain(fileName);
    expect(await download.body()).toEqual(bytes);
  } finally {
    await teacher.dispose();
    await removeActivitySuite(data);
    if (uploadedId && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(uploadedId)) {
      await rm(path.join(process.cwd(), "storage", "test-material-files", "files", uploadedId), { recursive: true, force: true });
    }
  }
});
