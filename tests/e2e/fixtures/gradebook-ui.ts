import { expect, type Locator, type Page } from "@playwright/test";

export async function openGradebookActions(page: Page, title: string) {
  await page.getByRole("button", { name: `${title}: Actions`, exact: true }).click();
  return page.getByRole("menu");
}

export async function openActivityReportActions(page: Page) {
  const trigger = page.getByRole("button", { name: "Activity actions", exact: true });
  if (await trigger.getAttribute("aria-expanded") !== "true") await trigger.click();
  return page.getByRole("menu", { name: "Activity actions", exact: true });
}

export async function openAutomaticGradingOptions(page: Page) {
  await page.getByRole("menuitem", { name: "Rerun automatic grading", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Rerun automatic grading", exact: true });
  await expect(dialog).toBeVisible();
  return dialog;
}

export async function runOnlyGradingOption(dialog: Locator, label: string) {
  for (const option of await dialog.getByRole("checkbox").all()) await option.uncheck();
  await dialog.getByRole("checkbox", { name: label, exact: true }).check();
  await dialog.getByRole("button", { name: "Rerun automatic grading", exact: true }).click();
}
