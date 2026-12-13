import type { ReportTestRun } from "@cognelo/activity-ui";
import { api } from "./api";

/** The same durable single-unit operation as the report menu, embedded in review. */
export async function regradeReviewAttempt(courseId: string, activityId: string, attemptId: string, signal: AbortSignal, report: ReportTestRun) {
  signal.throwIfAborted();
  const { run } = await api.createAiGradingRun(courseId, activityId, { attemptIds: [attemptId], testRun: "single" });
  let polling = false, finalizing = false, stopped = false, heartbeat = Date.now();
  let cancellation: Promise<unknown> | undefined;
  const cancel = () => {
    stopped = true;
    cancellation ??= api.actOnAiGradingRun(courseId, run.id, "cancel").catch(() => undefined);
  };
  signal.addEventListener("abort", cancel, { once: true });
  const timer = setInterval(async () => {
    if (polling || finalizing || stopped) return;
    polling = true;
    try {
      const renew = Date.now()-heartbeat >= 10_000;
      const response = renew ? await api.actOnAiGradingRun(courseId, run.id, "heartbeat") : await api.aiGradingRun(courseId, run.id);
      if (renew) heartbeat = Date.now();
      if (!stopped && !finalizing) report(response);
    } catch { /* The following poll retries; the server lease bounds a disconnected operation. */ }
    finally { polling = false; }
  }, 1000);
  try {
    if (signal.aborted) { cancel(); signal.throwIfAborted(); }
    report({ run });
    const prepared = await api.processAiGradingRunAttempt(courseId, run.id, run.students[0].attemptId, signal);
    signal.throwIfAborted();
    if (prepared.run.status !== "running" || prepared.run.completed !== 1) throw new Error(prepared.run.students[0]?.error ?? "The test run stopped.");
    finalizing = true;
    report({ run: prepared.run, finalizing: true });
    const finished = await api.actOnAiGradingRun(courseId, run.id, "finish");
    if (finished.run.status !== "completed") throw new Error("The test results could not be saved.");
    const { review } = await api.activityAttemptAiFeedbackReview(courseId, attemptId);
    return { review, notice: finished.run.students[0]?.error };
  } catch (error) {
    cancel();
    await cancellation;
    throw error;
  } finally {
    stopped = true;
    clearInterval(timer);
    signal.removeEventListener("abort", cancel);
  }
}
