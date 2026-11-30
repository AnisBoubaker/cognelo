import { createServer } from "node:http";
import { prisma } from "@cognelo/db";
import { encryptCredential } from "@cognelo/core";
import { prisma as coding } from "../../packages/plugin-activities/plugin-coding-exercises/src/db-client";
import { test, expect } from "./fixtures/auth";
import { provisionActivitySuite, removeActivitySuite, responseJson } from "./fixtures/activity-suite";
import { isolatedAiOwner } from "./fixtures/isolated-ai-owner";
import { ensureContentTypePluginEnabled } from "./fixtures/content-plugins";

test("activity AI receives the core Test prefix, private function implementations and page grouping", async () => {
  test.setTimeout(120_000);
  const data = await provisionActivitySuite();
  const owner = await isolatedAiOwner(data);
  const requests: Array<{ system: string; user: string }> = [];
  const add = "int add(int a, int b) { return a + b; }";
  const twice = "int twice(int a, int b) { return add(a, b) * 2; }";
  const reference = '#include <stdio.h>\n' + add + "\n" + twice + '\nint main(void) { printf("%d\\n", twice(2, 3)); return 0; }';
  const server = createServer(async (request, response) => {
    let body = "";
    for await (const chunk of request) body += chunk;
    const input = JSON.parse(body);
    requests.push({ system: input.instructions, user: input.input });
    response.writeHead(200, { "Content-Type": "application/json" });
    response.end(JSON.stringify({ output_text: JSON.stringify({ referenceSolution: reference,
      templateSource: "{{ STUDENT_CODE }}", templateVisibleLineNumbers: [] }) }));
  });
  try {
    await ensureContentTypePluginEnabled("text-content");
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
    const connection = await prisma.aiAgentConnection.create({ data: { provider: "openai", model: "context-fixture", displayName: "Test context fixture",
      ownerId: owner.user.id, baseUrl: `http://127.0.0.1:${(server.address() as { port: number }).port}/v1`, apiKey: encryptCredential("synthetic-context-key") } });
    await prisma.user.update({ where: { id: owner.user.id }, data: { metadata: { aiPreferences: { questionAuthoringAiAgentConnectionId: connection.id } } } });
    const base = `/api/courses/${data.courseId}`;
    const { test: parent } = await responseJson<{ test: { activity: { id: string } } }>(await owner.api.post(`${base}/tests`, { data: { title: "Dependent functions" } }));
    const items: Array<{ id: string; activity: { id: string } }> = [];
    for (const name of ["add", "twice", "main", "future"]) {
      const { item } = await responseJson<{ item: { id: string; activity: { id: string } } }>(await owner.api.post(`${base}/activities/${parent.activity.id}/test/items`, {
        data: { source: "local", activityTypeKey: "coding-exercise", title: name, config: {
          language: "c", prompt: name === "main" ? "Write main using the two earlier helper functions." : `Write function ${name}.`,
          ...(name === "twice" ? { responseMode: "blanks", blankTemplate: "int twice(int a, int b) { return {{ BLANK:result }}; }" } : {})
        } }
      }));
      items.push(item);
    }
    await coding.pluginCodingExerciseReferenceSolution.create({ data: { activityId: items[0].activity.id, sourceCode: add, privateConfig: {}, validationSummary: {} } });
    await coding.pluginCodingExerciseReferenceSolution.create({ data: { activityId: items[1].activity.id, sourceCode: "",
      privateConfig: { blankReferenceAnswers: { result: "add(a, b) * 2" } }, validationSummary: {} } });
    const layout = [
      { kind: "question", testItemId: items[0].id }, { kind: "pageBreak" },
      { kind: "material", id: "instructions", title: "Dependencies", contentTypeKey: "text", metadata: { body: "Use the earlier functions without changing their signatures." } },
      { kind: "question", testItemId: items[1].id }, { kind: "question", testItemId: items[2].id },
      { kind: "pageBreak" }, { kind: "question", testItemId: items[3].id }
    ];
    await responseJson(await owner.api.patch(`${base}/activities/${parent.activity.id}/test`, { data: { settings: { layout } } }));
    const generated = await responseJson<{ referenceSolution: string }>(await owner.api.post(`${base}/activities/${items[2].activity.id}/coding-exercises/generate-solution`, {
      data: { language: "c", prompt: "Write main using the two earlier helper functions.", locale: "en" }
    }));
    expect(generated.referenceSolution).toBe(reference);
    const validated = await responseJson<{ referenceSolution: { validationSummary: { accepted: boolean } } }>(
      await owner.api.put(`${base}/activities/${items[2].activity.id}/coding-exercises/hidden-tests`, { data: {
        referenceSolution: generated.referenceSolution, privateConfig: { templateSource: "{{ STUDENT_CODE }}" },
        tests: [{ id: "independent-main", name: "Independent main", stdin: "", expectedOutput: "10", isEnabled: true, weight: 1, orderIndex: 0 }], sampleTests: []
      } }));
    expect(validated.referenceSolution.validationSummary.accepted).toBe(true);
    const context = JSON.parse(requests[0].user.split("coreTestContext (JSON reference data):\n")[1]);
    expect(context.currentQuestion).toEqual({ question: 3, page: 2, title: "main" });
    expect(context.precedingContent.map((entry: { samePageAsCurrentQuestion: boolean }) => entry.samePageAsCurrentQuestion)).toEqual([false, true, true]);
    expect(requests[0].user).toContain(add);
    expect(requests[0].user).toContain(twice);
    expect(requests[0].user).not.toContain("future");
    expect(requests[0].system).toContain("function names, signatures");
    expect(requests[0].system).toContain("self-contained");
    // A subsequent action must see the newly saved composition and earlier solution.
    const changed = "int add(int a, int b) { return a + b + 1; }";
    await coding.pluginCodingExerciseReferenceSolution.update({ where: { activityId: items[0].activity.id }, data: { sourceCode: changed } });
    await responseJson(await owner.api.patch(`${base}/activities/${parent.activity.id}/test`, { data: { settings: { layout: layout.filter((_, index) => index !== 1) } } }));
    await responseJson(await owner.api.post(`${base}/activities/${items[2].activity.id}/coding-exercises/generate-solution`, {
      data: { language: "c", prompt: "Write main using the two earlier helper functions.", locale: "en" }
    }));
    expect(requests.at(-1)!.user).toContain(changed);
    const updated = JSON.parse(requests.at(-1)!.user.split("coreTestContext (JSON reference data):\n")[1]);
    expect(updated.currentQuestion.page).toBe(1);
    expect(updated.precedingContent.every((entry: { samePageAsCurrentQuestion: boolean }) => entry.samePageAsCurrentQuestion)).toBe(true);
    const { test: bankTest } = await responseJson<{ test: { items: Array<{ bankActivityId: string; activity: { title: string } }> } }>(
      await owner.api.post(`${base}/activities/${parent.activity.id}/test/publish-to-bank`, { data: { activityBankId: data.activityBankId } }));
    const main = bankTest.items.find(item => item.activity.title === "main")!;
    await responseJson(await owner.api.post(`/api/activity-banks/${data.activityBankId}/activities/${main.bankActivityId}/coding-exercises/generate-solution`, {
      data: { language: "c", prompt: "Write main using the two earlier helper functions.", locale: "en" }
    }));
    expect(requests.at(-1)!.user).toContain(changed);
    expect(requests.at(-1)!.user).toContain(twice);
    const bankContext = JSON.parse(requests.at(-1)!.user.split("coreTestContext (JSON reference data):\n")[1]);
    expect(bankContext.currentQuestion).toEqual({ question: 3, page: 1, title: "main" });
  } finally {
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
    try { await removeActivitySuite(data); } finally { await owner.close(); }
  }
});
