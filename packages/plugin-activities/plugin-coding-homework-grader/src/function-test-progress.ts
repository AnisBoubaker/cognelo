import { AppError, logSystemFailure } from "@cognelo/core";
import { systemErrorMessage } from "@cognelo/contracts";
import type { HomeworkTestGenerationProgress } from "./function-tests";

/** Uses the API client's NDJSON event format. Generation only produces a draft. */
export function homeworkTestProgress(signal: AbortSignal, generate: (
  signal: AbortSignal, report: (progress: HomeworkTestGenerationProgress) => void
) => Promise<unknown>) {
  const cancelled = new AbortController();
  const active = AbortSignal.any([signal, cancelled.signal]);
  const encoder = new TextEncoder();
  return new Response(new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: object) => {
        if (!active.aborted) controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
      };
      const heartbeat = setInterval(() => send({ type: "heartbeat" }), 15_000);
      try {
        const result = await generate(active, progress => send({ type: "progress", progress }));
        send({ type: "result", result });
      } catch (error) {
        if (active.aborted) return;
        const status = error instanceof AppError ? error.status : 500;
        if (status >= 500) logSystemFailure(error, "SYS-006", error instanceof AppError ? error.code : "INTERNAL_ERROR", status);
        const envelope = status < 500 && error instanceof AppError
          ? { code: error.code, message: error.message }
          : { code: error instanceof AppError ? error.code : "INTERNAL_ERROR", systemCode: "SYS-006",
            message: systemErrorMessage("SYS-006", process.env.NODE_ENV === "development") };
        send({ type: "error", status, error: envelope });
      } finally {
        clearInterval(heartbeat);
        if (!cancelled.signal.aborted) controller.close();
      }
    },
    cancel() { cancelled.abort(); }
  }), { headers: {
    "Content-Type": "application/x-ndjson; charset=utf-8",
    "Cache-Control": "no-store, no-transform",
    "X-Accel-Buffering": "no"
  } });
}
