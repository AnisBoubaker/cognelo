# Test Compound Activity Implementation Plan

This document defines the implementation direction for the core **Test** activity. It is a living implementation artifact and must be updated when the persistence model, activity-provider contract, authoring workflow, execution contract, grading behavior, or rollout order changes.

## Objective

A Test is a core-owned compound activity whose pages can contain plugin-backed questions and explanatory materials.

It must:

- behave as one assignable activity in course content;
- always be summative;
- create one group assignment and one gradebook entry;
- contain ordered, independently authored activities and material elements grouped into pages;
- accept activities copied from an activity bank;
- accept new activities created only inside the Test;
- support reusable, versioned Tests authored directly in activity banks or published from a course;
- preserve each child activity's normal plugin configuration and grading behavior;
- expose one student attempt, one submission, and one released grade;
- retain a per-item result breakdown for teacher review and audit.

## Non-Goals

The implementation does not include:

- direct references to mutable standalone course activities;
- independently assigned or independently released Test items;
- nested Tests;
- collaborative/group submissions;
- support for every activity plugin on day one.

## Core Design Decision

Use the composite pattern with a core-backed Test shell:

```text
Core Test Activity
└── Test
    ├── TestItem → plugin Activity
    ├── TestItem → plugin Activity
    └── TestItem → plugin Activity
```

The outer Test is a genuine course `Activity` whose activity type is owned by core rather than an installable plugin. This lets the existing platform continue to use:

- `CourseGroupActivity` for assignment;
- the shared course activity assignment settings policy;
- `CourseContentItem` for content-tree placement;
- `GradebookItem` for the single Test gradebook entry;
- `ActivityAttempt` for the parent Test sitting;
- the existing attempt-limit, availability, late-policy, grade-selection, and release services.

The child activities are normal course-local `Activity` rows backed by their ordinary plugins. They are contained by `TestItem` and are not independently assigned.

A reusable Test uses the same ownership pattern in an activity bank:

```text
BankActivity (core Test shell)
└── BankTest
    ├── BankTestItem → owned plugin BankActivity
    ├── BankTestItem → owned plugin BankActivity
    └── BankTestItem → owned plugin BankActivity
```

The contained bank activities are private composition children rather than top-level bank entries. Copying an existing bank activity into a bank Test immediately creates an independent owned copy and invokes the normal bank-duplication hook. The Test therefore remains intact when the original source activity is edited or deleted.

## Activity Provider Model

Activity definitions can be provided by either:

```ts
type ActivityProvider =
  | { kind: "core"; key: string }
  | { kind: "plugin"; key: string };
```

Core-backed activities:

- participate in the shared activity registry;
- do not have an `ActivityPluginInstallation`;
- cannot be activated/deactivated through plugin administration;
- are not dispatched through plugin routes;
- use core services and core web renderers;
- may still use the generic `Activity`, assignment, content, attempt, and gradebook infrastructure.

The first core definition is `test`. It remains disabled in the generic activity-type list, but Phase 2 exposes a dedicated core Test action in the course picker. This keeps Test creation out of plugin installation/activation while allowing the authoring surface to evolve before student runtime is enabled.

`ActivityType` records explicitly persist `providerKind` and `providerKey`. Existing activity types migrate to `providerKind = plugin`, with `providerKey` populated from existing plugin metadata where available.

## Persistence Model

### Exam pages and materials

The optional `settings.layout` is an ordered list of question references, embedded material elements and page breaks. Only questions have `TestItem` rows, points, saved responses and grades. The same representation lives in bank drafts, published bank versions, course drafts and attempt revisions. Copies remap source question IDs to the new children and retain material content and immutable file references. A legacy Test without a layout opens with one question per page. The change uses the existing JSON settings columns and requires no database migration.

### Existing `Activity`

The Test shell stores generic activity fields:

- title;
- student instructions/description;
- lifecycle;
- course ownership;
- content placement;
- creator and timestamps.

Each child is also an `Activity`, preserving:

- activity type and plugin ownership;
- bank/version provenance;
- generic configuration and metadata;
- plugin-owned course data copied through lifecycle hooks.

### `Test`

One row per Test shell:

```text
id
courseId
activityId          unique; outer core Test Activity
settings            JSON for bounded Test-wide settings
createdAt
updatedAt
```

The normalized row distinguishes Test orchestration state from the generic Activity config. Settings may initially contain time limit, navigation mode, resume policy, and item-order behavior, but composition must never be stored as an array of IDs in JSON.

### `TestItem`

One row per contained activity:

```text
id
testId
activityId          unique; one Test owns the child
position
pointsPossible
isRequired
metadata
createdAt
updatedAt
```

Invariants:

- the Test shell and child activity belong to the same course;
- a child activity belongs to exactly one Test;
- the Test shell cannot be its own child;
- a Test cannot contain another Test;
- authoring accepts enabled plugin activities; publishing/assignment must require `supportsCompositeExecution` once the runtime contract is enabled;
- positions are non-negative and normalized by the service after reorder operations;
- points are positive;
- child activities do not have independent group assignments or content placements.

Cross-row invariants are enforced in the core Test service and covered by service tests.

### Reusable bank Tests

`BankTest` and `BankTestItem` mirror the mutable course Test graph with a core Test `BankActivity` shell and independently owned child `BankActivity` rows. `BankTestVersion` is anchored one-to-one to the shell `ActivityVersion`; ordered `BankTestVersionItem` rows freeze Test settings, points, required status, item metadata, and the exact child `ActivityVersion` selected for that publication.

Contained bank activities never appear as standalone bank rows and cannot be moved between folders or deleted outside their owning Test. Removing an item from the mutable composition archives its owned child while retaining it for older published Test versions; the next publication omits it. Moving a bank Test moves its complete owned graph. Deleting the whole Test deletes every active or archived owned child, invokes each plugin's normal bank-deletion hook, and leaves course copies intact through the existing nullable provenance relations.

### `TestItemAttempt`

Added in Phase 4:

```text
id
parentAttemptId     parent Test ActivityAttempt
testItemId
activityId
lifecycle
rawScore
rawMaxScore
normalizedScore
normalizedMaxScore
pluginAttemptRef
result
feedback
activityConfigFingerprint
startedAt
submittedAt
gradedAt
createdAt
updatedAt
```

There is one item-attempt row per Test item per parent Test attempt. Child results never create independent gradebook grades.

## Activity Ownership and Copy Semantics

### Add from bank

Adding a bank activity to a Test creates a course-local activity copy using the existing bank-version copy path. It must:

- preserve `bankActivityId` and `activityVersionId` provenance;
- copy generic activity configuration;
- invoke the owning plugin's `onCourseActivityCreatedFromBankVersion` hook;
- compensate by deleting the child and `TestItem` if plugin-owned copying fails;
- omit top-level course content placement.

The Test never points directly at a mutable bank activity.

The same rule applies while authoring a reusable bank Test. An activity selected from any writable or readable same-subject bank is copied into a new child `BankActivity` owned by the Test. Generic data and media references are copied by core; private plugin data is copied through `onBankActivityDuplicated`.

### Add a reusable Test to a course

Adding a published bank Test deep-copies the selected shell version and its `BankTestVersionItem` composition into one course Test shell plus owned course child activities. Each course child retains provenance to the Test-owned bank child/version and invokes `onCourseActivityCreatedFromBankVersion`, so private reference solutions and tests remain independent after import. The course Test shell retains the bank Test shell/version provenance needed by the synchronization lifecycle.

Publishing an existing course Test into a bank performs the inverse deep copy. Core creates and publishes the independent generic bank graph, every child then invokes `onCourseActivityPublishedToBank` against its resulting version, and only after all hooks succeed are the course shell and children linked to those bank versions. Any private-data failure removes the partial bank graph and leaves the course Test untouched.

### Create inside Test

The teacher chooses an enabled activity type and authors it using the normal plugin editor. The created course Activity is attached to a `TestItem` and excluded from top-level course activity and assignment pickers.

### Existing standalone course activities

The initial version does not link an existing standalone activity directly. A future "Copy into Test" action may clone it. This prevents edits to a standalone assignment from silently changing a summative Test.

### Delete

Deleting a Test must transactionally:

1. remove or archive Test attempts according to gradebook deletion policy;
2. invoke course-activity deletion hooks for each child plugin activity once such a hook exists;
3. delete child activities and Test items;
4. delete the Test shell, assignments, content placements, and gradebook data through existing relations.

A generic `onCourseActivityDeleted` plugin hook should be added before plugins with private course tables can be safely used as Test children.

## Assignment and Content Behavior

Only the outer Test Activity is assignable.

Assignment behavior:

- assessment mode is always `summative`;
- availability and due dates belong to the Test assignment;
- the Test authoring time limit is a reusable default only: creating, duplicating, or importing the course Test copies it once into the course activity's General assignment settings;
- the copied course limit can then be disabled or changed independently and can have per-group replace/disable overrides; later Test-authoring edits do not update it;
- a new parent attempt records its initial effective assignment limit; active parents resolve live limits capped by the effective Until date, and submission records final duration/Until separately while preserving the original manifest;
- attempt limits and grade strategy belong to the Test gradebook item;
- **Assign to all** materializes one Test assignment per current group, while later groups remain unassigned;
- per-group settings use explicit overrides of the General Test policy;
- one content-tree row represents the Test;
- Test items never appear as sibling course-content rows.

The assignment service must reject a child Activity ID when called outside its containing Test.

## Embedded Activity Execution Contract

The main cross-cutting work is allowing a plugin activity to execute without its own `CourseGroupActivity` and `GradebookItem`.

Introduce a shared execution context:

```ts
type ActivityExecutionContext =
  | {
      kind: "standalone";
      groupActivityId: string;
      activityAttemptId: string;
    }
  | {
      kind: "test_item";
      parentAttemptId: string;
      testItemId: string;
      testItemAttemptId: string | null;
    };
```

Activity definitions declare a capability such as:

```ts
supportsCompositeExecution?: boolean;
```

The authoring picker remains the shared, provider-neutral activity picker and may show any enabled current or future plugin activity. This is intentional: teachers can compose a Test before every child plugin has implemented student execution. Assignment/start validation must clearly identify children that do not yet declare `supportsCompositeExecution`.

Plugin UI should receive a host adapter rather than hardcode standalone submission routes. The adapter supplies operations such as load, start, save, submit, and obtain grading result. The existing standalone adapter continues using assigned-activity routes; the Test adapter writes a `TestItemAttempt` under the parent attempt.

Inside a Test, child student renderers receive only the state-loading and autosave portion of that host. They must not display or invoke an individual activity submission. The final **Submit for grading** confirmation submits every child from its saved state through the registered server adapters, persists each item result, and only then finalizes the parent attempt.

Test **Activity settings → General** includes **Disable runner execution on submission**, enabled by default for new and existing Tests. With it enabled, manual submission and deadline finalization use each runner-backed plugin's deferred-submission handler to validate and preserve its answer without running a sandbox or queuing a background job. Those children remain submitted and ungraded; non-runner children grade normally. The Test remains submitted until all required grading is complete. Teachers can use **Rerun automatic grading** for one learner or all students later; this runs every child, including previously graded non-runner questions, under the existing regrade rules. Turning the switch off restores immediate runner grading. This is a course-wide Test setting, not a section/student override; changing it uses the standard live-settings confirmation. Existing answers and standalone activity submission behavior remain unchanged.

MCQ is the first integration because its grading is deterministic and it has no plugin-owned submission tables. Other plugins opt in one at a time.

The extension points are deliberately split by responsibility:

- activity definitions advertise `supportsCompositeExecution`;
- server plugins register a composite submission handler by activity type key;
- the web application registers an embedded student renderer by activity type key;
- core stores generic item state, scores, feedback, plugin references, and fingerprints without importing plugin-specific schemas.

Composite submission/regrading results may include `pluginAttemptRef` independently of `gradingResult`. Plugins with private submission evidence must return it even when grading is pending; core persists it on initial submission and regrading, auditing changes during regrading. Legacy-state interpretation belongs to the owning plugin, not core.

Adding a future activity plugin to Tests therefore requires capability declaration and server/web adapters, not a new Test table, Test route family, or plugin-key branch in core orchestration.

## Attempt Lifecycle

Teacher [submission continuation](SUBMISSION_CONTINUATION.md) reopens the latest completed parent and all child response states atomically. Original start times, composition, and manifest remain unchanged; current assignment settings and exceptions determine the resumed deadline. Prior child grading evidence is audited before clearing current scores/feedback and the submission claim. This explicit continuation permits returning to this sitting even for a no-resume Test.

One parent `ActivityAttempt` represents one Test sitting.

Suggested lifecycle:

1. Student starts the Test.
2. Core creates the parent attempt with runtime handler `core:test`.
3. Core snapshots ordered Test items, points, titles, activity config fingerprints, and presentation settings into the attempt manifest.
4. Entering an item creates or resumes its `TestItemAttempt`.
5. Plugin submission produces an ordinary `ActivityGradingResult` for that item.
6. Child state is autosaved while the student works; no child has an individual submission action.
7. Final Test submission dispatches all saved child states, stores auto-graded results (or marks manual items for grading), and prevents further student edits.
8. When all required item results are available, core aggregates them and records one parent grading result.

Test-level rules apply to the entire sitting:

- availability;
- due date and lateness;
- time limit;
- attempt count;
- resume policy;
- grade release;
- feedback release.

Children do not apply independent availability or attempt-limit rules.

Standalone activities may persist unfinished state in core `ActivityResponseDraft` rows, but Tests deliberately do not use that path. Test children continue to serialize autosaves through the parent runtime into `TestItemAttempt`, preserving timer, no-resume, finalization, and trailing-save guarantees. Navigation remounts the embedded renderer at the selected `TestItem` boundary, ensuring transient component/editor state cannot be displayed or autosaved for a sibling item.

The current `ActivityAttempt.pluginKey` name is too narrow for a core runtime. The long-term field should be `runtimeHandlerKey`, with values such as `plugin:mcq` and `core:test`. A compatibility migration can retain existing values while the service contract changes.

## Grading

Each item has `pointsPossible`, defaulting to equal points.

Teachers continue to enter item points. Course and reusable-bank Test editors display each item's calculated weight beside its title, and learners see the same weight on the exercise and final answer-review screens: `pointsPossible / sum(item pointsPossible)`, formatted as a localized percentage with up to two decimal places. This is the exercise's share of the Test, never the learner's earned grade. Active views recalculate from the current composition; submitted views use the final revision. Stored points and grading calculations remain unchanged.

For each completed item:

```text
item points earned = (plugin raw score / plugin raw max) × TestItem.pointsPossible
```

The parent raw result is:

```text
rawScore    = sum(item points earned)
rawMaxScore = sum(TestItem.pointsPossible)
```

The existing gradebook service then normalizes the parent result to the configured Test gradebook scale and applies late policy and grade-selection strategy.

The parent grading result stores a structured item breakdown for:

- teacher review;
- manual grading;
- regrading;
- feedback rendering;
- analytics and audit.

Manual-grading behavior:

- submitted manual items make the parent Test "needs grading";
- grading or regrading an item recomputes the parent result;
- a teacher may override the final parent grade through the normal gradebook override flow;
- item feedback remains hidden until the parent Test gradebook item is released.

### Teacher review and grading

Plugins can return a neutral [required grading review](GRADING_REVIEWS.md) for a submitted child. The host displays its reason and evidence, blocks automatic child/parent grading and release, and resolves that child only when the teacher explicitly enters its final score. A Test-total override acknowledges all pending reviews with the loaded review revision. Rubric/narrative changes alone do not resolve a required review.

**Review and grade** opens one submitted Test with the same numbered activity navigation as the learner workspace. Selecting a child loads its review on demand. Programming Exercises and MCQ reuse their standalone feedback renderers and `aiFeedback.teacherReview` handlers; other types retain their answer inspector with comments and a final item score. **Review and grade all** uses this same dialog with student navigation. The legacy manual-grading page links to it too.

Programming children expose Summary, Strengths, Improvements, criterion comments and scores, the calculated component breakdown, and the final item grade. One **Save all** action persists every changed question, the overall comment, and any explicit Test-total override together. Question drafts stay in memory while moving between numbered questions in the same submission. Changing student or submission, closing, leaving the page, or rerunning grading still warns about unsaved changes; saving blocks those navigation actions. Older submissions remain read-only.

Rubric-score edits immediately update the question score and the calculated Test total, scaled to the assignment points. An older saved item override returns to rubric calculation when its rubric scores are edited; an explicitly edited final question score in the current draft still wins. Editing a question score also replaces an older saved Test-total override by default. A teacher who deliberately enables the current draft’s **Override the calculated Test total** option can retain an independent total, with an explicit explanatory label. Saving unchanged total fields never creates an override. Narrative-only saves preserve score/source/grading timestamps. Missing question grades keep the calculated total pending rather than counting as zero. The saved grade continues to use course grade-selection, exception, and late-penalty rules; the draft total displays the weighted question calculation.

`GET/PATCH /api/courses/:courseId/gradebook/attempts/:attemptId/test-items/:testItemId/review` rechecks course/section grading scope, the exact parent and frozen manifest child, and the latest submitted attempt. Plugins receive an optional, host-authorized `testItemAttempt` context rather than treating the parent as a standalone submission. Reads never execute code or call a model. Saved programming responses can be reviewed without an execution artifact; existing references still require exact learner/activity/source ownership validation.

Each save carries the child update time and a hash of its loaded feedback or rubric draft. Stale edits, reopened work, and active automatic regrading fail without overwriting the review. Child feedback/score, actor-attributed `CourseAuditEvent`, feedback research revision, and parent grade recomputation share one transaction. A reviewed child can remain saved while other children await grading; the host does not manufacture their grades. Existing plugin evaluation artifacts, answers, timing, submitted point weights, and release state stay fixed. AI results started before a teacher edit also check the original child version before attaching feedback. Challenges keep their immutable snapshot and receive linked review provenance.

`GET /api/courses/:courseId/gradebook/attempts/:attemptId/test-review` includes the parent version, current grade version/source, overall comment, and read-only state. Its `PATCH` accepts up to 100 distinct changed-question reviews plus an optional calculated/manual total and overall comment. The shared contract requires loaded parent, grade, and per-question versions/hashes. Core locks the parent, rechecks authorization/latest-submission/concurrent-grading state, saves all question reviews and audit in one serializable transaction, and recomputes the parent once. Any stale or invalid question rolls back the entire batch. The response returns fresh baselines for changed questions, keeping the selected question and its content mounted after saving. No runner or AI is invoked. Partial question grading can be saved while the Test remains ungraded; replacing an existing total override with an incomplete calculated total is rejected.

Overall comments live in the Test attempt metadata (`testReviewFeedbackText`) and are projected into its selected/overridden grade with an audit record. They survive later recalculation and can be edited without creating a total override. The single-question GET/PATCH endpoint remains available for existing integrations, preserving its default override semantics; `useRubricScore` explicitly clears a prior item override when a valid rubric score revision accompanies it.

Regression coverage is in `test-manual-feedback.spec.ts` (including cross-question draft retention and warnings when changing students), the API-only `test-review-save-all.spec.ts`, the broader activity workflow, and core/plugin/draft-state unit tests. The base manual-review workflow has no separate migration; required-review state uses the shared migration linked above.

### Atomic AI grading

AI evaluation stages all applicable questions before publishing a student's Test. New grades and feedback are committed with the parent total in one transaction; any failed or cancelled question leaves the whole copy unchanged. Class runs show named completed/not-graded lists and let the teacher keep completed copies or discard all prepared results after cancellation/interruption, including reload recovery. See [AI grading runs](AI_GRADING_RUNS.md) for state, plugin publication, concurrency and migration details.

### Guided AI grading examples

Whole-class AI grading offers up to three graded Test submissions as examples, without Test-level instructions. Each question retains its own saved instructions, promoted to the model system prompt as the authoritative assessment policy. The selected Tests are excluded from batch targets. The dialog shows how many questions have complete feedback available for use as examples.

Core revalidates every selected parent and uses only compatible, complete question feedback through the owning plugin's batch/teacher-review contracts. Matching uses stable question/activity/type identities and frozen prompt/configuration, so shuffled order cannot cross-wire answers and changed questions cannot borrow incompatible examples. Partial coverage is allowed and visible; questions without a matching example are assessed normally. Invalid, foreign, ungraded, duplicate, self-selected, or entirely unusable examples fail before target evaluation. No learner identity is passed as model metadata. The grading-run endpoints reject separate Test-level instruction values or overrides; child guidance contains only examples. The main editor’s bulk action updates the child fields directly.

Coverage: `test-coding-ai-grading.spec.ts` verifies real API/UI selection, excluded examples, matching source and policy per question, absence of global instruction controls/writes, legacy evidence, rubric-only grading, and unchanged submissions with a local model stand-in. `guided-ai-grading.spec.ts` retains standalone instruction editing and the three-example cap. Core tests cover scope, order, completeness, and content compatibility.

### Teacher automatic regrading

**Rerun automatic grading** reevaluates every child in the selected submitted/graded attempt's frozen manifest against current child authoring, then recalculates the weighted Test total. It does not add questions created after submission or change the attempt's original points, answers, start, submission time, or grade-release state. The learner owns execution evidence; the requesting teacher owns the grading audit. **Rerun automatic grading for all** applies the identical batch to each selected student submission in the report's section scope.

Core claims the parent under the Test-authoring and attempt locks, rejects an active concurrent submission/regrade, and checks optimistic attempt/child versions before saving. Each child rerun appends a `test_item_regraded` course audit with the previous result, feedback, and score. Successful children survive later failures. Missing automatic grades and runner failures are reported per exercise; remaining exercises and students still run. An incomplete batch leaves the previous parent total unchanged and identifies the work requiring review, rather than aggregating a mixture of old and new scores. A later explicit retry reruns all children again.

Plugins may register `compositeExecution.regrade` to retain immutable submission references and use their ordinary append-only rerun artifacts. Otherwise core invokes the existing composite submit handler from the saved learner response. Programming Exercises rerun current hidden tests on the original execution, reuse reviewed rubric feedback and current component weights, and never request AI. Recovered responses without an execution first use ordinary composite submission. MCQ and Parsons reconcile changed authoring only for evaluation and retain the original answer state and response-config snapshot; Web Design writes fresh runner evidence without changing the saved files. Existing teacher feedback is retained.

The regrade POST remains JSON-compatible and streams NDJSON when the caller accepts `application/x-ndjson`. Progress events contain completed/total steps and the current activity title; the final step calculates the parent total. A terminal result includes per-child outcomes. The shared blocking progress dialog consumes these events for individual actions, review dialogs, and the whole-class batch, combining child progress with completed students. Heartbeats keep long runner operations active; cancellation of the response reader does not cancel grading persistence. An interrupted stream is reported as an error and is never retried automatically. Authentication, section scope, CSRF, and release gates remain unchanged.

AI feedback and manual child grading call the separate aggregate-only operation, so saving those grades cannot rerun deterministic tests or overwrite their freshly calculated rubric grades. Regression coverage is in `tests/e2e/test-regrading.spec.ts` and the core, plugin, HTTP-stream, and browser-client unit suites.

## Authoring UX

Course and reusable-bank editors use [shared authoring sections](ACTIVITY_AUTHORING_UI.md) for assessment details and question/page composition, with the same save and composition operations.

The course content picker receives an explicit **Test** action separate from installable plugin activities.

The Test editor includes:

- title;
- student instructions using the shared Markdown-backed WYSIWYG editor;
- Test-level timing/navigation settings;
- ordered item list;
- Add activity from bank;
- Create activity;
- edit, duplicate, reorder, and remove item actions;
- points per item and calculated percentage of the Test total;
- teacher preview;
- save/discard and unsaved-change protection.

Opening an item uses its normal course activity editor with `testActivityId` identifying the parent Test. **Back to Test** preserves any report return context, allowing Test overview → Test editor → exercise editor → Test editor → the same overview/section, even after reloading the exercise editor. The child remains invisible in ordinary course activity lists.

### Material and page authoring

In a course Test or reusable bank Test, choose **Add activity → Material**, choose an enabled type, edit it, and select **Save material**. The material belongs to the Test composition. Teachers can place explanatory Markdown, an attachment, a web link or a public GitHub repository before or between questions. Materials carry no points, answer state, or required-answer controls.

New questions include a trailing page break. **New page** adds a break immediately after the selected element when one is missing. Remove the break to group successive elements on the same learner page. Up and Down move an element together with its trailing break. The final break remains editable and starts a new page only when content follows it. Randomization shuffles complete pages, keeping their explanatory material and questions together.

Both editors persist the ordered composition with `settings.layout` and send its previously loaded value as `expectedLayout` to catch concurrent changes. Newly opened legacy Tests display one question per page. File and text references follow the parent Test through copying and publication. See the [content plugin handbook](plugin-authoring/07-build-your-first-content-type-plugin.md#embedded-test-materials).

### AI authoring context

Core Test code supplies the preceding saved content whenever a contained activity invokes AI from its course or bank editor. The current activity keeps its normal plugin editor and generation routes. Core resolves ownership and the active authored layout, then includes the Test instructions, the current question number/page, earlier questions and earlier material elements in authored order. Each preceding element records its page and whether it shares the current question's page. Future and removed questions are excluded. Legacy layouts use one question per page. Authoring uses the teacher's composition order, independently of student page randomization.

The optional server-plugin `aiAuthoringContext.getContent` capability supplies explicit authored blocks for each earlier question. Programming Exercises contributes public scaffolds plus saved private reference files, reconstructing completed blank functions from teacher answers. MCQ contributes its authored question/answer-key source; Parsons contributes its prompt and correct code; Web Design contributes prompt, starter and reference files; Programming Homework contributes its teacher solution files. Core obtains material content through the existing portable Test-material projection. Core owns aggregation and page interpretation, and plugins own their private storage and selection of relevant content.

An authorized course/bank activity route opens a lazy request scope. The shared AI transport adds the resulting private context to every model call in that authoring action, including correction retries, rubric/test generation and knowledge suggestions. A single action shares a consistent loaded context; the next action reads the newly saved composition and previous solutions. The current request retains its unsaved current-activity draft. Core also opens the corresponding scope for each contained child during reusable Test variation. Ordinary non-AI requests do not load reference content.

Model instructions preserve earlier names, signatures, types and file paths when the current task depends on them. Each generated activity remains self-contained: required earlier implementations/declarations are copied into its own solution, files or execution template under the existing output contract. Every question runs through its ordinary independent execution/test path. Teacher authoring authorization precedes aggregation. The context is server-side model evidence and is absent from activity responses, learner configuration and academic submissions. Gradebook-only and learner dispatch use their existing AI paths. This change requires no migration or environment variable.

`test-ai-authoring-context.test.ts` verifies ordering, page relationships, private provider dispatch, bank ownership, permissions, lazy loading and concurrent request isolation. Programming Exercise provider tests cover named files and completed blanks. `tests/e2e/test-ai-authoring-context.spec.ts` captures actual model requests through course and bank activity APIs for dependent functions, page edits and changed reference solutions.

### Bulk AI grading instructions

Course and reusable-bank Test editors offer **Replace AI grading instructions** above the child list. The dialog lists eligible activities, preloads their instruction text when all values agree, and requires a nonblank replacement of at most 8,000 characters. Cancel discards the modal draft. Confirm replaces the existing instruction field on every active child whose definition declares `supportsAiFeedbackGrading` and whose server plugin exposes the `aiGradingInstructions` authoring handler. Feedback-only types, removed/archived children, unavailable plugins, and types without that field are excluded. Eligibility is based on capability, not whether AI grading is currently enabled; replacement never turns AI on or changes rubrics/weights.

Manager-only GET/PUT endpoints at the course or bank `.../activities/:testActivityId/test/ai-grading-instructions` path supply the eligible list and a revision hash. Core rechecks the composition and current instructions before applying all replacements in one transaction. A stale dialog fails without overwriting newer instructions. Course writes use the existing live-authoring confirmation, parent lock and actor audit while preserving partial submission records; private changes stay plugin-owned. Bank writes mark the Test and changed children as drafts and add an opaque child revision marker so the next publication creates a new composition version. Existing published rows are retained. No grade, attempt, response or model evaluation is created by the action.

Instructions remain separate per question: this is a one-time bulk replacement, not a parent-level policy or inheritance setting. Later child edits remain independent, and the batch AI grading dialog still uses each child's saved instructions. Programming Exercises implement the instruction-field handler for course and bank storage, merging only `privateConfig.aiFeedback.instructions`. Missing private rows can initialize that field without saving a solution or enabling grading. No migration or environment change is required.

Coverage: `test-ai-instructions.spec.ts` verifies course/bank replacement, cancellation, eligibility, omitted removed children, existing-setting preservation, reload persistence, permissions, stale revisions and bank republication; core tests cover capability/provider gating, manager authorization and the shared transaction.

Whole-Test duplication and course-to-bank publication deep-copy the owned child graph and therefore display the shared blocking, indeterminate progress dialog until the operation finishes.

## Student UX

The Test opens as one assigned activity. The shell provides:

- Test title and instructions;
- attempt/start confirmation;
- optional timer;
- progress and item navigation;
- each exercise's percentage of the Test total;
- all questions and materials on the selected page in teacher-defined order;
- save/resume state;
- a final answer-review screen followed by an explicit submission confirmation;
- read-only submitted state;
- released overall grade and permitted item feedback.

Released Tests also appear in the learner Grades tab with an expandable report for every exercise, including zero scores and exercises without a score when the teacher overrides the total. Details use the final submitted manifest and the selected attempt, or the latest submitted attempt for an overall override. Core projects only plugin-declared student feedback from the child result plus reviewed comments/assessment feedback; raw state, configuration, analytics and grading metadata are excluded. Programming Exercise reports independently authorize the released parent and exact child before returning saved code and safe test outcomes. Recovered code without execution evidence remains reviewable without running it. The assigned page reuses the same report. This read-time projection supports previously released Tests without altering grades or historical evidence. Parent release and activity-content closure still govern all child details.

A page break ends the current page. A trailing break is editable in the teacher view and never creates a blank page for a learner. A page can consist entirely of material. Free and sequential navigation act on pages. When randomization is enabled, complete pages are shuffled together so instructions stay with their questions. The final review, progress counts and grade weights use questions only. Each mounted editor has its own question and file identity under the attempt’s Monaco scope, including when two programming questions share a page. [Editor undo](EDITOR_UNDO.md) describes the lifetime of saved drafts and keyboard history.

Each navigation button shows the page number above a compact count of its questions. Materials contribute zero, and a material-only page displays zero questions. The accessible button name spells out both the page and the count. The current numbered navigation button uses `aria-current="step"` and an explicit dark fill with white text. Its selected appearance is independent of ordinary primary/secondary action styling and follows numbered, Previous/Next, and review-return navigation in both learner and teacher Student view.

When a new attempt is blocked by grade release, the due date, or the attempt limit, the student Test shell remains visible with a disabled start action and a localized explanation. The assigned-activity tab shell must not hide the Test renderer merely because attempt availability is false.

No child activity should expose standalone submit, attempt-limit, grade-release, or assignment controls. The shared Test host supplies the selected child/parent-attempt reference to core messaging at send time. New student messages retain the server-validated exercise title and displayed number, including randomized ordering; review screens and previous attempts clear that reference. See [Activity messaging](ACTIVITY_MESSAGING.md#exercise-context-in-test-messages).

Manual submission is a separate final step: **Submit the test** appears only on the last page, in place of **Next activity**, and opens a review screen within the same mounted attempt/session. It lists every exercise in attempt order with its percentage weight and either **Answered** or **Not answered**, never earned grades, correctness, answer keys, or test outcomes. The review reads persisted responses after pending saves drain. Students can return to any exercise or cancel the final confirmation without submitting. **Submit for grading** opens the shared confirmation dialog, explicitly warning that submission is final and answers can no longer be modified. Unanswered exercises do not block submission. The timer and live-settings polling remain active on the review screen and in the confirmation dialog; deadline expiry and no-resume finalization still submit automatically without requiring these manual steps. Teacher Student view uses the same screens with browser-scoped state.

Response presence is plugin-owned and registered beside the embedded renderers in `apps/web/src/lib/test-item-answer-status.ts`. MCQs require a selected choice for each question, regardless of correctness. Coding and web-design exercises require nonempty student code differing from their starter. Parsons saves a response marker on move/indent, clears it on reset, and leaves initial shuffled arrangements unanswered; pre-marker drafts retain their saved arrangement as an answer because historical interaction cannot be reconstructed. These checks never invoke a grader.

Starting an attempt and final submission also use the shared blocking, indeterminate progress dialog. Final submission may dispatch several child graders, so the confirmation remains underneath a non-dismissible progress surface until the server returns the completed runtime.

## Version and Edit Safety

Course Test authoring remains editable after attempts start. Prompts, answer keys, grading tests, settings, points, and composition apply to active attempts with confirmation, optional messaging, and an audit trail. Initial revisions preserve the start; final submission records the revision actually graded. Submitted history retains its final snapshot. Removed items are soft-deleted to preserve evidence. See [Live activity authoring](LIVE_ACTIVITY_AUTHORING.md) for concurrency, private revisions, response preservation, and migration details.

Reusable bank Test publications are also immutable composition snapshots. Draft edits update the mutable `BankTest` graph and return the shell to Draft. Publishing reuses the latest version when the complete generic graph is unchanged; otherwise it publishes changed children, creates a new shell `ActivityVersion`, and records the ordered `BankTestVersionItem` snapshot. Plugin-private authoring data retains the platform's existing limitation: it is copied independently but is current bank state rather than version-snapshotted private state.

## Live assignment settings and content interventions

Live assignment policy and authored content both refresh within 20 seconds while work is unsubmitted. Timed deadlines use the earlier of original start plus current effective duration and current effective Until, after General/section/team/student precedence is resolved. Question and private-test corrections use the current definitions at final submission; every accepted authoring change is logged and teachers can notify currently answering students. Submitted timing, composition, and grades remain stable until an explicit continuation or regrade. See [live assignment policy](ACTIVITY_ASSIGNMENT_EXCEPTIONS.md#live-updates-and-teacher-notices) and [live authoring](LIVE_ACTIVITY_AUTHORING.md).

Programming children with no enabled hidden tests return no automatic grade; they still submit, and the parent remains submitted pending grading instead of failing final submission. Summative runtime/history payloads withhold numeric results until release; generic child draft endpoints never expose evaluation evidence.

## Timeout recovery

Current and previous-submission views use separate [in-memory editor scopes](EDITOR_UNDO.md). An already-started Test remains reachable from its previous-submission view even when no additional attempts remain; availability identifies the active attempt without creating another one. Actual resume/session and deadline checks still govern answering.

The optional [activity content closure policy](ACTIVITY_CONTENT_ACCESS.md) also allows an authenticated learner's closed receipt page to request recovery of that learner's own expired saved work. It uses the same claim/row locks and 30-second grace, returns no questions or responses, and may use Until when no duration is configured. This does not add a scheduled job or permit new answering after expiry.

Learner countdowns use the server's remaining seconds anchored to browser monotonic elapsed time (`performance.now()`), never the device wall clock. Every policy response refreshes that anchor, including live extensions and Until exceptions. Automatic submission deferred by the server, or interrupted by a request failure, waits at least 20 seconds before retrying. The server rechecks live expiry after claiming submission. Claim acquisition, autosaves, and recovery coordinate on the parent row so a queued save cannot change recovered responses.

An autosave reaching an already completed item returns its existing submitted snapshot successfully without applying the incoming state. This lets trailing browser saves drain safely. Verify unchanged stored evidence when testing this boundary; an HTTP success response does not mean the late edit was accepted.

Opening or refreshing a teacher's Student results, in-progress feed, or gradebook checks started Tests in that reader's authorized course/section/activity scope. There is no cron job or scheduled recovery worker. Recovery resolves current General/section/team/student timing and the Until cap from the original start; untimed or extended attempts remain open. It allows 30 seconds after expiry for ordinary browser submission and skips a processing submission claim unless it is more than 30 minutes old.

A serializable transaction locks the parent and Test authoring, freezes the current submission revision/manifest, preserves each saved response unchanged, creates empty submitted rows for never-opened exercises, and marks the parent submitted at its effective deadline. It records the actual recovery time separately in `timeoutRecovery` and an actor-attributed `test_timeout_recovered` course audit event. It creates no grade, changes no start time, and is idempotent. Serialization conflicts are retried on a subsequent results read. When an in-progress row disappears, the teacher UI reloads the detailed results once so recovered work appears as awaiting grading.

Recovered Tests use the same [teacher automatic regrading](#teacher-automatic-regrading) batch as ordinary submitted Tests. Saved responses without runner artifacts first create them through their existing composite handler; all children are evaluated and the parent is recomputed only when every child has a new grade. No AI feedback is generated automatically.

Regression coverage is in `tests/e2e/test-timeout-recovery.spec.ts`, alongside the countdown, live-policy, and Until-date suites. It verifies wrong device clocks, deferred/retried submission, disconnected recovery from both results APIs, extensions/disabled timing/student exceptions, active/stale claims, preserved drafts and timestamps, idempotence, and later teacher-triggered grading.

## API and Service Boundaries

Course Test authoring requires course-management permission. Reusable Tests follow [bank permissions](ACTIVITY_BANK_ACCESS.md) for inspection, edits, adding or removing questions and materials, duplication and publication. Learners use only assigned runtime routes, whose current and submitted child activities use the owning `studentConfig` projection. Authoring revisions, private config fingerprints, and nested bank/version records remain server-side. Autosave config snapshots are selected by the server, not accepted from a learner.

Core service modules: `packages/core/src/tests.ts` for course authoring/execution and `packages/core/src/bank-tests.ts` for reusable Test ownership and bank/course deep-copy boundaries.

Planned operations:

- create/get/update/delete Test;
- list Test items;
- add bank activity to Test;
- create local child activity;
- update/reorder/remove/duplicate item;
- validate assignability;
- start/resume Test attempt;
- start/save/submit item attempt;
- submit Test;
- grade/regrade item;
- aggregate parent result.

Routes should be core Test routes, not plugin-dispatch routes. Authorization uses existing course/group authorization and participant resolution.

## Rollout Phases

### Phase 1 — Foundation

- [x] Add core-vs-plugin activity provider metadata and registry resolution.
- [x] Register the disabled core `test` definition.
- [x] Add `Test` and `TestItem` Prisma models and migration.
- [x] Add schema/registry tests.
- [x] Do not expose Test creation yet.

### Phase 2 — Authoring and Ownership

- [x] Add core Test CRUD services and contracts.
- [x] Add bank-copy and local-child creation flows.
- [x] Add containment filtering to course activity/assignment lists.
- [x] Add Test deletion and plugin course-delete lifecycle hook.
- [x] Build the initial Test authoring shell and item editor routing.

Phase 2 intentionally leaves Test duplication, teacher runtime preview, and immutable revisions for the later hardening/runtime phases. Test item editing reuses each plugin's normal course authoring renderer and returns to the owning Test.

### Phase 3 — Assignment and Content

- [x] Enable the Test activity type for course creation through its dedicated core flow.
- [x] Enforce summative-only assignment in direct-group and all-groups services and authoring UI.
- [x] Reuse group/settings-dialog assignment, inherited or overridden content placement, and one gradebook item per assigned Test; later groups remain unassigned.
- [x] Reject child assignment/content placement outside the Test.

Core Test types remain protected from the generic plugin activity creation/update routes so a Test shell cannot be created without its normalized `Test` row. Test content visibility now follows the teacher's selected placement. Student execution remains unavailable until Phase 4 adds the composite execution contract and Test runtime.

### Phase 4 — Execution Contract and MCQ

- [x] Add `TestItemAttempt` persistence.
- [x] Add shared standalone/test-item execution host contract.
- [x] Add parent Test attempt orchestration.
- [x] Implement MCQ composite execution first.
- [x] Add Test student runtime and submission flow.

Phase 4 establishes plugin-neutral persistence and dispatch. The student Test shell now starts/resumes one parent attempt, snapshots an ordered manifest, autosaves child state without child-level submit controls, and uses the single final Test submission to grade all MCQ items through the MCQ adapter before finalizing the parent attempt. Parent score aggregation and gradebook review remain Phase 5 work; timer enforcement, immutable revisions, and more plugin adapters remain Phase 6 work.

### Phase 5 — Grading and Review

- [x] Aggregate item scores into the parent grade.
- [x] Add manual item grading and parent recomputation.
- [x] Add gradebook Test breakdown and feedback renderer.
- [x] Add release, regrade, override, audit, and analytics coverage.
- [x] Add individual and aggregate teacher review surfaces.

Implemented in Phase 5:

- Final Test submission now aggregates the manifest's weighted item scores and records one ordinary parent `Grade`. Existing grade strategies, late penalties, release controls, and `GradeEvent` audit records therefore apply without a Test-specific gradebook.
- The normalized parent result carries a plugin-neutral per-item breakdown. Teachers see it in detailed results, and students see it only through the existing released-grade feedback path.
- Teachers can adjust an individual Test item score; the item stores the manual-grading reason and the parent grade is recomputed immediately. Whole-Test overrides preserve the structured item breakdown.
- Test regrading recomputes the parent from its saved child results. Live authoring affects only unsubmitted work; submitted child evaluation changes require an explicit grading workflow. Submission records the final composition revision.
- Child scores are not exposed by the embedded activity renderer. The released parent Test grade and breakdown are the student-facing result.
- Teacher review reads child attempt state directly, including submissions created before parent aggregation was introduced. **Class overview** uses each student's latest completed Test attempt and is a report: the Test shell shows submission rate, score distribution, duration, lateness, and plugin-neutral per-activity performance, then dispatches each contained activity through a review registry for richer analysis. The MCQ renderer adds activity score statistics and per-question exact-answer accuracy/unanswered counts while preserving selection counts and respondent names per choice, without coupling the Test shell to MCQ parsing.

### Phase 6 — Additional Plugins and Hardening

- [x] Adapt Parsons through the generic composite execution, embedded student, individual review, and aggregate review contracts.
- [x] Adapt coding exercise and web-design coding activities through the same generic contracts.
- [x] Add Test duplication and immutable Test/Test-item revisions.
- [x] Enforce the server-authoritative time limit for child writes and automatically submit saved answers when the browser countdown expires.
- [x] Make repeated final-submit requests idempotent.
- [x] Enforce the resume policy and protect final submission with a database-backed concurrency claim.
- [x] Add accessibility, localization, route/service end-to-end, and full-suite coverage.

The first Phase 6 slice adds Parsons without introducing Parsons-specific fields into the Test schema or orchestration. The embedded renderer persists the initial randomized block arrangement, autosaves subsequent moves through the shared execution host, and suppresses the child submit action. The final **Submit for grading** operation evaluates the saved arrangement through the server adapter. Teacher review uses plugin-registered individual and aggregate renderers.

Timed attempts expose a server-derived deadline in the Test runtime, capped by the effective assignment Until date. Clearing or extending Until updates the live countdown without moving the original start or exceeding the duration limit; submitted history uses its final duration/Until snapshots. Child reads and writes reject expired attempts, while final submission is explicitly allowed to grade the last saved state after expiry. The student shell displays a live localized countdown in fixed `hh:mm:ss` format (shared with standalone activities, with hours always shown) directly below the account selector at the top of the page; as the header scrolls away, the countdown follows it upward and remains pinned to the viewport's top-right corner. The selector temporarily hides it while its menu is open. The pill is dark blue normally, dark orange below one sixth of the original duration, and dark red for the final minute. At zero, the shell automatically follows the normal whole-Test submission path once pending saves have drained. Repeating the same final-submit request returns the already-completed runtime instead of producing an active-attempt error.

Autosaves that race with final submission are also idempotent. Once the parent Test or child item has been submitted/graded, a trailing child-state save returns the stored item attempt without changing its graded state or surfacing a false active-attempt error to the student.

Coding exercise and web-design coding exercise opt into composite execution without introducing type-specific branches in core. They load and autosave through the shared execution host, expose only registered safe preview/run actions, suppress child submission, and defer hidden tests by default under the Test setting above. The coding homework grader remains intentionally excluded because its ZIP/preflight/manual-review workflow does not yet satisfy the autosaved-state and automatic-finalization contract.

Each newly started Test attempt is attached to an immutable revision snapshot. Test duplication creates an independent draft shell and child rows, then invokes plugin duplication hooks for private authoring data. The no-resume policy is enforced with a browser-session identifier; returning in a new session causes the server to reject further child writes and the student shell to finalize the last saved state. A unique `TestSubmissionClaim` ensures that only one concurrent final-submit request runs child graders, while completed retries remain idempotent.

Teacher-triggered AI assessment is integrated at the parent attempt boundary. Test submission never invokes AI. A teacher action dispatches every supported child through its registered AI-feedback handler, skips children whose plugin/activity/course configuration is ineffective, writes child feedback and any AI-derived normalized item score, and then recomputes the ordinary parent grade. Student-safe child feedback remains embedded in the parent normalized result and is therefore hidden until parent release. Every AI-graded child retains its own immutable feedback reference/version; students may challenge each eligible child separately while a teacher grade adjustment still applies through the audited parent-grade override path. Coding-exercise submission rows preserve their private feedback/rubric snapshot for the later Test evaluation, while public child activity state continues to follow the Test revision/attempt snapshot contracts.

### Phase 7 — Reusable bank Tests

- [x] Allow the core Test definition in both course and bank creation scopes.
- [x] Add mutable `BankTest`/`BankTestItem` ownership and immutable `BankTestVersion`/`BankTestVersionItem` composition snapshots.
- [x] Support direct bank Test authoring with local or copied same-subject plugin activities.
- [x] Hide contained children from top-level bank lists while preserving direct plugin authoring routes.
- [x] Deep-copy published bank Tests into courses and run bank-to-course hooks for every child.
- [x] Publish an existing course Test into a bank, run course-to-bank hooks for every child, and link the course graph only after successful publication.
- [x] Deep-duplicate, move, and delete complete bank Test graphs with plugin lifecycle cleanup and failure compensation.
- [x] Collect plugin completion warnings during bank Test variation and continue to later children. Programming Exercises retain validated test subsets (or no tests after recoverable generation failure); completion identifies each affected child and its review needs. Unrelated thrown failures retain whole-graph compensation.
- [ ] Add compound Test synchronization in both directions. Retrieval must replace the complete course graph only before any Test attempt exists; publication to the bank remains allowed after attempts because it does not mutate the attempted course graph.

Until the final item is implemented, imported Test provenance is retained but the generic single-activity synchronization action is hidden and rejected for Test shells so it cannot update only the shell and leave composition stale.

## Verification Strategy

Active saved responses can be [inspected read-only](WORK_IN_PROGRESS_INSPECTION.md) from Student results before submission. The inspector authorizes the started parent/manifest and loads one selected child through its plugin projection; it never starts/resumes a runtime, recovers expiry, evaluates answers or writes grades. Submitted review retains its existing separate workflow.

[Material and page authoring](../tests/e2e/test-material-pages.spec.ts) covers mixed pages in the learner and preview flows. [Bank materials](../tests/e2e/bank-test-materials.spec.ts) exercises publication, import and file retrieval. [Editor undo](../tests/e2e/editor-undo.spec.ts) checks independent keyboard undo/redo and persisted answers with two Monaco editors mounted on one page.

The focused [exam-window acceptance matrix](../tests/e2e/test-exam-window.spec.ts) verifies three-hour Tests with buffered opening/closing dates, late starts, 240/270-minute accommodations, individual/team precedence and visibility exclusions. Six-question C scenarios cover SEB authorization, real compilation, saved-answer resume and automatic submission at duration or calendar expiry. The fixture uses generic disposable content; imported course/exam records remain outside the test mutation scope. See [browser test instructions](../tests/e2e/README.md).

Each phase requires:

- Prisma schema validation and client generation;
- migration verification against an existing database and a fresh database;
- core service unit tests for ownership and authorization;
- route tests for scope and validation;
- registry tests for core vs plugin providers;
- gradebook tests proving one Test assignment creates one gradebook item;
- tests proving children cannot be independently assigned;
- tests proving child plugin copy hooks run;
- attempt aggregation and manual-grading tests;
- teacher and student browser verification;
- full typecheck before enabling Test creation.

## Current Status

- Design documented.
- Phase 1 foundation implemented.
- Phase 2 authoring and ownership implemented: dedicated Test creation, settings, local/bank child composition, reorder/remove/edit flows, containment filters, and lifecycle-safe deletion.
- Phase 3 assignment and content integration implemented: Test is enabled through its dedicated creation flow, assignments are summative-only, direct and settings-dialog materialization reuse the existing content and gradebook paths, later groups remain unassigned, and contained children cannot be assigned or placed independently.
- Phase 4 execution and the first MCQ adapter are implemented. Students receive a dedicated Test start/resume and navigation shell rather than the teacher authoring form. Core persists one parent attempt plus generic per-item attempts. MCQ answers autosave without an individual submit button; **Submit for grading** dispatches every child through capability/handler/renderer registries designed for additional plugins and then submits the parent once.
- Phase 5 grading and review are implemented: parent aggregation, normal gradebook/release/audit integration, Test breakdowns, item-level manual adjustment with parent recomputation, parent override preservation, Test regrading, individual attempt review, and extensible aggregate review.
- Phase 6 is implemented. MCQ, Parsons, coding exercise, and web-design coding exercise use plugin-owned composite execution/review adapters; Test attempts use immutable revisions; duplication copies generic and plugin-owned data; deadlines and no-resume rules are server-enforced; final submission is idempotent and concurrency-safe; and the student shell includes localized, accessible timing, navigation, save, submission, and blocking long-operation progress states.
