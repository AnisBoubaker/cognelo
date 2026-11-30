import type { Page } from "@playwright/test";
import { prisma } from "@cognelo/db";
import { test, expect, ORIGINAL_SOURCE } from "./fixtures/bank-course";
import { ensureContentTypePluginEnabled } from "./fixtures/content-plugins";
import { assignCourseTest, responseJson } from "./fixtures/activity-suite";

test("authors page breaks and text, then answers two independent MCQs on one exam page", { tag: "@regression" },
  async ({ bankCourse: data, teacherApi, teacherPage, studentPage }) => {
    test.setTimeout(150_000);
    for (const key of ["text-content", "file-content"]) await ensureContentTypePluginEnabled(key);
    const title = `Exam pages ${data.token}`;
    const { test: created } = await responseJson<{ test: { activity: { id: string } } }>(
      await teacherApi.post(`/api/courses/${data.courseId}/tests`, { data: {
        title, lifecycle: "published",
        settings: { navigationMode: "sequential", randomizeItems: false, allowResume: false, timeLimitMinutes: null },
        contentPlacement: { parentId: null, titleSnapshot: title, isVisible: true, position: 1, metadata: {} }
      } })
    );
    const activityId = created.activity.id;
    const titles = ["First calculation", "Second calculation", "Final calculation"];
    for (const question of titles) {
      await responseJson(await teacherApi.post(`/api/courses/${data.courseId}/activities/${activityId}/test/items`, { data: {
        source: "local", activityTypeKey: "mcq", title: question, lifecycle: "published",
        config: { source: ORIGINAL_SOURCE, randomizeChoices: false }, pointsPossible: 10, isRequired: true
      } }));
    }
    await assignCourseTest(data, activityId, title);
    await teacherPage.goto(`/courses/${data.courseId}/activities/${activityId}`);
    const breaks = teacherPage.getByRole("button", { name: /^Remove page break after / });
    await expect(breaks).toHaveCount(3);
    // New page is idempotent even for the editable trailing marker.
    await teacherPage.getByRole("article").filter({ hasText: titles[2] }).getByRole("button", { name: "New page" }).click();
    await expect(breaks).toHaveCount(3);

    const { asset } = await responseJson<{ asset: { url: string } }>(await teacherApi.post("/api/media-assets", { multipart: { file: {
      name: "calculation-figure.png", mimeType: "image/png",
      buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64")
    } } }));
    const heading = "Calculation notes";
    const body = "Show your intermediate work.";
    await teacherPage.getByRole("button", { name: "Add activity", exact: true }).click();
    const picker = teacherPage.getByRole("dialog");
    await picker.getByRole("tab", { name: "Material", exact: true }).click();
    await picker.getByRole("button", { name: /^Text(?:\s|$)/ }).click();
    const form = teacherPage.getByRole("form", { name: "Add material" });
    await form.getByRole("textbox", { name: "Title", exact: true }).fill(heading);
    await form.getByRole("tab", { name: "Markdown", exact: true }).click();
    await form.getByRole("textbox", { name: "Content", exact: true }).fill(`**${body}**\n\n![Illustrated reference](${asset.url}#cognelo-size=px:64)`);
    await form.getByRole("button", { name: "Save material", exact: true }).click();
    const material = teacherPage.getByRole("article").filter({ hasText: heading });
    await expect(material).toBeVisible();
    for (const before of [titles[2], titles[1]]) {
      await material.getByRole("button", { name: "Move up" }).click();
      await expect(material).toBeVisible();
      const laterQuestion = teacherPage.getByRole("article").filter({ hasText: before });
      await expect.poll(async () => {
        const [note, question] = await Promise.all([material.boundingBox(), laterQuestion.boundingBox()]);
        return Boolean(note && question && note.y < question.y);
      }).toBe(true);
    }
    await teacherPage.getByRole("button", { name: `Remove page break after ${titles[0]}`, exact: true }).click();
    await expect(breaks).toHaveCount(2);
    const firstRow = teacherPage.getByRole("article").filter({ hasText: titles[0] });
    await firstRow.getByRole("button", { name: "New page", exact: true }).click();
    await expect(breaks).toHaveCount(3);
    await teacherPage.getByRole("button", { name: `Remove page break after ${titles[0]}`, exact: true }).click();
    await expect(breaks).toHaveCount(2);
    const fileName = "exam-reference.txt";
    const contents = "Reference values for this exam.";
    await teacherPage.getByRole("button", { name: "Add activity", exact: true }).click();
    await picker.getByRole("tab", { name: "Material", exact: true }).click();
    await picker.getByRole("button", { name: /^File(?:\s|$)/ }).click();
    await form.getByLabel("File", { exact: true }).setInputFiles({ name: fileName, mimeType: "text/plain", buffer: Buffer.from(contents) });
    await form.getByRole("button", { name: "Save material", exact: true }).click();
    await expect(teacherPage.getByRole("article").filter({ hasText: fileName })).toBeVisible();
    await teacherPage.reload();
    await expect(breaks).toHaveCount(2);

    async function workThroughPages(page: Page, path: string) {
      await page.goto(path);
      await expect(page.getByRole("heading", { name: heading, exact: true })).toHaveCount(0);
      await page.getByRole("button", { name: "Start Test", exact: true }).click();
      await page.getByRole("dialog").getByRole("button", { name: "Start Test", exact: true }).click();
      await expect(page.getByText("Page 1 of 3", { exact: true })).toBeVisible();
      const pageButtons = page.locator(".test-activity-step");
      for (const [index, count] of [2, 1, 0].entries()) {
        const button = pageButtons.nth(index);
        await expect(button).toHaveAccessibleName(`Page ${index + 1}, ${count} ${count === 1 ? "question" : "questions"}`);
        await expect(button.getByText(count === 1 ? "1 Q" : `${count} Qs`, { exact: true })).toBeVisible();
      }
      await expect(pageButtons.nth(0)).toHaveAttribute("aria-current", "step");
      await expect(page.getByRole("heading", { name: heading, exact: true })).toBeVisible();
      await expect(page.locator("strong").filter({ hasText: body })).toBeVisible();
      const figure = page.getByRole("img", { name: "Illustrated reference" });
      await expect.poll(() => figure.evaluate(img => (img as HTMLImageElement).naturalWidth)).toBe(1);
      if (page === studentPage) await expect(figure).toHaveAttribute("src", /testSessionId=.+#cognelo-size=px:64$/);
      const questions = titles.slice(0, 2).map(question => page.locator("section[id^='test-element-question-']")
        .filter({ has: page.getByRole("heading", { name: question, exact: true }) }));
      await questions[0].getByRole("radio", { name: "Four", exact: true }).check();
      await questions[1].getByRole("radio", { name: "Five", exact: true }).check();
      await expect(questions[0].getByRole("radio", { name: "Four", exact: true })).toBeChecked();
      await expect(page.getByRole("heading", { name: titles[2], exact: true })).toHaveCount(0);
      await expect(page.locator(".test-activity-step").nth(1)).toBeDisabled();
      await page.getByRole("button", { name: "Next page", exact: true }).click();
      await expect(page.getByText("Page 2 of 3", { exact: true })).toBeVisible();
      await expect(page.getByRole("heading", { name: titles[2], exact: true })).toBeVisible();
      await expect(page.getByText(body, { exact: true })).toHaveCount(0);
      await page.getByRole("button", { name: "Next page", exact: true }).click();
      await expect(page.getByText("Page 3 of 3", { exact: true })).toBeVisible();
      await expect(pageButtons.nth(2)).toHaveAttribute("aria-current", "step");
      await expect(page.getByRole("radio")).toHaveCount(0);
      const download = page.getByRole("link", { name: `Download ${fileName}`, exact: true });
      await expect(download).toBeVisible();
      const href = await download.getAttribute("href");
      expect(href).toBeTruthy();
      const response = await page.request.get(href!);
      expect(response.ok()).toBe(true);
      expect(await response.text()).toBe(contents);
      await page.getByRole("button", { name: "Submit the test", exact: true }).click();
      const review = page.getByRole("region", { name: "Review your answers" });
      await expect(review.getByText("2 of 3 exercises answered", { exact: true })).toBeVisible();
      await expect(review.getByRole("listitem")).toHaveCount(3);
      await review.getByRole("button", { name: `Review ${titles[1]}`, exact: true }).click();
      await expect(questions[1]).toBeFocused();
      await expect(questions[1].getByRole("radio", { name: "Five", exact: true })).toBeChecked();
      await expect(questions[0].getByRole("radio", { name: "Four", exact: true })).toBeChecked();
    }

    const section = `/courses/${data.courseId}/groups/${data.groupId}`;
    await workThroughPages(teacherPage, `${section}/student-view/activities/${activityId}`);
    expect(await prisma.activityAttempt.count({ where: { activityId } })).toBe(0);
    await workThroughPages(studentPage, `${section}/activities/assigned/${activityId}`);
    await studentPage.getByRole("button", { name: "Next page", exact: true }).click();
    await expect(studentPage.getByText("Page 2 of 3", { exact: true })).toBeVisible();
    await studentPage.getByRole("button", { name: "Next page", exact: true }).click();
    await expect(studentPage.getByText("Page 3 of 3", { exact: true })).toBeVisible();
    await studentPage.getByRole("button", { name: "Submit the test", exact: true }).click();
    await studentPage.getByRole("region", { name: "Review your answers" }).getByRole("button", { name: "Submit for grading" }).click();
    await studentPage.getByRole("dialog", { name: "Submit the entire Test?" }).getByRole("button", { name: "Submit for grading" }).click();
    await expect(studentPage).toHaveURL(new RegExp(`${section}$`));
    const attempt = await prisma.activityAttempt.findFirstOrThrow({ where: { activityId }, include: { testItemAttempts: true } });
    expect(attempt.lifecycle).toBe("graded");
    expect(attempt.testItemAttempts).toHaveLength(3);
  });
