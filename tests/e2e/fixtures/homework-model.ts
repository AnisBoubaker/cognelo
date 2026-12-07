import { createServer } from "node:http";
import { prisma } from "@cognelo/db";
import { encryptCredential } from "@cognelo/core";
import { isolatedAiOwner } from "./isolated-ai-owner";
import type { ActivitySuiteData } from "./activity-suite";

/** Local-only OpenAI boundary stand-in; all homework/core APIs and storage remain real. */
export async function homeworkModelFixture(data: Pick<ActivitySuiteData, "courseId" | "token">, options: { hold?: boolean; failFirst?: number; provider?: "openai" | "codex" | "claude" | "ollama"; questionText?: (number: number) => string; rubricFeedback?: string } = {}) {
  const owner = await isolatedAiOwner(data);
  let sequence = 0, active = 0, maximum = 0, hold = options.hold ?? false, failures = options.failFirst ?? 0;
  const embeddingTexts: string[] = [];
  const requests: Array<{ path: string; model: string; authenticated: boolean; systemPrompt?: string; userPrompt?: string }> = [];
  const starts: string[] = [], waiting: Array<() => void> = [];
  const server = createServer(async (request, response) => {
    let counted = false;
    try {
      let raw = ""; for await (const chunk of request) raw += chunk;
      const body = JSON.parse(raw);
      requests.push({ path: request.url ?? "", model: body.model, systemPrompt: body.instructions ?? body.system ?? body.messages?.[0]?.content, userPrompt: typeof body.input === "string" ? body.input : body.messages?.at(-1)?.content, authenticated: request.headers.authorization === "Bearer synthetic-test-key" || request.headers["x-api-key"] === "synthetic-test-key" });
      if (request.url?.endsWith("/embeddings") || request.url?.endsWith("/api/embed")) { embeddingTexts.push(...body.input); response.writeHead(200, { "Content-Type": "application/json" }); const vectors = body.input.map(() => Array.from({ length: body.dimensions ?? 8 }, (_, i) => i === 0 ? 1 : 0)); response.end(JSON.stringify(request.url?.endsWith("/api/embed") ? { embeddings: vectors } : { data: vectors.map((embedding: number[], index: number) => ({ index, embedding })) })); return; }
      const prompt = body.input ?? body.messages.at(-1).content;
      if (prompt.startsWith("Generate a grading rubric")) {
        const text = JSON.stringify({ criteria: [{ title: "Correctness", description: "Handles the requested cases", weightPercent: 100 }] });
        response.writeHead(200, { "Content-Type": "application/json" }); response.end(JSON.stringify({ output_text: text, content: [{ text }], message: { content: text } })); return;
      }
      const payload = JSON.parse(prompt);
      if (payload.sources && payload.target) {
        const citation = { source: "PDF p. 1", quote: "For every integer x, add one then double the sum." };
        const invalid = payload.test?.code.includes("step()");
        const reply = payload.test ? { legalCall: true, fairAssertions: !invalid, reason: invalid ? "Helper behavior is outside the target contract." : "Integer result is specified.", findings: [{ expectation: "Return the specified integer.", supported: !invalid, ruleId: payload.requirements[0]?.ruleId, evidence: null }] }
          : { rules: [{ rule: "Check the specified integer result.", ...citation }] };
        response.writeHead(200, { "Content-Type": "application/json" });
        response.end(JSON.stringify({ output_text: JSON.stringify(reply) }));
        return;
      }
      if (payload.function === "target" && Array.isArray(payload.project)) {
        const code = payload.language === "c" ? 'printf("%d", target(4));' : "print(target(4))";
        const wrapped = (snippet: string) => payload.language === "c"
          ? `void check_double_after_increment(void) {\n    ${snippet}\n}`
          : `def verify_integer_result():\n    ${snippet}`;
        response.writeHead(200, { "Content-Type": "application/json" });
        if (payload.failedCase) {
          const repairedCode = payload.failedCase.title === "Negative input" ? payload.failedCase.code : wrapped(payload.language === "c" ? code : "print(still_missing(4))");
          response.end(JSON.stringify({ output_text: JSON.stringify({ ...payload.failedCase, code: repairedCode }) }));
          return;
        }
        const cases = [{ title: "Depends on reference helper", code: wrapped(code.replace("target(4)", "missing_helper(4)")), stdin: "", expectedOutput: "10" }];
        if (payload.teacherDirectives?.includes("negative input")) cases.push({ title: "Negative input", code: wrapped(code.replace("target(4)", "target(-1) + step() - 1")), stdin: "", expectedOutput: "0" });
        response.end(JSON.stringify({ output_text: JSON.stringify({ cases }) }));
        return;
      }
      if (payload.solution && payload.requirements) {
        const text = JSON.stringify({ criteria: [{ id: "generated", title: "Reasoning", description: "Credit demonstrated understanding", weightPercent: 100 }] });
        response.writeHead(200, { "Content-Type": "application/json" }); response.end(JSON.stringify({ output_text: text, content: [{ text }], message: { content: text } })); return;
      }
      if (Array.isArray(payload.rubric)) {
        const score = payload.evidence?.answer?.includes("weak") ? 40 : 80;
        const text = JSON.stringify({ noAnswerProvided: false, summary: "Reviewed submission", criteria: payload.rubric.map((criterion: { id: string }) => ({ criterionId: criterion.id, scorePercent: score, feedback: options.rubricFeedback ?? "Evidence-based criterion feedback" })) });
        response.writeHead(200, { "Content-Type": "application/json" }); response.end(JSON.stringify({ output_text: text, content: [{ text }], message: { content: text } })); return;
      }
      if (Array.isArray(payload.functions)) { response.writeHead(200, { "Content-Type": "application/json" }); response.end(JSON.stringify({ output_text: JSON.stringify({ selectedFunctionKeys: payload.functions.slice(0, 1).map((fn: { key: string }) => fn.key) }) })); return; }
      starts.push(payload.submittedCode ?? ""); sequence++; active++; counted = true; maximum = Math.max(maximum, active); const number = sequence;
      if (hold) await new Promise<void>(resolve => waiting.push(resolve));
      if (response.destroyed) return;
      if (failures-- > 0) { response.writeHead(503); response.end(); return; }
      response.writeHead(200, { "Content-Type": "application/json" }); const text = JSON.stringify({ questionText: options.questionText?.(number) ?? `Question ${number}: explain the main control flow and boundary cases of your submitted C function.` }); response.end(JSON.stringify({ output_text: text, content: [{ text }], message: { content: text } }));
    } catch { if (!response.headersSent) response.writeHead(500); response.end(); }
    finally { if (counted) active--; }
  });
  try {
    await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
    const connection = await prisma.aiAgentConnection.create({ data: { displayName: `Homework fixture ${data.token}`, provider: options.provider ?? "openai", model: "synthetic-model", ownerId: owner.user.id, baseUrl: `http://127.0.0.1:${(server.address() as { port: number }).port}/v1`, apiKey: encryptCredential("synthetic-test-key") } });
    await prisma.user.update({ where: { id: owner.user.id }, data: { metadata: { e2e: true, aiPreferences: { questionAuthoringAiAgentConnectionId: connection.id } } } });
    const release = () => { hold = false; waiting.splice(0).forEach(resolve => resolve()); };
    return { connection, api: owner.api, page: owner.page, requests, starts, embeddingTexts, get active() { return active; }, get maximum() { return maximum; }, release, failNext(count: number) { failures = count; },
      async close() { release(); server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); await owner.close(); }
    };
  } catch (error) { server.closeAllConnections(); server.close(); await owner.close(); throw error; }
}
