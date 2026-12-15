import { prisma } from "@cognelo/db";
import { credentialsFor, expect, test } from "./fixtures/auth";

test.describe("teacher authoring and course setup", () => {
  const token = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const subjectTitle = `E2E subject ${token}`;
  const bankTitle = `E2E activity bank ${token}`;
  const courseTitle = `E2E course ${token}`;
  const groupTitle = `E2E cohort ${token}`;

  test.afterEach(async () => {
    await prisma.subject.deleteMany({ where: { title: subjectTitle } });
  });

  test("creates a subject, activity bank, course, group, and linked participant", async ({ teacherPage: page }) => {
    await page.goto("/subjects");
    await page.getByRole("button", { name: "Add", exact: true }).click();
    await page.getByLabel("Title").fill(subjectTitle);
    await page.locator("#subject-description").fill("Created by the Playwright teacher flow.");
    await page.getByRole("button", { name: "Create", exact: true }).click();
    await expect(page.getByRole("link", { name: new RegExp(subjectTitle) })).toBeVisible();

    const primary = page.getByRole("navigation", { name: "Primary" });
    await primary.getByRole("link", { name: "Activity banks", exact: true }).click();
    await page.getByRole("button", { name: "Add activity bank" }).click();
    const bankDialog = page.getByRole("dialog", { name: "Add activity bank" });
    await bankDialog.getByLabel("Subject").selectOption({ label: subjectTitle });
    await bankDialog.getByLabel("Title").fill(bankTitle);
    await bankDialog.getByLabel("Description").fill("Disposable E2E activity bank.");
    await bankDialog.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("link", { name: new RegExp(bankTitle) })).toBeVisible();

    await primary.getByRole("link", { name: "Courses", exact: true }).click();
    await page.getByRole("link", { name: "Create course", exact: true }).click();
    await page.getByLabel("Subject").selectOption({ label: subjectTitle });
    await page.getByLabel("Title").fill(courseTitle);
    await page.getByLabel("Description").fill("Disposable E2E course.");
    await page.getByLabel("Status").selectOption("published");
    await page.getByRole("button", { name: "Create course" }).click();
    await expect(page.getByRole("heading", { name: `${subjectTitle} - ${courseTitle}`, level: 1, exact: true })).toBeVisible();

    await page.getByRole("tab", { name: "Participants" }).click();
    await page.getByRole("button", { name: "Create group" }).click();
    const groupDialog = page.getByRole("dialog", { name: "Create a group" });
    await groupDialog.getByLabel("Group title").fill(groupTitle);
    await groupDialog.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("heading", { name: groupTitle })).toBeVisible();
    await expect(page.getByRole("button", { name: groupTitle, exact: true })).toHaveAttribute("aria-expanded", "true");

    await page.getByRole("button", { name: "Add participant" }).click();
    const participantDialog = page.getByRole("dialog", { name: "Add a participant" });
    const studentEmail = credentialsFor("student").email;
    await participantDialog.getByLabel("Email").fill(studentEmail);
    await participantDialog.getByLabel("Email").blur();
    await expect(participantDialog.getByLabel("First name")).toHaveValue(/.+/);
    await expect(participantDialog.getByLabel("Last name")).toHaveValue(/.+/);
    await participantDialog.getByRole("button", { name: "Add participant" }).click();
    await expect(page.getByText(studentEmail, { exact: true })).toBeVisible();
  });
});
