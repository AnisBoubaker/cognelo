import { createServer } from "node:http";
import { prisma } from "@cognelo/db";
import { encryptCredential } from "@cognelo/core";
import { prisma as coding } from "../../packages/plugin-activities/plugin-coding-exercises/src/db-client";
import { test, expect, createAuthenticatedApi } from "./fixtures/auth";
import { provisionActivitySuite, removeActivitySuite, responseJson } from "./fixtures/activity-suite";
import { isolatedAiOwner } from "./fixtures/isolated-ai-owner";

test("automatically selects catalogue targets from saved descriptions and solutions with review and cancellation", async ({ browser }) => {
  test.setTimeout(120_000);
  const data = await provisionActivitySuite(), owner = await isolatedAiOwner(data);
  const skill = "Write a counted loop", other = "Trace a loop";
  const description = "Accumulate every value in an integer array.";
  const solution = "int sum(int *a,int n){int total=0;for(int i=0;i<n;i++)total+=a[i];return total;}";
  let conceptId = "", held = false, active = 0;
  const requests: string[] = [], waiting: Array<() => void> = [];
  const release = () => { held = false; waiting.splice(0).forEach(resolve => resolve()); };
  const server = createServer(async (request, response) => {
    active++;
    try {
      let raw = ""; for await (const chunk of request) raw += chunk;
      const body = JSON.parse(raw); requests.push(body.input);
      if (held) await new Promise<void>(resolve => waiting.push(resolve));
      if (response.destroyed) return;
      response.writeHead(200, { "Content-Type": "application/json" });
      response.end(JSON.stringify({ output_text: JSON.stringify({ selections: [
        { conceptId, skills: [skill, "Invented skill"] }, { conceptId: "foreign-concept", skills: ["Invalid target"] }
      ] }) }));
    } finally { active--; }
  });
  try {
    const { concept } = await responseJson<{ concept: { id: string } }>(await owner.api.post(`/api/subjects/${data.subjectId}/concepts`, {
      data: { title: `Loops ${data.token}`, skills: `${skill}\n${other}` }
    }));
    conceptId = concept.id;
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
    const connection = await prisma.aiAgentConnection.create({ data: { displayName: "Target fixture", provider: "openai", model: "synthetic-targets", ownerId: owner.user.id,
      baseUrl: `http://127.0.0.1:${(server.address() as { port: number }).port}/v1`, apiKey: encryptCredential("synthetic-target-key") } });
    await prisma.user.update({ where: { id: owner.user.id }, data: { metadata: { aiPreferences: { questionAuthoringAiAgentConnectionId: connection.id } } } });
    const { activity } = await responseJson<{ activity: { id: string } }>(await owner.api.post(`/api/courses/${data.courseId}/activities`, {
      data: { activityTypeKey: "coding-exercise", title: "Accumulate values", description, config: { language: "c", prompt: "Implement sum." } }
    }));
    await coding.pluginCodingExerciseReferenceSolution.create({ data: { activityId: activity.id, sourceCode: solution, privateConfig: {}, validationSummary: {} } });
    const endpoint = `/api/courses/${data.courseId}/activities/${activity.id}/knowledge-suggestions`;
    const student = await createAuthenticatedApi("student");
    try { expect((await student.post(endpoint, { data: {} })).status()).toBe(403); } finally { await student.dispose(); }
    expect((await owner.api.post(endpoint, { data: { concepts: [{ id: "forged" }] } })).status()).toBe(400);
    expect(requests).toHaveLength(0);
    const page = await owner.page(browser);
    await page.goto(`/courses/${data.courseId}/activities/${activity.id}`);
    await page.getByRole("tab", { name: /^Concepts/ }).click();
    const automatic = page.getByRole("button", { name: "Select targets automatically", exact: true });
    await automatic.click();
    await expect(page.getByRole("checkbox", { name: skill, exact: true })).toBeChecked();
    await expect(page.getByRole("checkbox", { name: other, exact: true })).not.toBeChecked();
    expect(requests[0]).toContain(description); expect(requests[0]).toContain(solution);
    expect(await prisma.activityKnowledgeConcept.count({ where: { activityId: activity.id } })).toBe(0);
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByText("Knowledge concept links saved.", { exact: true })).toBeVisible();
    const saved = await prisma.activityKnowledgeConcept.findFirstOrThrow({ where: { activityId: activity.id } });
    expect(saved.selectedSkills).toEqual([skill]);
    expect(saved.selectedSkillIds).toEqual([]);
    await automatic.click();
    await page.getByRole("dialog", { name: "Replace knowledge selections?", exact: true }).getByRole("button", { name: "Cancel", exact: true }).click();
    expect(requests).toHaveLength(1);
    await page.getByRole("checkbox", { name: other, exact: true }).check();
    held = true;
    await automatic.click();
    await page.getByRole("dialog", { name: "Replace knowledge selections?", exact: true }).getByRole("button", { name: "Replace selections", exact: true }).click();
    const progress = page.getByRole("dialog", { name: "Selecting learning targets", exact: true });
    await expect.poll(() => requests.length).toBe(2);
    await progress.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(progress).toBeHidden(); release();
    await expect.poll(() => active).toBe(0);
    await expect(page.getByRole("checkbox", { name: other, exact: true })).toBeChecked();
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(page.getByRole("checkbox", { name: other, exact: true })).not.toBeChecked();
    const stable = await prisma.subjectKnowledgeSkill.create({ data: { subjectId: data.subjectId, conceptId, title: skill, position: 0 } });
    await prisma.subjectKnowledgeSkill.create({ data: { subjectId: data.subjectId, conceptId, title: other, position: 1 } });
    const { activity: bank } = await responseJson<{ activity: { id: string } }>(await owner.api.post(`/api/activity-banks/${data.activityBankId}/activities`, {
      data: { activityTypeKey: "mcq", title: "Loop trace", description: "Trace a counted loop.", config: { source: "## Loop\nWhat does a for loop do?\n\n- [x] Repeat\n- [ ] Stop immediately" } }
    }));
    await page.goto(`/activity-banks/${data.activityBankId}/activities/${bank.id}`);
    await page.getByRole("tab", { name: /^Concepts/ }).click();
    await page.getByRole("button", { name: "Select targets automatically", exact: true }).click();
    await expect(page.getByRole("checkbox", { name: skill, exact: true })).toBeChecked();
    expect(requests.at(-1)).toContain("Trace a counted loop.");
    expect(await prisma.bankActivityKnowledgeConcept.count({ where: { bankActivityId: bank.id } })).toBe(0);
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByText("Knowledge concept links saved.", { exact: true })).toBeVisible();
    expect((await prisma.bankActivityKnowledgeConcept.findFirstOrThrow({ where: { bankActivityId: bank.id } })).selectedSkillIds).toEqual([stable.id]);
  } finally {
    release(); server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve()));
    try { await removeActivitySuite(data); } finally { await owner.close(); }
  }
});
