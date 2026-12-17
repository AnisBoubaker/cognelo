# MCQ Memory

The host renders the bank answer key for authorized readers. Keep generation and changes behind Edit. See [bank access](../../../docs/ACTIVITY_BANK_ACCESS.md).

- [Shared authoring sections](../../../docs/ACTIVITY_AUTHORING_UI.md) are presentational. Preserve the owning editor’s draft, guarded Save/Cancel and independent operation boundaries.

- Keep the initial source syntax example: MCQ is the intentional exception to blank new-activity content. The separate introductory prompt starts empty. See [authoring defaults](docs/REFERENCE.md#authoring-model).

- [Saved-work inspection](../../../docs/WORK_IN_PROGRESS_INSPECTION.md): Inspection projects saved selections and authored prompts/choices only. Ignore unknown answer IDs and omit correctness, answer keys, feedback and grading evidence. It performs no answer evaluation or attempt creation.

- Learner payloads use the definition’s allowlisted `studentConfig`; keep keys, solutions, private instructions, and authoring metadata server-side. See [learner data boundaries](docs/REFERENCE.md#learner-data-boundaries).
Read [docs/DECISIONS.md](docs/DECISIONS.md) only for the area being changed.

- Never autosave current answers from `studentViewMode="previous"`; history may mount before the explicit timed start.
- The [student solution contract](../../../docs/ACTIVITY_SOLUTIONS.md) is capability-driven and default-off. Core gates explicit reveals by current assignment access and the summative grade release; the plugin returns only displayable reference content, never grading internals.

- Preserve choices when live prompts/keys change; result and history APIs must enforce core grade release before returning summative scores. See [the reference](docs/REFERENCE.md#live-authoring-and-grade-visibility).

- The compound Test answer-review check must inspect response presence only, never correctness or grading evidence; automatically persisted initial state is not a new answer. See [the reference](docs/REFERENCE.md) for this plugin’s criteria.

- Preserve the single text-first source; do not replace it with a click-heavy form builder.
- Question prompts and choices use the shared sanitized Markdown renderer for inline content and GFM tables, including responsive images from Cognelo or web URLs; structural `##` and task-list markers remain owned by the MCQ parser.
- Question and section boundaries are grammar-significant. Plain trailing text remains part of the preceding choice unless `#` or `---` starts a section.
- Stable choice IDs survive optional display randomization and remain the grading identity. Scope radio group names to the mounted question card because copied MCQs on one Test page may share question IDs.
- All authored data is generic config; core can therefore deep-copy MCQ children across reusable bank Tests without a private-data hook. Plugin-owned `PluginMcqAiEvaluation` rows are immutable operational artifacts only.
- `PluginMcqAiEvaluation` is declared and queried only through the MCQ-local Prisma schema/client. Its original core migration remains immutable migration history, not current core model ownership.
- Bank variation preserves exact concept, skill, and misconception selections and the original question count/settings, but generates a distinct student introduction and MCQ source. The normal parser, exact-count validation, and model answer-key audit remain mandatory before the target draft is saved.
- Deterministic answer-key grading is authoritative. Feedback generation and teacher edits must never return a grading result.
- The AI option under **Rerun automatic grading** is feedback-only for MCQ. The shared **Review and grade** host may still apply an explicit audited teacher override to the final grade; that override is separate from MCQ feedback generation or revision.
- Model explanations are not an independent challenge target because they do not affect scoring. The released deterministic/overridden grade and teacher-authored released feedback are challengeable through core only when the effective summative assignment setting permits it.
- Standalone and compound-Test draft paths are distinct and must not be mixed.
- Standalone timing is core assignment policy. Do not add an MCQ time setting: after the host's explicit start, MCQ must answer `TimedActivityAutoSubmit` by using its ordinary formative check or summative submission so the same core attempt is finalized. Until submission, core refreshes the effective deadline from the original start, capped by the resolved Until date; keep response state intact during policy refresh. Core resolves [team/student exceptions](../../../docs/ACTIVITY_ASSIGNMENT_EXCEPTIONS.md); reuse its effective context and grading services rather than querying team policy inside the plugin.
- The definition declares `studentView: { mode: "interactive", execution: "plugin" }`. This is a third browser-scoped path: answer checks are deterministic and stateless, with no draft, attempt, grade, feedback artifact, or analytics persistence.
- Attempt limits are enforced by both status UI and the submission route. Released final grades close further attempts.
- Every standalone answer check/submission creates a core attempt with the assignment mode. Both assignment policies `formative` and `formative_ai` create a core `formative` attempt; only explicit `formative_ai` may invoke and expose automatic feedback. Student summative history and limits select only summative attempts; teacher history can inspect both modes.
- Generated formative feedback is linked to the exact core attempt and plugin submission. Learner **Previous submissions** displays it only while the effective assignment uses `formative_ai`; ordinary formative suppresses legacy model feedback.
- The teacher gradebook-attempt route accepts an exact attempt ID constrained by course, group, activity, and participant so the shared report can load newest-first and fetch older payloads lazily. Historical and formative attempts are read-only in that dialog, including any generated feedback attached to the inspected attempt.
- Gradebook attempt review and grading consume core course capabilities: explicit course teachers/admins work course-wide, while section teachers/TAs are restricted to their assigned groups. Authoring and grade release remain course-management operations.
- Teacher feedback and learner copy use mechanism-neutral wording.

- [Submission continuation](../../../docs/SUBMISSION_CONTINUATION.md): Restores the submitted choices to the core response draft; the ordinary submission path reuses the reopened core attempt. Restore through the host transaction; reopening preserves the original start and applies current exceptions.

- [Compound Test timeout recovery](../../../docs/TEST_COMPOUND_ACTIVITY_IMPLEMENTATION_PLAN.md#timeout-recovery) preserves the saved response without a plugin execution or invented grade. Later teacher-triggered [Test regrading](../../../docs/TEST_COMPOUND_ACTIVITY_IMPLEMENTATION_PLAN.md#teacher-automatic-regrading) evaluates every child, including already-graded children, while preserving timing, audit evidence, and grade-release gates. AI/manual grade aggregation must not trigger automatic reruns.

- Display timestamps through the shared application-time context (the effective course zone within course pages) and explicit-zone formatters; the browser timezone is not a user preference. See [Application time](../../../docs/APPLICATION_TIME.md).

- Honor the host [activity content closure policy](../../../docs/ACTIVITY_CONTENT_ACCESS.md) for prompts, histories, solutions, and files. Final submission may return a host-handled closure signal instead of a review payload; preserve records and finalization cleanup.

- Reuse `ActionIcon` from `@cognelo/activity-ui` and the shared [action-button rules](../../../docs/ACTION_BUTTONS.md); keep localized labels and action semantics, without plugin-local SVG/emoji substitutes.

- [Answer exports](../../../docs/ANSWER_EXPORTS.md) are read-only plugin projections: Exports preserve selected choices. Prompt-off exports omit stems and unselected choices; grading-off exports omit answer keys and feedback. No checking or model call occurs.

- `expiredAttemptInput` must reconstruct final input from saved server state. Never accept a fresh learner request body after expiry; the host checks again after body upload. See [deadline enforcement](docs/REFERENCE.md#deadline-finalization).

- Filter ordinary, formative, preview, and Test submissions through `constrainMcqAnswers`: retain known identifiers, deduplicate choices, and preserve multiple selected choices so invalid single-choice input cannot become correct. Shared/direct math rendering stays untrusted and bounded.

- For Test teacher review, read submitted choices from the host-authorized child state, not parent attempt metadata. Reuse standalone feedback validation; score overrides remain a separate host operation.

- Use the shared [dialog headers](../../../docs/DIALOGS.md) for persistent icon-only dismissal. Manual review embedded in the host omits duplicate dialog roles/close controls; keep guarded callbacks and busy states.

- Test review uses the host’s [atomic Save all workflow](../../../docs/TEST_COMPOUND_ACTIVITY_IMPLEMENTATION_PLAN.md#teacher-review-and-grading). Keep question drafts when switching questions, retain warnings across students/submissions, and let the host recompute the total once. New rubric edits may explicitly clear an older item override; never execute answers during review.

- Use core `assessmentInstructionPrompt` to promote saved MCQ feedback instructions into the system message. Question content and examples remain evidence. Keep the feedback-only response contract and deterministic grade unchanged.

- The shared [learner grading details](../../../docs/GRADEBOOK_IMPLEMENTATION_PLAN.md) display Test-child comments and plugin-declared student feedback under the parent release/content-access policy. Keep private result/configuration/analytics out of the public feedback envelope.

- For [cancellable AI grading](../../../docs/AI_GRADING_RUNS.md), `deferPublication` writes private artifacts as `staged`. Keep ordinary report/history queries restricted to completed artifacts. Publish only through `aiFeedback.publishEvaluation` using the host transaction; cancellation never deletes immutable evidence or changes formative behavior.

- Teacher authoring explanations use shared `HelpLabel`/`HelpTooltip` after their title or label on the same row. Preserve native field names, descriptions, unsaved drafts and existing notifications. Keep learner instructions and required confirmations visible. See [contextual help](../../../docs/CONTEXTUAL_HELP.md).

- Teacher report actions stay in the host-owned Activity actions menu across activity types; the context-sensitive Back link stays visible. Keep plugin permissions, eligibility, handlers and confirmation/reason flows unchanged. See [shared report actions](../../../docs/ACTION_BUTTONS.md#activity-report-actions).

- [Student course exports](docs/REFERENCE.md#student-course-exports) use an explicit learner projection. The separate `studentExport` projection prints public question/choice text and the learner’s saved selections, never answer keys. Saved AI feedback is read only when the host permits it; ordinary Formative exports do not load that fallback.

- Core owns previous-question/page aggregation for [Test authoring AI](../../../docs/TEST_COMPOUND_ACTIVITY_IMPLEMENTATION_PLAN.md#ai-authoring-context). Keep the private `aiAuthoringContext` projection read-only and explicitly select relevant authored blocks from the correct course/bank owner.
- The same projection supplies current saved evidence for [automatic learning targets](../../../docs/ACTIVITY_KNOWLEDGE_TARGETS.md). Core owns catalogue validation and the Concepts draft/save boundary.
