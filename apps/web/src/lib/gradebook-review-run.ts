import { api } from "./api";

export async function regradeReviewAttempt(courseId: string, attemptId: string, reason: string, signal: AbortSignal) {
  let outcome: Awaited<ReturnType<typeof api.regradeActivityAttempt>> | undefined;
  let failure: unknown;
  try {
    outcome = await api.regradeActivityAttempt(courseId, attemptId, { reason }, undefined, signal);
  } catch (error) {
    signal.throwIfAborted();
    failure = error;
  }
  // A failed run may still have captured compiler output for the review.
  const { review } = await api.activityAttemptAiFeedbackReview(courseId, attemptId);
  return { review, outcome, failure };
}
