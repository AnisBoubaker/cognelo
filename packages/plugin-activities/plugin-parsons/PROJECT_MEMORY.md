# Parsons Memory

Bank readers can inspect the saved solution. Generation and updates require Edit. See [bank access](../../../docs/ACTIVITY_BANK_ACCESS.md).

- [Shared authoring sections](../../../docs/ACTIVITY_AUTHORING_UI.md) are presentational. Preserve the owning editor’s draft, guarded Save/Cancel and independent operation boundaries.

- Empty new or cleared drafts must stay empty through config parsing; never replace them with a demonstration program. Creation accepts empty prompt/solution strings while retaining populated-field limits. See [authoring defaults](docs/REFERENCE.md#ux-notes).

- [Saved-work inspection](../../../docs/WORK_IN_PROGRESS_INSPECTION.md): Standalone inspection reads the latest private in-progress arrangement without calling ensureAttempt or recording events. Embedded Tests use the supplied child state instead. Return saved order/indentation only, with no correctness or reference solution.

- Learner payloads use the definition’s allowlisted `studentConfig`; keep keys, solutions, private instructions, and authoring metadata server-side. See [learner data boundaries](docs/REFERENCE.md#learner-data-boundaries).
Read [docs/DECISIONS.md](docs/DECISIONS.md) only for the area being changed.

- Previous-submission inspection loads history without calling `ensureAttempt`; it must not create a live arrangement or start a timed attempt.
- The read-only `studentProgress` batch reader also never calls `ensureAttempt`. Current-mode core submissions establish Done; newer private arrangement edits or a started current-mode attempt establish In progress. A private completed arrangement alone cannot mark a different assessment mode Done. See [progress projection](docs/REFERENCE.md#student-results-progress).
- The [student solution contract](../../../docs/ACTIVITY_SOLUTIONS.md) is capability-driven and default-off. Core gates explicit reveals by current assignment access and the summative grade release; the plugin returns only displayable reference content, never grading internals.

- Live corrections preserve the active attempt and arrangement; server evaluation uses the current solution. Never expose embedded summative evaluation before release, including legacy composite state. See [the reference](docs/REFERENCE.md#live-authoring-and-grade-visibility).

- The compound Test answer-review check must inspect response presence only, never correctness or grading evidence; automatically persisted initial state is not a new answer. Preserve the optional response marker through grading/reopening and disable learner edits until the saved arrangement has loaded. See [the reference](docs/REFERENCE.md) for this plugin’s criteria.

- Groups are line ranges; strict/flexible grouping and precedence rules are part of generic activity config.
- Order feedback counts minimally misplaced units instead of cascading every downstream displacement.
- Learner attempts and move/indent/reset/check/submit events are plugin-owned; teacher previews remain ephemeral.
- The definition declares `studentView: { mode: "interactive", execution: "plugin" }`. Standalone Student view uses browser-scoped state and pure evaluation; the stateless server registration evaluates Parsons items inside preview Tests. Neither path may write attempt or research-event rows.
- Core owns authoring copy/version behavior, including reusable bank-Test child graphs, plus mode-tagged formative/summative attempts, summative gradebook release, and audited regrades.
- Core also owns standalone assignment timing. Parsons persists moves only while the timed attempt is active and responds to `TimedActivityAutoSubmit` with its normal final check/submission; do not add a plugin-local timer or second core attempt. Until submission, core refreshes the effective deadline from the original start; keep response state intact during policy refresh. Core resolves [team/student exceptions](../../../docs/ACTIVITY_ASSIGNMENT_EXCEPTIONS.md); reuse its effective context and grading services rather than querying team policy inside the plugin.
- The teacher gradebook-attempt route may be scoped to an exact plugin attempt, always constrained by the participant and activity. The host uses it for newest-first lazy history; older and formative attempts are inspection-only.
- Bank variations keep the exact concept, skill, and misconception selections, source language, group/rule configuration, and exact physical and non-empty solution line counts so copied line ranges stay valid, while regenerating a genuinely different prompt and solution at comparable complexity.
- Summative activity UI does not reveal correctness before release; released feedback is sanitized and deterministic.
- Released final grades are challengeable through core only when the effective summative assignment setting permits it; challenge review must reuse the Parsons **Review and grade** surface and audited grade paths.
- Gradebook attempt review and grading consume core course capabilities: explicit course teachers/admins work course-wide, while section teachers/TAs are restricted to their assigned groups. Authoring and grade release remain course-management operations.
- Teacher authoring uses the shared guarded draft and `EditActionBar`. Its Preview tab follows Concepts through the host portal and keeps local preview state mounted. Suspend preview keyboard shortcuts while that panel is hidden, and keep preview moves/checks free of academic writes.

- [Submission continuation](../../../docs/SUBMISSION_CONTINUATION.md): Restores the submitted arrangement on its existing plugin attempt, reopens it, and clears completion/evaluation state after archiving prior state/results. Existing interaction events are retained; ordinary resubmission reuses the core attempt. Restore through the host transaction; reopening preserves the original start and applies current exceptions.

- [Compound Test timeout recovery](../../../docs/TEST_COMPOUND_ACTIVITY_IMPLEMENTATION_PLAN.md#timeout-recovery) preserves the saved response without a plugin execution or invented grade. Later teacher-triggered [Test regrading](../../../docs/TEST_COMPOUND_ACTIVITY_IMPLEMENTATION_PLAN.md#teacher-automatic-regrading) evaluates every child, including already-graded children, while preserving timing, audit evidence, and grade-release gates. AI/manual grade aggregation must not trigger automatic reruns.

- Display timestamps through the shared application-time context (the effective course zone within course pages) and explicit-zone formatters; the browser timezone is not a user preference. See [Application time](../../../docs/APPLICATION_TIME.md).

- Honor the host [activity content closure policy](../../../docs/ACTIVITY_CONTENT_ACCESS.md) for prompts, histories, solutions, and files. Final submission may return a host-handled closure signal instead of a review payload; preserve records and finalization cleanup.

- Reuse `ActionIcon` from `@cognelo/activity-ui` and the shared [action-button rules](../../../docs/ACTION_BUTTONS.md); keep localized labels and action semantics, without plugin-local SVG/emoji substitutes.

- [Answer exports](../../../docs/ANSWER_EXPORTS.md) are read-only plugin projections: Exports preserve submitted block order and indentation from the host snapshot or retained attempt. They never call the evaluator or substitute reference code.

- `expiredAttemptInput` must reconstruct final input from saved server state. Never accept a fresh learner request body after expiry; the host checks again after body upload. See [deadline enforcement](docs/REFERENCE.md#deadline-finalization).

- Use the shared Markdown renderer for prompts and feedback: raw styles/forms/attributes stay inert and math stays untrusted and bounded. See [the shared rendering contract](../../../docs/plugin-authoring/03-core-services.md#what-markdownrenderer-gives-you).

- Test review uses the host comment/grade form around the existing arrangement inspector. Reviewing and saving comments must not evaluate or modify the submitted arrangement; see [Test teacher review](../../../docs/TEST_COMPOUND_ACTIVITY_IMPLEMENTATION_PLAN.md#teacher-review-and-grading).

- Use the shared [dialog headers](../../../docs/DIALOGS.md) for persistent icon-only dismissal. Manual review embedded in the host omits duplicate dialog roles/close controls; keep guarded callbacks and busy states.

- Test review uses the host’s [atomic Save all workflow](../../../docs/TEST_COMPOUND_ACTIVITY_IMPLEMENTATION_PLAN.md#teacher-review-and-grading). Keep question drafts when switching questions, retain warnings across students/submissions, and let the host recompute the total once. New rubric edits may explicitly clear an older item override; never execute answers during review.

- The shared [learner grading details](../../../docs/GRADEBOOK_IMPLEMENTATION_PLAN.md) display Test-child comments and plugin-declared student feedback under the parent release/content-access policy. Keep private result/configuration/analytics out of the public feedback envelope.

- Teacher authoring explanations use shared `HelpLabel`/`HelpTooltip` after their title or label on the same row. Preserve native field names, descriptions, unsaved drafts and existing notifications. Keep learner instructions and required confirmations visible. See [contextual help](../../../docs/CONTEXTUAL_HELP.md).

- Teacher report actions stay in the host-owned Activity actions menu across activity types; the context-sensitive Back link stays visible. Keep plugin permissions, eligibility, handlers and confirmation/reason flows unchanged. See [shared report actions](../../../docs/ACTION_BUTTONS.md#activity-report-actions).

- [Student course exports](docs/REFERENCE.md#student-course-exports) use an explicit learner projection. The separate `studentExport` projection uses accessible instructions and the learner’s saved arrangement/indentation. Prompt-only export never initializes an attempt; submitted export never evaluates or substitutes the reference solution.

- Core owns previous-question/page aggregation for [Test authoring AI](../../../docs/TEST_COMPOUND_ACTIVITY_IMPLEMENTATION_PLAN.md#ai-authoring-context). Keep the private `aiAuthoringContext` projection read-only and explicitly select relevant authored blocks from the correct course/bank owner.
- The same projection supplies current saved evidence for [automatic learning targets](../../../docs/ACTIVITY_KNOWLEDGE_TARGETS.md). Core owns catalogue validation and the Concepts draft/save boundary.
