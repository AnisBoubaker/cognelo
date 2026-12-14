# Gradebook Implementation Plan

This document records the agreed gradebook/grading design direction before implementation.
It is intentionally a planning artifact. Implementation should proceed iteratively and update this file whenever the model, plugin contract, UI behavior, or rollout order changes.

## Goals

- Add a course gradebook that aggregates graded work across course groups/sections.
- Keep the graded unit tied to the group assignment so grades, attempts, analytics, and future research exports remain group-scoped.
- Support plugin-provided grading while keeping normalized gradebook records in core.
- Preserve all attempts and grade changes for analytics, research, and auditability.
- Let teachers configure attempt and grading behavior per assigned group activity.

## Agreed Decisions

### Core Model

- A gradebook item represents one assigned group activity.
- Gradebook items belong to a course group through the assigned `CourseGroupActivity`.
- Course-level gradebook views aggregate gradebook items across groups.
- Grades attach to a `CourseGroupParticipant`, with optional linked `User` for participants who have activated their account.
- This matches the current enrollment model where participants can exist before platform users.

### Current participant names

Student results and its review dialogs display the linked account's current first/last name. CSV/XLSX grade exports use the same resolved name fields. Legacy accounts with only a display name remain supported; pending participants and accounts without a usable name fall back to the enrollment names, then email. Resolve names at read time so existing profile/admin renames take effect without a backfill. Keep enrollment identity, external IDs, attempts, grades and historical audit snapshots unchanged. This shared behavior applies to every activity and agrees with Programming Homework's account-based submission list. Regression coverage: `gradebook-current-names.spec.ts` and core gradebook tests.

### Attempts

- Implemented: [Reopen last submission](SUBMISSION_CONTINUATION.md) restores the same attempt and answers using the original start and current effective settings, including later extensions/student exceptions. Its former grade is withdrawn/recomputed and prior submission evidence is audited.

- Core owns shared attempt metadata in an `ActivityAttempt` table.
- Unfinished standalone responses are stored separately in `ActivityResponseDraft`; autosaving ordinary work must not start or consume a gradebook attempt.
- Plugins own plugin-specific attempt state, submissions, artifacts, events, and grading internals.
- Attempt lifecycle is:
  - `started`
  - `submitted`
  - `graded`
  - `deleted` (retained, excluded from active grading and counts)
- Only activities/plugins that opt in support attempts.
- Attempt policy is teacher-configurable per assigned activity:
  - unlimited attempts
  - maximum attempts
  - retry until due date
- Grade selection strategy is teacher-configurable:
  - latest
  - best
  - first
  - weighted average
- Weighted average uses equal attempt weight.
- For weighted-average grading, teachers may choose to drop the lowest attempt when there is more than one attempt.

### Submission deletion

With [activity content closure](ACTIVITY_CONTENT_ACCESS.md) enabled and effective attempts exhausted, learners retain deletion receipts and reasons but cannot retrieve the retained answer/code snapshots. Released-grade totals remain available; detailed reports, feedback, and challenge content stay closed. Staff inspection is unchanged.

**Student results**, whether entered from course Content or the detailed Gradebook, exposes **Delete submission** in each student's three-dot action menu. This is a core operation independent of plugin grading/feedback renderers, so it also covers MCQ, Programming Exercises, Web Design, and compound Tests. The dialog defaults to the newest submitted/graded attempt in the assignment's current assessment mode and offers a selector when there are several, including older submissions and current-mode formative submissions. Ongoing and already-deleted attempts are excluded; no action appears for a student who never submitted.

The teacher must enter a nonblank reason (maximum 1,000 characters) and confirm the exact student/submission. Cancel writes nothing. The same requirement applies to deletion buttons retained in older manual-review panels; there is no automatic fallback reason. The existing DELETE endpoint rechecks course/section grading scope and rejects unfinished attempts, blank reasons, and already-deleted attempts.

Deletion is a soft deletion of the core `ActivityAttempt`: its identity, answers/references, timing, compound child records, and history remain stored. The `submission_deleted` grade event retains the actor, reason, original attempt and grade snapshots. Existing plugin deletion hooks remain responsible for their own retained-record bookkeeping. Active counts and attempt-derived grades are recomputed as before; explicit teacher override grades are preserved. Students continue to see the record and reason under **Deleted submissions**. Raw grade snapshots remain private in staff/audit records rather than being returned through learner deletion history, so deletion cannot disclose an unreleased grade.

Deleted code is rendered from the retained learner snapshots already stored in the audit: `submittedSourceCode` for Programming Exercises, `submittedFiles` for Web Design, and `submittedState.blocks` for Parsons. This also repairs display of existing deletions without rewriting records. The viewer uses the protected shared code renderer, distinguishes empty code from missing data, and never substitutes a reference solution. Missing-data copy does not claim that a deletion is old; non-code activities do not show an irrelevant code warning.

For renderers with a dedicated read-only history mode (Coding, MCQ, Parsons, and Tests), the host initializes **Previous submissions** visibility from the authorized submission audit before the start gate mounts an answering editor. Opening history must not create/ensure an attempt, initialize an answer draft, or start the timer. MCQ pauses autosave in history; Coding skips initial draft creation there; Parsons loads submitted records without ensuring a live attempt. Returning to **New attempt** preserves the explicit start gate. Coding history excludes executions referenced by deleted core attempts while retaining those executions and their audit snapshots. `submission-history-before-start.spec.ts` checks all four renderers and verifies no activity writes occur until an explicit new start.

Regression coverage lives in `submission-deletion.spec.ts`: mandatory/whitespace reasons, cancellation, student denial, unfinished-attempt rejection, the four previously missing activity types, exact older-attempt selection, formative deletion, retained compound answers, and student-visible reasons. The Web Design case uses the local execution runner to create a real submitted artifact.

### Grades

- Plugins return numeric raw grading results.
- Core normalizes raw plugin scores into the teacher-selected gradebook scale.
- Teacher can configure an activity as:
  - points-based, for example raw `15/15` normalized to gradebook `100/100`
  - pass/fail, with a teacher-defined pass threshold, for example pass at `50/100`
- Core stores both:
  - raw plugin grading result
  - normalized gradebook score/result
- There is no standalone grade status enum.
- A grade exists when an attempt has been graded automatically or manually.
- Plugins render activity-specific submission and feedback evidence; the shared host owns final-grade controls and audited overrides.
- When the plugin supports restoring a calculated final grade, the individual student’s results menu and latest review expose **Edit final grade override** for an existing override. Staff can change its value or restore the previewed attempt-based result. The server rechecks the displayed version, section permissions, current grade, saved components and pending reviews at save. The restore uses the gradebook’s ordinary attempt selection and late penalties and applies to the selected student.
- Grade changes create an audit trail.

### Required teacher review

The shared [grading-review capability](GRADING_REVIEWS.md) lets any plugin defer an ambiguous automatic result. Core retains pending status, blocks automatic grading/release, shows **Needs teacher review**, and resolves it only with an explicit final score or teacher reopening. Regrade conflicts retain old grades privately but withhold learner publication. Final overrides include the displayed review revision so stale decisions cannot dismiss newer evidence.

### Submission And Grading

- Group activity assignments have an assessment policy:
  - formative activity
  - formative activity with automatic AI feedback, for activity types that declare AI-feedback support
  - summative activity
- Core attempts retain the stable two-value `assessmentMode` (`formative` or `summative`). Both formative assignment policies create formative attempts; the richer assignment policy determines whether submission-triggered AI feedback is permitted.
- Every inspectable formative check and summative submission creates a core attempt whose `assessmentMode` captures its formative/summative classification at that moment; plugins may additionally retain richer state and event history.
- Only summative attempts consume summative attempt limits, enter grade selection, or receive gradebook grades. Formative attempts remain visible to teachers through the read-only attempt inspector.
- Either formative policy changing to summative preserves all old formative attempts and makes only future attempts summative. Summative reports select only summative attempt references.
- Summative changing to either formative policy requires explicit UI and API confirmation because it converts existing summative attempts to formative, deactivates current grades, hides released grades, and appends per-student audit events. Grade snapshots and history are retained rather than deleted. Switching between the two formative policies does not rewrite attempt history.
- Every submission creates an attempt.
- A successful final submission clears its standalone response draft on a best-effort basis; draft cleanup failure must not turn an already-recorded submission into a client-visible submission failure.
- Automatically gradeable submissions normally receive a grade; manual, incomplete rubric and required-review work remains submitted until complete.
- Teachers can manually grade or override automatic grades.
- Teachers can regrade after tests/rubrics/reference answers change.
- Regrading preserves old grade records for audit and research.
- Plugin grading returns a result; core records attempts, grades, normalized scores, and audit events consistently.
- Manual-only activities may have `ActivityAttempt.lifecycle = submitted` without a `Grade` row while awaiting teacher grading.
- The gradebook computes "needs grading" from submitted attempts that do not yet have a grade.

### Availability, Due Dates, And Release

- `CourseGroupActivity.availableUntil` is the lateness boundary.
- Teachers can allow late submissions.
- Late submissions are marked as late.
- Teachers can configure late penalties:
  - percentage penalty
  - penalty interval, for example per hour
  - maximum penalty below 100%
  - optional grace period
- Late penalties apply by completed penalty periods after `availableUntil`, up to the configured maximum penalty.
- Grades can be hidden from students.
- Grade visibility can be:
  - shown immediately
  - hidden until teacher releases them
- Grade release is controlled per gradebook item.
- Release is allowed only when every learner with a submitted attempt has a complete final grade. Submitted-ungraded attempts and plugin-declared partial multi-component grades block release; a learner with no submitted attempt does not.

### Plugin Contract

Plugins declare grading/attempt capability in registry metadata.

Initial capability metadata should include:

- `supportsAttempts`
- `supportsAutoGrading`
- `supportsManualGrading`
- `supportsRegrading`
- `defaultMaxAttempts`
- likely later: additional analytics capabilities

Plugin responsibilities:

- attempt creation handler, where relevant
- submit handler
- grading handler
- manual grading UI
- future feedback renderer
- analytics event payloads
- immutable plugin-specific artifacts such as submitted code, test results, rubric data, screenshots, files, or event traces

Core responsibilities:

- validate assignment/student/course context
- enforce attempt policy
- compute lateness and penalties
- normalize grades
- select the gradebook-counting attempt
- store core attempt records
- store current gradebook grade
- store grade/audit history
- provide gradebook queries and exports

Parsons initial grading behavior:

- Formative Parsons activities keep the existing "Check answer" workflow, record check events in the plugin attempt tables, and create ungraded mode-tagged core-attempt snapshots for teacher inspection.
- Summative Parsons activities show a student "Submit" action. Submitting records the Parsons result, creates a core `ActivityAttempt`, submits it, and records an automatic grade.
- The initial Parsons raw grade is `1/1` when order and indentation are both correct.
- Partial Parsons credit currently gives `0.7` for correct order and `0.3` for correct indentation.
- The next Parsons grading-settings slice should let teachers choose all-or-nothing vs partial credit, adjust order/indentation weights, and decide whether formative feedback is shown before summative submission.

### Gradebook UI

Core [evaluation flags](EVALUATION_FLAGS.md) render an amber warning icon next to the score in Student results, including rows with `–`. Plugins supply scoped, published evidence through a neutral read-only adapter. The tooltip supports keyboard/touch access. Flags are staff-only signals and do not change completion, grading or release rules.

The core student-row menu can review any current submitted result's flag: confirm/mark Flagged, clear/confirm Not flagged, or return to automatic, always with a reason. Source-bound teacher decisions persist across regrading, use red/green reviewed icons, reject stale revisions and append audit/research before/after data atomically. A new submission does not inherit a prior decision. See [teacher decisions](EVALUATION_FLAGS.md#teacher-decisions-and-research).

All activity-report types place editing, settings, exports/downloads, class-wide grading and plugin batch actions in the header’s three-dot Activity actions menu. The header also shows **Message students** when messaging is enabled and the teacher is authorized, alongside the context-sensitive Back link. The same entries are available from all report tabs, subject to existing permissions, capabilities and disabled states. Per-student operations retain their separate row menus. See [the menu interaction contract](ACTION_BUTTONS.md#activity-report-actions).

Course Gradebook overviews show only currently summative assignments. Both formative policies remain available through course-content activity links and their Class overview / Student results workspace. An activity used summatively in one section and formatively in another contributes only its summative section to Gradebook totals, expansion and release actions. Section Gradebook overviews use the same summative scope; exact activity reports retain formative inspection.

The course Gradebook provides a debounced, case-insensitive substring search over activity titles and descriptions, plus a single targeted-concept selector. They combine with section, activity and status filters. Filtering runs on the server before aggregation and is carried into the overview CSV export. Concept choices come from the authorized, summative assignments' current activity-concept links, including skill/misconception subsets; a Test uses its own concept links. Search/status changes retain those choices even with no results, and an active concept remains visible when a section/activity change has no matching assignment. All authorized section choices, including empty sections, remain selectable. Activity order stays aligned with course content. These view filters create or modify no academic records or concept links.

Teachers see:

- course-wide gradebook table by group, participant, and activity
- group/section gradebook
- activity submissions view
- individual student history
- [Compound Test review](TEST_COMPOUND_ACTIVITY_IMPLEMENTATION_PLAN.md#teacher-review-and-grading) with numbered activity navigation, shared standalone feedback/rubric controls, item grades, and whole-class navigation
- filters for group, activity, missing, late, and needs grading
- Group filter options are loaded from the complete course sections within the grader’s authorized scope, independently of the active group/activity/status filters. Keep empty sections selectable and preserve the full list when opening a filtered URL or switching directly between groups. Detailed rows and aggregates remain filtered.
- CSV or XLSX per-activity final-grade export from content and gradebook surfaces, with optional group scope and an editable identifiable filename
- later LMS-compatible export

Students see:

- their own released grades and feedback
- no hidden test details
- no attempt history in the first version

TAs and group teachers:

- can grade where authorized for their group/course scope
- exact scope should follow existing group participant/course membership authorization rules

### Student activity progress

The activity report's tab bar has a right-aligned **Section** filter. It defaults to **All sections**, unless a section was selected in the link. The options come from the activity's assigned sections within the grader's scope, including assigned sections with no rows. The selection applies to Class overview, Student results, Logs, and report actions.

**Class overview** shows enrollment, submissions and final grades. It normalizes complete summative scores to percentages before calculating the average, median, population standard deviation and distribution. Late grades count after grading. Programming Homework adds section-scoped test case and rubric aggregates. One frozen team hand-in counts once for shared code components, while answer rubric results count each assessed student once per criterion.

The row and report menus use one **Rerun automatic grading** action. Activity contracts determine the available components. Multiple options start selected, and a single option skips the chooser. New batches inherit the report’s section scope. Saved AI directions and staged run decisions continue to use their existing workflow.

For team activities, Student results organizes the individual rows under section and team headings. Team names come from the grouping selected for each assignment. Students without a team appear under a separate heading in their section. Each student retains their own progress, submissions, grade, and actions.

The menu at the actions end of each highlighted team heading grades eligible submissions for that team, opens team-only review navigation (with a separate entry for pending teacher reviews), and exports submitted answers. Section and team identities constrain grading and exports across same-named teams. The class and individual menus retain their own scopes. See [team activities](TEAM_ACTIVITY_SUBMISSIONS.md).

The report also has a shared [Logs tab](ACTIVITY_LOGS.md) for retained lifecycle and grade history. Activity-specific cancellation/reset operations live in student row menus; a separate submission-management list is no longer rendered.

Student menus also expose [Inspect work in progress](WORK_IN_PROGRESS_INSPECTION.md), independently of submitted history. This reads saved responses and deferred files without grading, execution, attempt creation or recovery. Tests load one manifest question at a time. Failed progress loads show Unavailable/error/Retry and retain previous successful statuses rather than silently replacing badges with dashes.

The shared **Student results** workspace shows a dedicated **Progress** column between Group and Grade on desktop, with a labelled progress field in stacked mobile rows. This applies equally to activities opened from course Content and Gradebook, including formative reports. States are **Not started**, **In progress**, **{stage}: in progress**, **{stage}: submitted**, and **Done**. A started core attempt retains its attempt number and localized start time. Done means the learner finished submission, independently of teacher grading or grade release.

While the tab and document are visible, the page requests `view=in-progress-attempts&includeProgress=1&activityId=…` every ten seconds, optionally scoped by section. The legacy feed without `includeProgress` retains its original response. Core authorizes grading scope and reads only roster identities, current-mode attempt lifecycle/timing, generic draft timestamps and real answering presence. Offline broadcasts never count as participation. Presence alone cannot reopen completed work; a started attempt or meaningful newer saved response can. Programming Exercises exclude blank, starter-equivalent and unchanged submitted-code drafts; the editor does not persist its initial baseline. A prior grade may remain visible during genuine later work. Completion transitions refresh detailed grades once; ordinary polls do not retrieve full grade rows or responses.

Activities with private preparation/response storage can provide the optional SDK `studentProgress` reader. The host passes only its authorized roster and assignment metadata, discards out-of-scope identities and unknown states/stages, and uses definition-owned localized stage names. Readers batch read private evidence without creating drafts, attempts, jobs or grades. Programming Homework distinguishes file preparation, frozen file hand-in, question answering and completion, with current team membership and cancellation respected. File-only hand-in is Done before grading. Parsons reads saved arrangements and subsequent edits after a formative check; inspection never starts an arrangement. See [the plugin contract](plugin-authoring/03-core-services.md#student-activity-progress).

### Analytics And Research

Every attempt should record:

- timestamps
- duration
- attempt number
- activity version/config fingerprint
- plugin version
- grading result
- whether feedback was shown
- lateness data
- selected grade strategy outcome, when relevant

Immutable snapshots should include:

- prompt/config at attempt start, if the current course activity/version data is not enough
- tests/rubrics/reference data used for grading
- submitted student artifact

Privacy and research:

- exports are identifiable by default
- anonymized export should be available when requested
- external student ID support is required
- course-level research consent support is planned
- when a course is marked for research, the teacher-provided consent form appears at first course access

### Authorization

Can grade:

- course owner
- course teacher
- TA
- group teacher

Cannot grade:

- students
- teachers after course archive

Students:

- see score/feedback according to grade visibility settings
- never see hidden test details
- do not see attempt history initially

## Proposed Core Data Model

Names are provisional and should be validated during schema design.

### `GradebookItem`

One row per assigned group activity.

Likely fields:

- `id`
- `courseId`
- `groupId`
- `groupActivityId`
- `activityId`
- `titleSnapshot`
- `pointsPossible`
- `gradingMode`: `points` or `pass_fail`
- `passThresholdPoints`
- `passThresholdOutOf`
- `attemptLimitMode`: `unlimited`, `max_attempts`, `until_due`
- `maxAttempts`
- `gradeStrategy`: `latest`, `best`, `first`, `weighted_average`
- `dropLowestAttempt`
- `lateSubmissionsAllowed`
- `latePenaltyPercent`
- `latePenaltyIntervalMinutes`
- `latePenaltyMaxPercent`
- `lateGracePeriodMinutes`
- `gradesReleased`
- `metadata`
- `createdAt`
- `updatedAt`

Decision: use a separate `GradebookItem` table in the MVP. Do not store gradebook policy only in `CourseGroupActivity.metadata`.

### `ActivityAttempt`

Core attempt metadata.

Likely fields:

- `id`
- `courseId`
- `groupId`
- `groupActivityId`
- `activityId`
- `gradebookItemId`
- `participantId`
- `userId`
- `attemptNumber`
- `lifecycle`
- `startedAt`
- `submittedAt`
- `gradedAt`
- `durationSeconds`
- `isLate`
- `lateBySeconds`
- `activityVersionId`
- `activityConfigFingerprint`
- `pluginKey`
- `pluginVersion`
- `pluginAttemptRef`
- `metadata`
- `createdAt`
- `updatedAt`

### `Grade`

Current normalized grade for a participant on a gradebook item.

Likely fields:

- `id`
- `gradebookItemId`
- `participantId`
- `userId`
- `selectedAttemptId`
- `rawScore`
- `rawMaxScore`
- `normalizedScore`
- `normalizedMaxScore`
- `isPass`
- `latePenaltyApplied`
- `latePenaltyPercent`
- `gradedByUserId`
- `gradedAt`
- `source`: `auto`, `manual`, `override`, `regrade`
- `rawResult`
- `normalizedResult`
- `metadata`
- `createdAt`
- `updatedAt`

### `GradeEvent`

Append-only audit/research history.

Likely fields:

- `id`
- `gradeId`
- `gradebookItemId`
- `participantId`
- `attemptId`
- `actorUserId`
- `eventType`: `auto_graded`, `manual_graded`, `overridden`, `regraded`, `released`, `hidden`
- `previousValue`
- `nextValue`
- `reason`
- `metadata`
- `createdAt`

## Derived States Instead Of Grade Status

Because there is no grade status enum, gradebook UI should compute states from records:

- missing: participant has no submitted/graded attempt for the item
- late: selected or submitted attempt is late
- needs grading: at least one submitted attempt exists without a grade for an activity that requires manual grading or manual review
- graded: grade row exists
- hidden/released: controlled by gradebook item visibility/release settings, not grade status

## Resolved Design Details

### Manual-Only Grading

- `ActivityAttempt.lifecycle = submitted` is allowed without a `Grade` row.
- This represents pending manual grading.
- There is still no grade status enum.
- "Needs grading" is derived from submitted attempts without grades.

### Physical `GradebookItem` Table

- MVP should create a separate `GradebookItem` table.
- Do not store gradebook policy only in `CourseGroupActivity.metadata`.

### Weighted Average Strategy

- Weighted average uses equal weight per counted attempt.
- Teachers can choose to drop the lowest attempt.
- Dropping the lowest applies only when there is more than one attempt.

### Late Penalty Timing

- Penalties apply by completed late period after `availableUntil`.
- Example: if the penalty interval is one hour, the first penalty applies during the first late hour, the second after that interval is over, and so on.
- Penalties stop at the teacher-defined maximum penalty.
- Teachers may define a grace period.

### Grade Release Granularity

- Grade release is controlled per gradebook item.

### Existing Plugin Attempt Tables

- Existing development/plugin attempt and submission data does not need to be preserved.
- We can start fresh and update seed data as needed.
- Existing plugin schemas should be adapted going forward rather than backfilled.

### Research Consent First-Access Flow

- Consent form content is stored on the course.
- Consent form versioning is not required in the first implementation.
- Students can withdraw consent.
- Research exports must support filtering based on consent.

## Remaining Design Details

These are implementation details rather than product-level blockers:

- exact field names and enum names
- exact CSV column order
- exact gradebook table layout
- exact route naming

## Iterative Implementation Roadmap

### Phase 0: Finalize Design

- Validate this plan.
- Confirm exact schema field names and enum values.
- Confirm default gradebook item creation behavior when a group activity is assigned.

### Phase 1: Core Schema Foundation - Completed

- Completed: added core Prisma models for gradebook items, attempts, grades, and grade events.
- Completed: added enums for attempt lifecycle, grade source, grade strategy, attempt limit mode, and grading mode.
- Completed: added indexes for gradebook views:
  - course/group/activity
  - participant
  - gradebook item
  - attempt order
- Completed: added core migration `202605180001_gradebook_foundation`.
- Completed: added schema guard tests.

### Phase 2: Gradebook Item Lifecycle - Completed

- Completed: create gradebook items when activities are assigned to groups.
- Completed: create one gradebook item per `CourseGroupActivity` materialized by the course activity settings dialog.
- Completed: delete the group-scoped gradebook records when that group is explicitly unassigned.
- Completed: group activity assignment removal is handled by the `CourseGroupActivity` relation lifecycle.
- Completed: guarded group deletion cascades group-scoped gradebook items, attempts, grades, and audit events; participant transfer creates deduplicated destination enrollments before deleting the source group, while permanent learner removal requires explicit confirmation.
- Deferred until grade editing services exist: block grade editing after course archive.

### Phase 3: Attempt Service Contract - Completed

- Completed: added core services to:
  - start attempt
  - submit attempt
  - record grading result
  - compute attempt number
  - enforce attempt limits
  - compute lateness
- Completed: added an activity SDK route-context helper plugins can call for assigned group activity attempts.
- Completed: added tests for attempt limits, late attempts, participant scoping, and grade event creation.

### Phase 4: Plugin Grading Contract - Completed

- Completed: extended activity plugin definitions with grading capability metadata.
- Completed: defined plugin grading result shape.
- Completed: defined plugin manual grading UI contract.
- Completed: defined plugin analytics payload contract.
- Completed: updated Parsons as the first integration target.

First plugin integration target:

- Parsons - completed.

### Phase 5: Grade Normalization And Selection - Completed

- Completed: implement normalization from raw plugin points to gradebook points.
- Completed: implement pass/fail calculation.
- Completed: implement grade selection strategies:
  - latest
  - best
  - first
  - weighted average
- Completed: implement late penalty application.
- Completed: store every grade change as `GradeEvent`.

### Phase 6: Teacher Gradebook UI - Completed

- Completed: add course-wide gradebook tab/page.
- Completed: add group/section gradebook view.
- Completed: add activity submissions view through the gradebook activity/status filters and per-activity rows.
- Completed: add participant history view through per-row attempt history summaries.
- Completed: course-wide teacher gradebook now defaults to activity-level summaries with submission count, graded count, mean grade, all-groups release/hide, detailed-results navigation, and expandable group-specific summaries with group release/hide controls. Group gradebook uses the same activity-summary layout scoped to the current group.
- Completed: the course overview uses one compact filter/export toolbar, inline totals, and activity rows with combined graded/submitted progress, mean grade, and released/partly released/not released badges. The tab supplies its title, so the panel omits the duplicate heading. Activity and group titles link to detailed results; a shared row menu holds detailed results, export, and release/hide, preserving confirmation, scope, and incomplete-grade checks. Expanded group rows use the same compact presentation, and narrow screens wrap metrics below each title.
- Completed: the course workspace requests that overview through `GET /api/courses/:courseId/gradebook?view=summary` only while the Gradebook tab is active. The server returns course/activity/group aggregates without learner rows or attempt histories; detailed views and CSV export retain the full data they require.
- Completed: overviews include only summative assignments; the course Gradebook combines title/description text search and targeted-concept selection with its existing filters. Summary totals and CSV use the same server filters; formative activity reports remain reachable from Content. Regression coverage: `gradebook-activity-filters.spec.ts`, core gradebook and route/client tests.
- Completed: detailed results navigation supports course-wide activity results and group-scoped activity results through `?groupId=:groupId`.
- Completed: detailed-results back links return to the course Gradebook tab and preserve `groupId` when the report is group-scoped.
- Completed: authorized graders opening an activity from course content enter the same detailed-results workspace with inline **Class overview** and **Student results** tabs; content-origin navigation defaults to Class overview. Section links and legacy assigned-activity URLs use the same report workspace for course managers, with the section filter and return-to-section context preserved. The header uses compact outlined actions with shared icons for **Edit activity**, **Settings**, **Export grades**, and back navigation (plus messaging when enabled). Edit and Settings require course-management permission. Settings mounts the identical modal/form used in course content, including General, Group assignment, AI settings, Exceptions, and live-change confirmation; saving refreshes report data without navigating away or changing the selected report tab. Designers without gradebook access still open the editor, and learner URLs remain on their activity view.
- Completed: while **Student results** is visible, a lightweight activity/group feed updates the dedicated [Progress column](#student-activity-progress) every ten seconds, including untimed work, submission stages and completed work. Started attempts retain their number and localized start time; full grade rows refresh only on completion transitions.
- Completed: group each student's capability-driven grading and inspection actions under the shared accessible three-dot contextual menu while keeping whole-activity batch actions visible above the table.
- Completed: add **Logs** for every activity type with scoped, paginated lifecycle/grade evidence and optional plugin events. Move Homework cancellation/reset into the shared student menu, preserving exact target checks, teacher reasons, team effects and authorized automatic hand-in recovery. See [the report contract](ACTIVITY_LOGS.md).
- Completed: add read-only current-work inspection, including pre-submission drafts, private arrangements, deferred Homework and one active Test question at a time. Preserve submitted review separately and surface progress transport failures explicitly. See [the inspection contract](WORK_IN_PROGRESS_INSPECTION.md).
- Completed: per-student dialogs open on the newest current-mode submission and fetch only that plugin/Test payload initially. Navigating backward fetches each older attempt on demand; older and formative attempts are read-only for grading. Administrative submission deletion is available separately through the shared row action and requires a reason.
- Completed: detailed activity results page lists per-student results and supports a Parsons "See answer" overlay with previous/next submission navigation and an "Include attempts" option for non-submission attempts/events.
- Completed: add filters:
  - group
  - activity
  - missing
  - late
  - needs grading
- Completed: add CSV export.
- Completed: add a shared per-activity export dialog to the content context menu, gradebook activity/group rows, and detailed-results page. The dedicated endpoint emits exactly email, first name, last name, and normalized final grade in CSV or XLSX; plugin-declared partial grades and ungraded/missing rows are excluded.
- Completed: add attempt-scoped live activity broadcasts from the detailed report. The [activity-level messaging switch](ACTIVITY_MESSAGING.md) in General settings defaults off and updates learner/report controls live while preserving answering presence for settings warnings. The teacher dialog reports recently active recipients plus delivery/read counts; the learner receives a blinking unread envelope and chat-style history beside the timer. Timed activities and Tests bind the thread to their started core attempt, untimed activities use the next logical attempt without creating a core attempt on view, and a later attempt cannot receive earlier messages. Course-wide teachers/admins can broadcast to all assigned groups, section teachers remain section-scoped, and TAs are excluded. Sender/read persistence is bidirectional-ready even though this phase exposes only staff-to-learner writes.

- Completed: [student answer exports](ANSWER_EXPORTS.md) from the activity report’s Activity actions menu and per-student menu, with exact single attempts, latest/all bulk attempts, prompt/grading switches, submitted-only selection, and combined PDF or one-per-student ZIP. Exporting never reruns grading or alters attempts.

### Phase 6A: Formative/Summative Assignment Mode - Completed

- Completed: add General assignment-level `assessmentMode` metadata for direct group assignments and course activity settings.
- Completed: default new assignments to formative activity behavior.
- Completed: expose Formative, Formative with automatic AI feedback, and Summative as a non-overridable General activity policy; show the automatic-feedback choice only for capable plugins.
- Completed: expose core gradebook policy settings in summative assignment forms: points possible, points/pass-fail grading mode, pass threshold, attempt limit mode, max attempts, grade strategy, and drop-lowest for weighted averages.
- Completed: persist inherited or explicitly overridden settings into each assigned current group's `GradebookItem`; newly created groups remain unassigned.
- Completed: pass group assignment metadata into plugin route and renderer context.
- Completed: make Parsons checks analytics-only for formative activities.
- Completed: make Parsons summative submissions create core attempts and automatic grades, with the student-facing Parsons toolbar showing Submit instead of Check.
- Completed: make completed summative Parsons attempts read-only when the attempt limit is reached, so students can review the attempt without starting or submitting another one.
- Completed: suppress correct/incorrect validation messages in summative Parsons mode.
- Completed: tag every inspectable plugin attempt with its creation-time assessment mode, expose formative and summative attempt histories to teachers, and exclude formative attempts from summative limits, grading, release, and reports.
- Completed: preserve formative attempts when switching to summative; require explicit UI/API confirmation when switching summative to formative, then convert attempts, withdraw active grades, hide released grades, and audit every affected learner.
- Completed: keep the core attempt enum at formative/summative while storing `formative_ai` in assignment metadata, so ordinary formative never invokes or exposes model feedback and automatic formative feedback remains attached to the exact attempt.

### Phase 7: Student Grade Visibility - Completed

- Completed: add student grade view for released grades in the section/group workspace.
- Completed: the learner Grades tab lists released activities with expandable **Grading details** and a link to the activity/submission history. The same shared feedback view is used on the assigned page. Compound Tests list every exercise from the selected submitted manifest (latest submitted attempt for a total override), with exercise points, teacher comments, rubric criteria, strengths/improvements, question explanations, and plugin-projected deterministic feedback. Programming children reuse their plugin's source/test/rubric report. Existing released Tests gain the details on read, without regrading or migration; unreleased grades and closed-content details remain hidden.
- Completed: show released graded scores in the student assigned-activity list and on the assigned activity page itself.
- Completed: hide every unreleased summative grade and its feedback, including repeatable items (`unlimited`, `until_due`, or `max_attempts > 1`). The learner Grades feed selects only released items; no provisional-result bypass remains. [Solution release](ACTIVITY_SOLUTIONS.md) is independent and default-off.
- Completed: treat release as publication of the final grade selected by the configured grade strategy and prevent further attempts after release.
- Completed: keep student grade responses limited to normalized summaries and plugin-supported reviews of the authenticated student’s own attempts, without raw plugin grading payloads or hidden Test details.
- Completed: released Parsons grades include sanitized deterministic feedback and a grading breakdown, using the same order/indentation messages that formative checks show, without exposing raw plugin payloads or grading timestamps.
- Completed: the generic Grades view does not interpret plugin attempt data. Activity plugins may provide an authorized, release-gated own-attempt grading report; Programming Exercises use this contract for graded source submissions, latest test outcomes/points, conditional component recap, and sanitized rubric/comments.
- Completed: add teacher release/hide controls for each gradebook item in the course gradebook, including expandable group summaries and group-scoped detail links.
- Completed: record release/hide audit events per student participant on the gradebook item.
- Completed: add a fail-closed release readiness gate and UI. Core blocks submitted-ungraded work, plugins batch-report activity-specific component completeness, detailed rows mark partial grades, filtered views retain full-item readiness counts, and non-submissions remain releasable.

### Phase 8: Manual Grading And Regrading

Programming Homework supports teacher-triggered function test grading using the current private suites and frozen submitted source. A rerun with zero test points defers to manual review. See [Homework function tests](../packages/plugin-activities/plugin-coding-homework-grader/docs/GRADING.md#function-tests).

- Completed: add plugin-provided grading handler resolution for automatic regrading.
- Completed: add a teacher override workflow that updates the current grade and writes an `overridden` grade event with previous/next snapshots and reason metadata.
- Completed: add automatic regrading API for plugins that support `gradeAttempt`; the first Parsons implementation evaluates the stored submission state against the current course activity config and records a `regraded` grade event through the core grade service.
- Completed: add teacher actions on the detailed activity results page for overriding a grade and regrading the selected/latest submitted attempt.
- Completed: add tests for manual override audit events, plugin grading handler resolution, and regrade context assembly.
- Completed: replace the browser-prompt override UI with plugin-specific manual grading panels. Parsons now exposes a manual grading renderer that shows the submitted answer/attempt history beside score and reason fields, and the web gradebook resolves it through the activity definition `manualGrading.rendererKey`.
- Completed: consolidate teacher-facing actions across activity types. **Class overview** is the aggregate report; **Rerun automatic grading** appears only for types that explicitly declare regrading support; **Assess with AI** states whether it will update grades; and **Review and grade** replaces the separate feedback-review/manual-grade entry points. Feedback-capable activities show their answer, structured feedback or rubric, and an editable final grade in the same review surface. Other types use the common review-and-grade page, which now also renders submitted web-design files. Unsupported actions are omitted instead of displayed as “Unavailable.”
- Completed: Programming Exercise automatic regrading reruns current hidden tests in separate private evaluation records without invoking AI, composes the latest rubric score with current component weights, and defers final grading when that rubric score is missing. The batch continues after individual errors. **Assess with AI** separately evaluates the current rubric using the latest saved test result without rerunning tests.

- Completed: shared **Review and grade** exposes retained core activity messages, filtered to the inspected submission when available. Authorized grading staff can read history even after messaging is disabled; review does not renew student presence or permit replies. Message authors may strike their own sent messages while preserving the original text. See [Activity messaging](ACTIVITY_MESSAGING.md).

### Phase 9: Analytics And Research Exports

- Add attempt/grade analytics queries.
- Add identifiable CSV export.
- Add anonymized export.
- Add external student ID support in exports.
- Add course-level research-consent model and first-access consent flow.

### AI Feedback, Grading, And Grade Challenges

The implemented cross-plugin design and remaining hardening work are tracked in `docs/AI_FEEDBACK_GRADING_CHALLENGES_IMPLEMENTATION_PLAN.md`.

- Formative AI feedback starts immediately only when the effective assignment policy is **Formative with automatic AI feedback**. Ordinary Formative never invokes or exposes it.
- Summative AI feedback/grading never starts automatically on submission or through the background-job worker. An authorized teacher explicitly starts it from the gradebook/review workflow.
- Plugins own feedback configuration, rubric/model prompting, structured result validation, sanitized feedback, and deterministic/AI score composition.
- Feedback-capable plugins own a teacher review renderer plus answer-loading/revision validation handlers. The detailed activity gradebook supports one-student review and whole-class previous/next navigation, and teachers may revise narrative feedback without mutating the original evaluation or score components.
- Core retains normal attempts, grades, release, overrides, and audit events and owns the course-wide `GradeChallenge` workflow. Grade challenges are disabled by default on summative course activities and use the General assignment policy plus per-group overrides. When the learner's effective assignment enables them, every released final grade tied to a submitted attempt is challengeable regardless of its source; generated or teacher-authored feedback may also provide a separate immutable target. Turning the setting off blocks new challenges while retaining existing ones. Saving a challenge automatically sends a guarded email to active course-wide grading teachers and active teachers assigned to its section; notification failure is recorded and logged but never rolls back the challenge. The challenge queue shows open records by default and appends upheld/adjusted records after them only when **Show resolved challenges** is checked. It opens the same shared plugin **Review and grade** dialog in place for the challenged learner, so every grade change stays on the existing audited path without leaving the Challenges tab; a separate required response resolves the challenge from the released/current grade and feedback comparison and can optionally notify the student by email.
- Core records append-only `AiFeedbackResearchEvent` envelopes containing trigger identity, model identity, immutable rubric hashes, prompt/schema versions, separate deterministic and AI grading components, failures/retries, teacher revisions, visibility timing, and challenge outcomes. The course-manager endpoint pseudonymizes participant, user, actor, and attempt identifiers by default; consent-aware production export remains Phase 9 work. Learner-facing copy remains neutral about the grading/feedback mechanism.

## Testing Strategy

Core service tests:

- gradebook item creation
- attempt lifecycle
- attempt limits
- grade normalization
- pass/fail thresholds
- late penalties
- grade strategy selection
- audit event creation
- authorization
- archived course restrictions

API route tests:

- gradebook views
- attempt submission
- grade recording
- release/hide grades
- CSV export

Plugin integration tests:

- plugin returns raw grading result
- core normalizes and stores grade
- plugin manual grading UI can submit override
- regrading creates audit trail

Frontend tests where practical:

- teacher gradebook renders course/group filters
- student sees only released grades
- hidden grades remain hidden

## Documentation Updates Required During Implementation

- `README.md`: gradebook API surface and content model
- `docs/PROJECT_MEMORY.md`: durable platform decisions
- `docs/plugin-authoring/`: plugin grading contract and examples
- relevant plugin `README.md` and `PROJECT_MEMORY.md` files when each plugin adopts core grading

### Export security invariants

Both legacy course CSV and activity-result CSV use the shared cell escaper. Student-controlled text beginning with a spreadsheet formula marker, including leading whitespace/control characters, is literal text; numeric score cells remain numeric. PDF/ZIP preparation and rendering follow the aggregate budgets in [answer exports](ANSWER_EXPORTS.md).


### Unified Test review saving

Test review uses one [Save all boundary](TEST_COMPOUND_ACTIVITY_IMPLEMENTATION_PLAN.md#teacher-review-and-grading) for question rubric scores, feedback, item grades, the overall comment, and an explicit total override. Draft totals follow question edits without requiring intermediate saves. Existing saved overrides no longer silently freeze a new rubric edit; deliberate current-draft overrides remain explicit. The atomic save rechecks all versions and preserves audit, partial-grade, historical/read-only, grade-selection, and release behavior.

AI assessment now uses [durable cancellable grading runs](AI_GRADING_RUNS.md). Each Test and the final Keep decision are atomic; cancelled/interrupted batches retain named results and a Keep/Discard decision. Staged grades/feedback remain invisible until publication, even for previously released items.
