# Required teacher grading reviews

Core owns required-review state independently of activity types. Programming Exercises is the first consumer, for the interaction conflict in its code-blanks response mode. Blanks remain part of the `coding-exercise` activity type and the `coding-exercises` plugin.

[Evaluation-flag decisions](EVALUATION_FLAGS.md) are separate, nonblocking teacher observations. Confirming or clearing an unauthorized-assistance flag does not resolve a required grading review or change a grade; its explicit final-score gate remains in force.

## Plugin contract

`GradingReviewRequest` contains a stable `reasonCode`, a bounded plain-text staff-facing `message`, and an optional opaque `evidenceRef`. Detailed evidence, test artifacts and private configuration stay in plugin-owned storage. Core staff DTOs and audit snapshots omit the evidence reference and plugin-private data.

A standalone plugin passes `reviewRequired` to `submitActivityAttempt`; core submits and requests review in one transaction. An existing submitted attempt can use `requestActivityGradingReview`. A grading handler may return `{ deferred: true, reason, reviewRequired }`; the shared regrade route persists that request. A composite submission/regrade returns `gradingResult: null` plus `reviewRequired`. A result cannot request review and award an automatic grade together.

For initial Test submission, the request is retained with the submitted child result. Core publishes reviews for the final submitted question manifest atomically with the parent submission, avoiding pending reviews for questions removed during an interrupted submission. Current-answer regrading requests a child review in the same transaction as its new evidence.

Programming Homework requests a standalone review when the original hand-in builds or runs but functional isolation loses required context. Both test regrading and attempted AI rubric assessment stop before publishing the affected grade. See [Homework function tests](../packages/plugin-activities/plugin-coding-homework-grader/docs/GRADING.md#function-tests).

## State and publication

`ActivityGradingReview` is a sparse core table keyed by standalone attempt or Test child. It records reason, requesting plugin, version, requested/resolved timestamps and resolving staff identity. Parent/child deletion cascades. Only the learner owning the attempt or staff authorized to grade its section can request a review. Repeated reason/evidence references are idempotent, including after resolution; genuinely new evidence can require review again.

Pending reviews block automatic grade writes, AI grading preparation/publication and use as a completed grading example, Test aggregation and grade release. A regrade can preserve an earlier grade while review is pending. Programming Homework can save the Tests component during review while the total remains gated. When a teacher saves global test context and the scored rerun executes the previously blocked function, the staged grading service can resolve that exact isolation review in the same transaction as the results. Core checks both its reason and version. Other pending reviews retain their publication gates. The student grade projection and assignment release projection withhold that participant's grade until resolution, even if the item was previously released. Deleted or currently reopened attempts do not contribute pending reviews to gradebook completion. Gradebook rows display **Needs teacher review** and shared teacher review panels explain the reason.

An authorized teacher resolves review by explicitly entering a final activity grade or a Test-question score for that child. A plugin with a calculated final grade may return a complete grading result and request resolution after an explicit staff component decision. Programming Homework also settles an isolation review when the teacher finishes a manual case review with an explicit decision on the affected scored function. Saved partial case decisions retain the pending review and the previous score. Teachers can still supply an explicit Tests component score through ordinary review. Saving narrative or ordinary rubric scores alone leaves reviews pending. Core checks the displayed review revision and the latest submission before writing the calculated grade and resolution in one audited transaction. A whole-activity decision resolves pending summative reviews for that gradebook item and participant.

Whole-activity overrides carry `expectedGradingReviewRevision`, a digest of the displayed review IDs/versions, alongside ordinary grade concurrency checks. Missing/stale digests cannot acknowledge pending reviews. Test-question saves use the child update timestamp, which a new review request changes. A Test batch checks the original review revision before changing questions or resolving its total. Re-entering the existing score is an explicit decision too.

Teacher reopening withdraws the old review together with the old grade, recording `grading_review_withdrawn`; the retained row is resolved and can be requested again for new evidence. The resubmission is evaluated afresh. Ordinary resolution records `grading_review_resolved`; requests record `grading_review_requested`. No email or external notification is sent.

## Database and verification

Apply the additive core migration `202611230001_activity_grading_reviews` through `npm run db:migrate:all` and regenerate clients through the same command. No environment variables change. Existing activities have no review rows and retain their grading behavior.

`packages/core/src/grading-review.test.ts` covers neutral plugin requests, scoped authorization, safe DTOs, evidence idempotency, automatic-grade blocking, stale resolution and child-only resolution. `tests/e2e/coding-blank-grading.spec.ts` exercises real local Judge0 grading, required-review persistence/release blocking, explicit teacher resolution, Test children, regrading and private substituted output. Regression suites cover ordinary Programming Exercises, MCQ, Parsons and shared Test/manual grading.
