"use client";
import type { EvaluationFlag, EvaluationFlagReview } from "@cognelo/contracts";
import { HelpTooltip, formatZonedDateTime, useApplicationTime } from "@cognelo/activity-ui";
import { evaluationFlagCopy } from "@/lib/evaluation-flag-copy";

/** Core-owned display shared by every flag-capable activity, including ungraded rows. */
export function EvaluationFlags({ flags = [], locale = "en", review }: { flags?: EvaluationFlag[]; locale?: string; review?: EvaluationFlagReview }) {
  const { timeZone } = useApplicationTime(), copy = evaluationFlagCopy(locale);
  const language = ["en", "fr", "zh", "ar"].includes(locale) ? locale as "en" | "fr" | "zh" | "ar" : "en";
  if (review?.decision && review.decision.value !== "automatic") {
    const cleared = review.decision.value === "not_flagged", title = cleared ? copy.cleared : copy.confirmed;
    return <span className={`evaluation-flag ${cleared ? "evaluation-flag-cleared" : "evaluation-flag-confirmed"}`}><HelpTooltip locale={locale} icon={cleared ? "check" : "alert"} accessibleLabel={title}
      content={<div className="stack stack-tight"><strong>{title}</strong><span>{review.decision.reason}</span>
        <span>{copy.reviewer}: {review.decision.reviewerName ?? copy.unknownReviewer}</span>
        <span>{formatZonedDateTime(new Date(review.decision.at), timeZone, locale, { dateStyle: "medium", timeStyle: "short" })}</span></div>} /></span>;
  }
  return <>{flags.map(flag => <span key={`${flag.kind}:${flag.reasonCode}`} className="evaluation-flag">
    <HelpTooltip locale={locale} icon="alert" accessibleLabel={copy.possible} content={<div className="stack stack-tight">
      <strong>{copy.possible}</strong><span>{flag.messages[language] ?? flag.messages.en}</span><span>{copy.explanation}</span>
    </div>} />
  </span>)}</>;
}
