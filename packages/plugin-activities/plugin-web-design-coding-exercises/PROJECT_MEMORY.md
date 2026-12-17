# Web Design Coding Exercises Memory

The tests and expected-result GET routes allow bank Read. Replacing the test suite requires Edit and records a bank event. See [bank access](../../../docs/ACTIVITY_BANK_ACCESS.md).

- [Shared authoring sections](../../../docs/ACTIVITY_AUTHORING_UI.md) are presentational. Preserve the owning editor’s draft, guarded Save/Cancel and independent operation boundaries.

- Default/fallback editor files retain their HTML/CSS/JavaScript paths but contain no example code; the prompt is empty. Never restore the profile-card demonstration on creation or parsing. See [authoring defaults](docs/REFERENCE.md#authoring-ux).

- [Saved-work inspection](../../../docs/WORK_IN_PROGRESS_INSPECTION.md): Inspection displays the generic saved file bundle as escaped source. Never mount an iframe preview, run JavaScript or call the execution runner. Embedded Tests use their supplied saved file state.

- Learner payloads use the definition’s allowlisted `studentConfig`; keep keys, solutions, private instructions, and authoring metadata server-side. See [learner data boundaries](docs/REFERENCE.md#learner-data-boundaries).
Read [docs/DECISIONS.md](docs/DECISIONS.md) only for the area being changed.

- Keep `submittedFiles` in the core submission snapshot. Deleted history renders these retained learner files as code, never by substituting the private reference bundle.
- The [student solution contract](../../../docs/ACTIVITY_SOLUTIONS.md) is capability-driven and default-off. Core gates explicit reveals by current assignment access and the summative grade release; the plugin returns only displayable reference content, never grading internals.

- Keep learner files through live prompt changes; private edits use plugin-owned revisions within the core audit transaction. Enforce release at submission/history APIs, including diagnostic and test-result fields. See [the reference](docs/REFERENCE.md#live-authoring-and-grade-visibility).

- The compound Test answer-review check must inspect response presence only, never correctness or grading evidence; automatically persisted initial state is not a new answer. See [the reference](docs/REFERENCE.md) for this plugin’s criteria.
- Deferred Test submission reconstructs the trusted learner file bundle without runner calls or submission rows. Teacher Test regrading creates the first runner submission from that saved bundle, including an untouched workspace. Never defer standalone submissions or practice runs.

- Reuse the shared Monaco loader; its asset paths must be absolute and same-origin for blob-worker module fetches. Do not add plugin-local worker URLs. Shared model paths must omit empty group segments so JavaScript workers resolve standalone solution/starter files; see [model identity](../../../docs/EDITOR_UNDO.md#lifetime-and-isolation).
- Keep this plugin separate from Programming Exercises: browser preview and Playwright grading have different trust and runtime boundaries from Judge0.
- Student starter files are public config; solution files, tests, screenshots, and grading artifacts are private plugin data.
- The learner browser may run only its own bundle in a sandboxed iframe. Graded execution goes through Cognelo to the external Playwright runner. Browser modal APIs are allowed only inside that learner-authored preview; Cognelo teacher UI uses the platform shared dialog provider.
- The endpoint and required authentication token are admin-managed core runner settings, not plugin environment variables. Resolve them through core so later round-robin pooling remains a platform concern.
- Saving enabled tests is reference-validation dependent and atomic; failed validation leaves prior tests unchanged. The saved authoring baseline uses the returned private bundle/tests and canonical file fields, so response key ordering and default fields cannot create false unsaved status.
- Expected-result prompt tokens expose only generated PNG artifacts, never solution source.
- Standalone drafts use `ActivityResponseDraft`; embedded Test drafts use `TestItemAttempt`.
- Standalone time limits are core assignment policy. Draft/run writes stop at expiry, and `TimedActivityAutoSubmit` uses the ordinary hidden Playwright submit path so the result attaches to the already-started timed core attempt. Until submission, core refreshes the effective deadline from the original start; keep response state intact during policy refresh. Core resolves [team/student exceptions](../../../docs/ACTIVITY_ASSIGNMENT_EXCEPTIONS.md); reuse its effective context and grading services rather than querying team policy inside the plugin.
- The definition declares `studentView: { mode: "interactive", execution: "plugin" }`. Teacher Student view stores files in the browser and invokes Playwright without creating plugin submission/test-result rows, core attempts, grades, or analytics.
- Every standalone submission creates a core attempt tagged with its assessment mode. The shared gradebook review page may inspect all submitted file bundles, but applies a core manual-grade override only to summative work; automatic regrading remains hidden until this plugin implements a current-answer grading handler.
- Released final grades are challengeable through core only when the effective summative assignment setting permits it; challenge review must reuse that same file-aware gradebook surface and audited override path.
- Teacher review routes consume core course capabilities: explicit course teachers/admins work course-wide, while section teachers/TAs are restricted to their assigned groups. Test mutation, authoring, and grade release remain course-management operations.
- Every private bank-owned table must participate in copy, sync, duplication, and deletion hooks, including when a reusable bank Test owns the activity as a hidden child.
- Bank variation starts from that independent copy, preserves exact concept, skill, and misconception selections, then regenerates prompt, starter/reference code, and every Playwright test while preserving file paths and test grading structure. Saving must still validate enabled tests and regenerate any requested expected-result screenshot through the runner.
- The runner remains free of Cognelo application/database secrets and requires production hardening, isolation, and smoke coverage for screenshot cropping. A dedicated runner-specific Bearer token is required and is stored encrypted by the application registry.

- [Submission continuation](../../../docs/SUBMISSION_CONTINUATION.md): Restores files from the exact learner-owned submission to the core response draft without changing the immutable submitted bundle or test results. Ordinary resubmission attaches fresh evidence to the same core attempt. Restore through the host transaction; reopening preserves the original start and applies current exceptions.

- [Compound Test timeout recovery](../../../docs/TEST_COMPOUND_ACTIVITY_IMPLEMENTATION_PLAN.md#timeout-recovery) preserves the saved response without a plugin execution or invented grade. Later teacher-triggered [Test regrading](../../../docs/TEST_COMPOUND_ACTIVITY_IMPLEMENTATION_PLAN.md#teacher-automatic-regrading) evaluates every child, including already-graded children, while preserving timing, audit evidence, and grade-release gates. AI/manual grade aggregation must not trigger automatic reruns.

- Honor the host [activity content closure policy](../../../docs/ACTIVITY_CONTENT_ACCESS.md) for prompts, histories, solutions, and files. Final submission may return a host-handled closure signal instead of a review payload; preserve records and finalization cleanup.

- [Undo and autosave](../../../docs/EDITOR_UNDO.md): wait for successful draft loading before mounting the editor. Restoration is a baseline, not an undoable edit or an answer write. Keep model history in its mounted attempt/question/file scope only; never persist history or let it cross attempts, users, files, or read-only submission views.

- Reuse `ActionIcon` from `@cognelo/activity-ui` and the shared [action-button rules](../../../docs/ACTION_BUTTONS.md); keep localized labels and action semantics, without plugin-local SVG/emoji substitutes.

- [Answer exports](../../../docs/ANSWER_EXPORTS.md) are read-only plugin projections: Exports display submitted HTML/CSS/JavaScript as escaped source and optionally include stored test results. They never execute student files or invoke the runner.

- `expiredAttemptInput` must reconstruct final input from saved server state. Never accept a fresh learner request body after expiry; the host checks again after body upload. See [deadline enforcement](docs/REFERENCE.md#deadline-finalization).

- Reconstruct learner bundles from trusted activity configuration for ordinary, Test, preview, and reopened drafts. Preserve file identity/path/language/order and locked text; use only editable submitted text. Regrading uses the original trusted config for file constraints and preserves the original submitted bundle. Reject exhausted attempts before execution and operationally invalid results before creating a core attempt.

- Test review uses the host comment/grade form around the retained-file inspector. Manual review must not execute submitted HTML/JavaScript or call the runner; see [Test teacher review](../../../docs/TEST_COMPOUND_ACTIVITY_IMPLEMENTATION_PLAN.md#teacher-review-and-grading).

- Host review and shared editor/progress dialogs follow the [dialog header contract](../../../docs/DIALOGS.md); preserve learner files and non-dismissible running operations.

- Test review uses the host’s [atomic Save all workflow](../../../docs/TEST_COMPOUND_ACTIVITY_IMPLEMENTATION_PLAN.md#teacher-review-and-grading). Keep question drafts when switching questions, retain warnings across students/submissions, and let the host recompute the total once. New rubric edits may explicitly clear an older item override; never execute answers during review.

- The shared [learner grading details](../../../docs/GRADEBOOK_IMPLEMENTATION_PLAN.md) display Test-child comments and plugin-declared student feedback under the parent release/content-access policy. Keep private result/configuration/analytics out of the public feedback envelope.

- Teacher report actions stay in the host-owned Activity actions menu across activity types; the context-sensitive Back link stays visible. Keep plugin permissions, eligibility, handlers and confirmation/reason flows unchanged. See [shared report actions](../../../docs/ACTION_BUTTONS.md#activity-report-actions).

- [Student course exports](docs/REFERENCE.md#student-course-exports) use an explicit learner projection. The separate `studentExport` projection prints accessible prompts, the already-cached expected-result image, the learner’s saved files and permitted public outcomes. It omits private grader messages and never invokes the screenshot or execution runner.

- Core owns previous-question/page aggregation for [Test authoring AI](../../../docs/TEST_COMPOUND_ACTIVITY_IMPLEMENTATION_PLAN.md#ai-authoring-context). Keep the private `aiAuthoringContext` projection read-only and explicitly select relevant authored blocks from the correct course/bank owner.
- The same projection supplies current saved evidence for [automatic learning targets](../../../docs/ACTIVITY_KNOWLEDGE_TARGETS.md). Core owns catalogue validation and the Concepts draft/save boundary.
