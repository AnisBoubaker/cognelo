# Data, Research, And Grading

Back to the [handbook index](README.md)

This chapter explains how to think about plugin data, especially if you care about analytics, educational research, or future grading workflows.

## Two Kinds Of Plugin Data

In practice, plugin data usually falls into two buckets:

1. low-volume configuration and metadata
2. high-volume operational or learner data

## `config` Vs `metadata`

Every bank activity, activity version, and course activity already has:

- `config`
- `metadata`

Use `config` for things that change how the activity behaves.

Examples:

- the prompt
- starter code
- allowed language
- number of attempts
- hint policy

Use `metadata` for things that describe the activity from an analysis or operational perspective.

Examples:

- research tags
- instrumentation enabled
- experiment condition
- cohort name
- analysis labels

Good rule:

- if a learner would experience the change directly, it is probably `config`
- if a researcher or administrator would use the value to group or analyze activities, it is probably `metadata`
- if the value is private, such as hidden tests or reference solutions, it belongs in plugin-owned tables rather than public `config`

A reference solution may be explicitly released through the [student solution contract](../ACTIVITY_SOLUTIONS.md): advertise `supportsSolution` and register a type-scoped `studentSolution.getSolution` server handler. Return only the intended Markdown/code, excluding hidden tests, rubric instructions, raw artifacts, and private validation metadata. Core checks the course switch, student enrollment/access, and summative grade release before invoking the handler; do not add reference source to ordinary learner config or grade reports to implement this feature.

## Plugin-Owned Tables

When data gets larger, more detailed, or more activity-specific, create plugin-owned tables through a plugin-local Prisma schema and client.

Examples:

- one row per attempt
- one row per submission
- one row per grading event
- one row per hint request
- one row per telemetry event

Parsons already uses this model with plugin-specific attempt tables.

Some plugins need both bank-owned and course-owned plugin tables. For example, a reusable bank activity may have private reference data, and assigning it to a course should copy that private data into course-owned plugin tables. Use server plugin hooks for that copy step so later bank edits do not mutate existing course activities.

This copy step is mandatory for bank-owned private data. Core copies only generic activity/version data. Plugin-owned tables must be copied by the plugin into course-owned rows keyed by the new course `activity.id`. When adding or changing plugin tables, include a manual verification path: author in a bank, publish, add to a course, and confirm the course activity has its own plugin-owned rows.

## Why Research-Friendly Design Matters

Cognelo already leans toward research-friendly activity architecture.

That is visible in the current codebase through:

- generic `metadata` fields
- seeded research-related metadata
- plugin-specific attempt/event storage in Parsons

If you design your plugin data carefully, you make future analysis much easier.

## A Practical Research Pattern

A good pattern is:

- store reusable labels and conditions on `BankActivity.metadata` or `ActivityVersion.metadata`
- copy labels into `Activity.metadata` when the course needs a local snapshot
- store event-level traces in plugin tables
- store rollup summaries in plugin tables or summary JSON fields

Example:

- `Activity.metadata.condition = "worked-example"`
- `PluginTracingQuizEvent` stores each learner action
- `PluginTracingQuizSubmission.resultSummary` stores the latest score or evaluation summary

## Current State Of Grading

Cognelo has a shared gradebook lifecycle for assigned summative activities. Core owns `GradebookItem`, `ActivityAttempt`, selected `Grade`, append-only `GradeEvent`, attempt/release policy, late penalties, overrides, and student visibility. A plugin submits or grades through core services and keeps its activity-specific submission/result data in plugin-owned tables.

Useful design rules:

- always link plugin submission/evaluation data to `activityId`, the learner, and the core attempt when one exists;
- keep raw attempts separate from selected/final grades;
- store structured score components and timestamps;
- keep private submissions, hidden tests, rubrics, and unrestricted feedback artifacts in plugin-owned tables;
- return only normalized grading/feedback results to core;
- version rubrics, prompts, schemas, and model evaluations rather than overwriting them.

Teacher actions are selected from activity capability metadata. Declare `supportsManualGrading` when the shared **Review and grade** workflow may override the final score, and declare `supportsRegrading` only when the server can reevaluate an existing submitted attempt against current grading rules. For long-running regrades, return `expectedVersions` with the attempt update timestamp and the current grade update timestamp (or null for an ungraded attempt). Core checks both under its publication lock. The UI omits unsupported actions rather than showing disabled placeholders. Aggregate analysis remains the separate **Class overview** action.

When a learner's released report needs plugin-owned evidence beyond core's sanitized score/feedback envelope, register `studentGradeReport.activityTypeKeys` and `studentGradeReport.getReport` on the server plugin. The generic student Grades route calls this handler only for final released rows. The handler must independently verify learner ownership and release state, return only bounded student-safe evidence, and exclude private tests, answers, prompts, credentials, and unrestricted evaluation artifacts. Programming Exercises use this boundary for submitted code and per-test outcomes while retaining hidden inputs and expected outputs privately. For a compound Test, `gradebookItemId` and `selectedAttemptId` identify the released parent, while `activityId` and optional `testItemId` identify the child. Validate the student’s parent attempt and the exact child membership before reading plugin evidence; a child has no independent gradebook item. Without `testItemId`, the standalone contract is unchanged. Core also includes `result.metadata.studentFeedback` in released Test details, using the same public envelope as standalone grading; never put private state, answer keys, or analytics in that envelope.

If a final grade has multiple independently completed components, register `gradeCompletion.activityTypeKeys` and the batch `gradeCompletion.getCompletions` handler. The host supplies scored rows grouped by activity; return `complete` or `partial` with completed/required component counts for every supplied participant. Use the activity's current private grading policy and normalized grading evidence, and treat an explicit teacher final-grade override as complete. Core separately identifies submitted rows with no grade. Either an ungraded or partial submitted row prevents release, while a learner with no submitted attempt never blocks it.

For compound Tests, core reruns every submitted manifest child against current authoring and reports per-child progress/outcomes. A plugin may register `compositeExecution.regrade` with the same result shape as `submit`, plus `actor` (authorized teacher) and existing child `feedback` and `previousConfig`; `user` remains the learner. The payload contains the original response. Reconcile changed question/choice identities only for evaluation and return the original answer fields so historical review remains accurate. Use it to append rerun evidence to an immutable submission, enforce artifact ownership, or preserve reviewed rubric components. Without it, core uses `compositeExecution.submit` on the saved response. Return null grading when automatic grading is incomplete; never invent a score or invoke AI implicitly. Core retains successful child results and audits their previous values, but recomputes the parent only after all children return grades. See [Test regrading](../TEST_COMPOUND_ACTIVITY_IMPLEMENTATION_PLAN.md#teacher-automatic-regrading).

## Required Teacher Review

For a nonblocking teacher signal, implement `evaluationFlags.activityTypeKeys/getFlags` instead. Core supplies the authorized latest submitted roster, including ungraded attempts, validates the bounded localized flag DTO and renders the common warning icon beside the grade. Keep detection and evidence private, exclude staged/history/foreign records, and never invoke AI or write academic records during reads. See [evaluation flags](../EVALUATION_FLAGS.md).

This adapter supplies automatic evidence only. Core independently owns source-bound teacher confirmation, clearing, manual flags and reset, with required reasons, optimistic concurrency and atomic research/audit records. Do not put human decisions into plugin feedback or erase them on reassessment; new submitted source starts fresh. Activities without an automatic detector still receive the core teacher-decision action.

A standalone grading handler may include `componentFeedback` with its grade result and expected attempt/grade versions. If a required review or explicit final grade blocks recomposition, core retains that component feedback without replacing the recorded total. Use the abort signal for runner work before publication.

When automatic evidence cannot determine a final grade, use the shared [required grading review contract](../GRADING_REVIEWS.md). Standalone submission accepts `reviewRequired`; a deferred grading result or composite result can return the same neutral request. Return no automatic grade for that result. Keep detailed evidence in your plugin and expose only a safe staff reason. Core supplies review state, grade/release blocking, shared notices and explicit final-score resolution. No separate activity type, plugin-owned gradebook scan or bespoke release flag is needed.

## Continuing A Submitted Attempt

Implement the explicit `ServerActivityPlugin.attemptContinuation` handler to restore saved learner state when a grader reopens the last submission. Use its supplied parameterized transaction interface for plugin-owned SQL so plugin restoration, core lifecycle, grades, and audit evidence commit together. Preserve immutable execution artifacts, return only student-safe response state for the core draft, and archive mutable completion data through the handler's audit result. Core reuses the same attempt number and start and applies current assignment policy. See [Submission continuation](../SUBMISSION_CONTINUATION.md) for the full contract and supported workflows.

## AI Feedback And AI-Assisted Grading

Component-specific actions may register `aiFeedback.additionalActions.list/evaluate`. Core owns scoped discovery, target revalidation and durable run publication; handlers retain unaffected rubric components through server-supplied `currentFeedback`. Explicit result policies can preserve final overrides, skip shared propagation and retain audited component feedback before a final grade exists. See [the grading-run contract](../AI_GRADING_RUNS.md#plugin-contract).

AI assessment uses an explicit core/plugin boundary:

- the activity definition declares `supportsAiFeedback` and, only if applicable, `supportsAiFeedbackGrading`;
- the server plugin registers `aiFeedback.evaluateAttempt`;
- the activity definition registers `aiFeedback.rendererKey`, and the server plugin registers `aiFeedback.teacherReview.getSubmission`, `createFeedbackDraft`, and `reviseFeedback` so teachers can inspect the plugin-specific answer, author feedback without AI, or edit generated feedback;
- course settings must enable automatic feedback and select an accessible assessment-feedback AI connection;
- the plugin must reject enabled but incomplete activity configuration;
- submission-triggered formative feedback runs from the learner's explicit plugin check/submit route only when the effective assignment policy is `formative_ai`; ordinary formative must neither invoke nor expose it;
- link every formative evaluation to the exact core attempt and plugin submission, return it with that attempt in learner history, and include it in the teacher's read-only attempt inspector;
- summative feedback/grading runs only from the teacher-triggered gradebook route, never from submission or a background job;
- core hides summative feedback until grade release.

The handler returns an immutable `feedbackRef`, `feedbackVersion`, `feedbackHash`, sanitized feedback, and optionally a normal plugin grading result. Feedback-only plugins must omit the grading result. If generated feedback affects the grade, core marks that released feedback as a separate challenge target; deterministic feedback such as MCQ explanations is not independently challengeable. The released final grade remains challengeable regardless of source.

Teacher review is a required capability whenever a plugin declares AI feedback. The detailed gradebook exposes the plugin form inside the common **Review and grade** surface for every submitted attempt, not only attempts with generated feedback, and whole-group review navigates all submitted learners. Current summative attempts use the editable feedback/regrade renderer; formative and historical attempts use the plugin's read-only manual-inspection renderer so inspection never calls a regrade endpoint. Both paths must resolve the exact attempt and show any generated feedback linked to it. The web renderer owns the plugin-specific answer and feedback or rubric form; the host owns the final-grade override. Set `aiFeedback.calculatedGradeOnly` when the plugin owns editable components and presents a read-only calculated final grade. `createFeedbackDraft` returns a valid plugin-owned draft; it may include the activity's configured rubric with initial editable scores even before automatic evaluation. `reviseFeedback` must whitelist editable fields and preserve stable rubric/question identities and grading policy. It returns validated feedback and may optionally return a `PluginGradingResult` when a plugin deliberately allows teacher rubric-score editing. Core stores pre-grade teacher feedback on the attempt and propagates it into a later grade; generated feedback takes precedence when a grading operation supplies it. It records `feedback_teacher_authored` for the first teacher save, `feedback_teacher_revised` for later edits, and previous/next audit snapshots. Optional rubric grade changes run through the ordinary gradebook regrade service, preserve deterministic components/configured weights, and record `feedback_teacher_grade_adjusted`. A teacher-edited final grade uses a separate audited override when the renderer allows it. A plugin with calculated-only review may return `resolveRequiredReview` alongside a complete grading result after an explicit teacher component decision. Core rechecks the displayed review revision and commits the resolution and grade together. Generated and teacher-authored released feedback can be separate challenge targets and remain editable after a challenge; revisions preserve and link the immutable challenged snapshot. Student product copy must describe feedback and grading without claiming that AI produced either result, and must omit empty narrative sections.

Implement the optional `teacherReview.calculateFinalGrade` to support restoring an individual final override from saved work. Use the supplied read transaction to check the current submission and authoritative shared components. Return complete feedback and a grading result, or `null` when restoration is unavailable. Preview and save both call this hook. Keep it read-only and use saved evidence without invoking the model or runner. Core handles permissions, pending reviews, attempt selection, late penalties, version checks and the audited write for this student.

Compound Test review reuses these same handlers and renderer. `PluginAiFeedbackTeacherReviewContext.testItemAttempt`, when present, identifies the authorized persisted child and supplies its saved state; `coreAttemptId` remains the parent Test. Never load the parent's standalone answer as that child's submission. Plugins retain responsibility for validating private execution ownership and reconstructing drafts; core owns item overrides, optimistic versions, child audit, and the transaction that recomputes a complete parent. See [Test teacher review](../TEST_COMPOUND_ACTIVITY_IMPLEMENTATION_PLAN.md#teacher-review-and-grading).

An activity plugin that declares `supportsAiFeedbackGrading` must also register `aiFeedback.batchGrading`. `getInstructions` returns the activity's current private grading instructions; `updateInstructions` changes only that course-owned setting after the teacher keeps the default-on persistence choice; and `isTemplateComplete` decides whether a submitted/graded attempt has enough plugin-specific rubric and comment content to count as already graded and guide another evaluation. The host lists only complete candidates, limits selection to three, excludes selected examples from the target batch, and revalidates same-course/same-activity ownership and completeness for every request. The evaluator receives `batchGuidance.instructions` plus sanitized submission/feedback pairs. Never add participant names, email, or other learner identity to those model artifacts. Snapshot effective instructions and example provenance privately for reproducibility, but omit internal attempt identifiers from the model prompt.

Store complete reproducibility artifacts privately in a plugin-owned evaluation table: the submission/config/rubric snapshot, provider and model, prompt/schema versions, raw response, parsed output, sanitized result, rubric and feedback hashes, latency, score components, and errors. Treat learner content as untrusted prompt input and use strict structured-output validation with bounded retries. Never put credentials, hidden tests, complete submissions, unrestricted prompts, or raw responses into the normalized core research stream or student DTOs.

Core `AiFeedbackResearchEvent` records bounded append-only lifecycle envelopes across plugins. Use the shared recorder for request/completion/failure and include stable identifiers, trigger kind, assessment mode, versions/hashes, contribution, and bounded metadata. Release, view, teacher revision, Test parent recomputation, and challenge events are recorded by core. The manager research route pseudonymizes participant, user, actor, and attempt identifiers by default; production research still requires approved consent filtering and retention/anonymization policy.

## Example Metadata Schema

```ts
metadataSchema: z.object({
  researchTags: z.array(z.string()).default([]),
  instrumented: z.boolean().default(false),
  cohort: z.string().optional(),
  condition: z.enum(["control", "hinted", "worked-example"]).optional()
})
```

## Example Plugin Table

```prisma
model PluginTracingQuizSubmission {
  id           String   @id @default(cuid())
  activityId   String
  userId       String
  answer       String
  resultSummary Json    @default("{}")
  createdAt    DateTime @default(now())
  updatedAt    DateTime @updatedAt

  activity Activity @relation(fields: [activityId], references: [id], onDelete: Cascade)
  user     User     @relation(fields: [userId], references: [id], onDelete: Cascade)
}
```

## Beginner Tip

When in doubt, start simpler:

- put stable analysis labels in `metadata`
- only add plugin tables when you truly need per-attempt or per-event storage

You can always add richer persistence later, but cleaning up a messy data model is harder.

Previous: [Build Your First Plugin](05-build-your-first-plugin.md)

Next: [Checklist And Reference](06-checklist-and-reference.md)

## Submitted answer exports

Declare `grading.supportsAnswerExport` and register the matching server `submissionExport.activityTypeKeys` / `getContent` handler to participate in [PDF/ZIP exports](../ANSWER_EXPORTS.md). The host supplies an authorized submitted attempt, its exact plugin reference or Test-child state, prompt/grading options, and localized document labels. Return typed Markdown/code/table blocks, and optional prompt-PDF bytes for activity-owned assignment documents. Read your own retained records; do not run graders, generate feedback, initialize state, or substitute a reference solution for missing work. Respect both switches, whitelist displayable feedback, and leave raw prompts/provider/provenance data private. The host handles selection, filenames, PDF rendering, optional ZIP packaging, and access control.

[Student course exports](../STUDENT_COURSE_EXPORTS.md) require a separate explicit `studentExport.activityTypeKeys` / `getContent` registration. An `attempt: null` input requests only the accessible public prompt; otherwise it identifies the learner's exact saved submission and permitted grading/AI-feedback scope. Respect the abort signal and use read-only, ownership-checked private readers. Never return answer keys, reference code, private tests/diagnostics or unreleased feedback; do not reuse a teacher projection without a deliberate safe student branch. The host never falls back to `submissionExport`. Optional `files` carry original visible provided files alongside the PDFs; the host revalidates projections before delivery.

[Individual grading PDFs](../ANSWER_EXPORTS.md#individual-grading-reports) use `grading.supportsGradingReport` and `gradingReportExport.getContent`. Core resolves an authorized teacher selection or the learner’s own released grade and supplies their exact attempt, saved feedback, and grade scale. Return a compact summary and ordered detail sections drawn from the same submission. The renderer starts the details on page two. Keep private execution transcripts, model artifacts and grading directives out of the projection.


For guided Test assessment, `batchGuidance.instructions` is optional: the host sends matching reviewed question examples and leaves instructions to the owning activity. Use the saved effective question policy when that field is absent. Implement `isTemplateComplete` against sanitized feedback and keep learner identity out of model templates. Assessment instructions should be placed in the system prompt using core’s `assessmentInstructionPrompt` so examples/reference details cannot override the teacher’s policy. See [compound Test examples](../TEST_COMPOUND_ACTIVITY_IMPLEMENTATION_PLAN.md#guided-ai-grading-examples).

## Deferred AI grading publication

An `automaticGrading.stagedTests` adapter can run a deterministic suite on a frozen individual or shared team submission. `prepare` returns an opaque payload without publishing grades or reports and receives the cancellation signal and live case reporter. `publish` verifies the source/configuration versions, writes private reports through the host transaction and returns one result per submitted member. Core stages the whole unit, verifies target/grade revisions, and applies the batch Keep/Discard or single-discard rule. A staged test provider may return an exact review revision and reason for a successful assisted rerun. Core can prepare other selected components against that recovery and resolves the matching attempt review in the commit transaction. Other review gates still apply. See [homework test grading](../AI_GRADING_RUNS.md#programming-homework-test-grading). A provider may also implement `prepareManualReview` for teacher case decisions. This read-only step validates the displayed plan and prepares an opaque payload without running code. Core publishes it through the same authorized hand-in transaction and audits the decision. The provider can retain incomplete decisions privately while deferring the Tests score.

Set `automaticGrading.sharedRubricComponentId` to an eligible component ID when its rubric assesses the whole frozen team hand-in. Mark that option with `sharedSubmission` so the guide excludes that hand-in if a teammate supplies an example. Core groups the authorized current submissions and passes a request-local `sharedRubricCache` to member evaluations. The plugin validates the exact frozen source and rubric policy before reusing a prepared result. Supply the original shared revision so the shared grading service can reject competing changes. Core stages the complete unit, invokes `sharedGrading.synchronize` once at publication, and persists its published revision with every member's composed feedback in the same transaction.

`automaticGrading.list` can declare saved-configuration-dependent options over the host’s authorized submitted attempts. The shared menu shows one action and only asks the teacher to choose when several options are available. A plugin may use the existing `regrade` and `ai` handlers or implement `automaticGrading.evaluate` for selected `component` IDs. Core rechecks each target’s selected IDs and stages the plugin result using the ordinary grading run. Preserve compatible unselected results and use the existing grade-publication and override semantics.

Cancellable teacher grading requires `aiFeedback.publishEvaluation` and support for `deferPublication: true` on evaluation. Persist private artifacts as `staged`, excluded from normal history/report fallback queries. Publish only the exact feedback/activity/attempt identity through the host's neutral transaction executor. The core run commits publication together with grades and feedback; discarded or failed stages remain private audit evidence. See [AI grading runs](../AI_GRADING_RUNS.md).

## Bulk authoring of AI grading instructions

A type with `grading.supportsAiFeedbackGrading` may expose `ServerActivityPlugin.aiGradingInstructions` with an explicit activity-type allowlist, `getInstructions`, and `replaceInstructions`. These handlers operate on a course or bank activity without needing a student submission and receive only the actor and a neutral SQL transaction. Core resolves eligible current Test children, checks manager permissions and a loaded revision, and invokes all replacements atomically. The plugin must merge only its existing instruction field, preserve every other private setting, and retain private audit where applicable. See [Test bulk instructions](../TEST_COMPOUND_ACTIVITY_IMPLEMENTATION_PLAN.md#bulk-ai-grading-instructions).

## Shared grading components

`ServerActivityPlugin.sharedGrading.synchronize` may persist a plugin-owned common component using the supplied neutral transaction, then return current related attempt IDs, opaque component data and revision/policy hashes. `mergeFeedback` merges only that component into each existing individual feedback object and returns its grading result. Core validates same course/activity/section, latest submitted summative work and scope, retains individual final overrides, and audits propagation in the same transaction. Never return unrelated learners or replace their individual answers/scores. Stage all shared effects until publication. For ordinary batch propagation, commit prepared individuals before sharing components. A shared-rubric unit writes its canonical component and member feedback in one transaction.

`aiFeedback.batchGrading.getTemplateSubmission` optionally supplies bounded model evidence separately from a lazy teacher-review projection. Evaluators must allowlist model fields and omit participant/account identities, private control metadata and storage paths. `createFeedbackDraft` may return `reviewEnabled: false` to retain the registered manual review UI for activities whose optional rubric policy is disabled. Learner grade projections reserve and omit `private`-prefixed keys.

Activity-owned class mutations use `reports.activityActions`, separate from download-only `gradebookActions`. Preview only the host-authorized roster, require a count/reason confirmation and revision, and atomically write the mutation plus UUID receipt. Never accept raw target/user lists from clients or invoke models inside the transaction. See [the class action contract](../ACTIVITY_LOGS.md#confirmed-activity-wide-operations).

## Private evidence for authoring AI

`ServerActivityPlugin.aiAuthoringContext` declares supported activity type keys and a read-only `getContent({scope, activity})` handler returning `ActivitySolutionContent` blocks. Project the relevant prompt/scaffold and reference solution from the owning plugin's course or bank storage. Core Test code aggregates only preceding authored elements and owns page relationships and manager authorization. The shared AI transport supplies that context to contained activity authoring calls. See [the Test contract](../TEST_COMPOUND_ACTIVITY_IMPLEMENTATION_PLAN.md#ai-authoring-context).

The shared Concepts action also uses this projection for [automatic learning targets](../ACTIVITY_KNOWLEDGE_TARGETS.md) from the current saved activity. Keep it independent of learner solution-release policy and free of mutations or attempt creation. Core validates catalogue matches and the browser reviews the draft before saving.
