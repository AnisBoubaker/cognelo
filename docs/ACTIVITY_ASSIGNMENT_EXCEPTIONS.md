# Activity assignment exceptions

Course managers open **Settings** from a course content row or the activity report’s **Activity actions** menu. The top tabs group General, Group assignment, Exceptions, IP addresses and AI settings. Opening settings from a specific section selects it in Group assignment and Exceptions. The same section stays selected across both tabs.

## Editing exceptions

Choose **Exceptions**. The tab shows the number of exceptions across assigned sections, and the section selector shows counts for the individual sections. If the activity is unassigned, use **Group assignment** to assign it first.

1. Use **+** beside Student exceptions or Team exceptions. Search by name or email for a student, or by team or grouping name for a team. Hidden groupings are eligible. Select a result to add it to the draft.
2. The list shows the first changed setting and how many more the exception contains. Select a row to see the full settings alongside the list. On narrow screens use **Exceptions** to return to the list.
3. Check only the fields to replace. Each row shows its inherited value and source. An active row opens its own controls and keeps the prior value visible for comparison. For example, a student can inherit 30 minutes from a team and receive an individual override of 40 minutes. Clearing the override restores the current inherited value.
4. Use the team arrows to change priority. Team rules show the section baseline because members can belong to different additional teams. Student rules also account for the student's matching teams, including draft priority changes.
5. **Save settings** applies all edits, removals and ordering changes together. **Cancel** discards the draft. Saving from a report preserves its selected tab and section.

Load/save failures appear in a focusable alert after the current settings panel. Once the request finishes, the dialog scrolls that error into view and focuses it, including repeated failures with the same message. The selected tab, unsaved settings and existing close/cancel behavior are retained. This applies to activation rejection and other settings errors across activity types and entry points.

## Precedence and fields

Resolve each setting independently: **General → section override → matching team exceptions → student exception**. Teachers order team exceptions with the highest priority first. When several matching teams replace the same setting, the first wins; unchecked settings continue inheriting from lower-priority rules. An individual's selected setting always wins over teams, regardless of list position. Explicit null dates/time limits and false switches are replacements, not inheritance.

Every section override is also available on an exception. Staged activities additionally expose independent stage deadline/duration/late-policy fields through optional `submissionStages` partial maps. Supplied stage fields override the lower-priority value; omitted fields inherit and explicit null clears a date/duration. These maps do not add or consume entries in the legacy `overrideFields` enum. See [submission-stage scheduling](ACTIVITY_SUBMISSION_STAGES.md).

The existing common overrides are:

| Override | Behavior |
| --- | --- |
| Available from / until | Replace or clear either assignment date. |
| Time limit | Replace minutes or disable timing. |
| Visibility | Replace activity visibility; a hidden ancestor folder still hides its descendants. |
| Safe Exam Browser | Require or waive SEB for ordinary summative work; staged activities override it separately within each stage. |
| Grade challenges | Permit or prevent new challenges on released summative grades/feedback. |
| Points possible | Set the normalized grading scale. |
| Grading | Points or pass/fail, including its threshold and denominator. |
| Attempts | Unlimited, until due, or a maximum count. |
| Grade strategy | Latest, first, best, or weighted average with optional drop-lowest. |

The last six categories are summative-only. Switching to formative removes their override selections from both section and exception settings. Assessment mode remains General-only, and folder placement remains controlled by the content tree. Grade release, legacy gradebook lateness grace, activity configuration, and Test child authoring are not exception fields because they are not section overrides in this dialog.

The [Safe Exam Browser quit password](SEB_EXIT.md) is an activity-wide setting. Section and student exceptions determine whether the learner must launch SEB.

[IP address controls](ACTIVITY_IP_CONTROLS.md) are General-only, shared across sections and evaluated by core.

[Release solution](ACTIVITY_SOLUTIONS.md) is General-only and shared by sections, like messaging. Summative solutions require the independent section grade release as well.

[Hide activity content when no further attempts are allowed](ACTIVITY_CONTENT_ACCESS.md) is also General-only. It uses each student's resolved attempts, duration, and Until date; additional attempts or extensions may restore access. Grade release does not bypass closure.

Targets are section-local: exactly one team or student enrollment per exception, at most one exception per target per assignment. Team membership is resolved at use time, including memberships in hidden groupings. Moving into/out of a team changes live policy resolution without copying settings onto students. Pending student enrollments may receive exceptions; teachers and TAs cannot be student targets.

## Enforcement and academic history

Core resolves policy for learner content visibility, assigned-activity detail and plugin access, availability/SEB checks, attempt limits, due-date lateness, grading normalization/selection, manual-grade defaults, regrading, student grade reports, and challenge creation. Manager Student view uses the section policy rather than impersonating an arbitrary student. Learner responses expose their effective values, never the exception list or its private team/student targets.

Unsubmitted attempts resolve their effective settings live, including a compound Test parent. For timed work, the deadline is the earlier of the original start plus the latest effective total minutes and the effective **Available until** date. Resolve precedence first: a student exception may extend or clear an earlier section/team date. Increasing minutes cannot extend past the effective Until; extending or clearing Until cannot extend past the duration limit. Shortening either may expire the attempt immediately. Clearing Until leaves the duration limit; disabling timing removes the countdown without changing ordinary untimed availability policy. Standalone and compound Test countdowns share a fixed `hh:mm:ss` display, including zero-padded hours below one hour (for example, `00:05:09` or `02:15:00`). The initial limit/manifest remains unchanged and submission records `submittedTimeLimitMinutes` and `submittedAvailableUntil` separately; later settings edits do not alter submitted attempt timing. Older submitted attempts without an Until snapshot retain their original duration-based history. Other access controls apply on each request. Exception edits do not rewrite historical grades or grading events automatically; subsequent grading/regrading uses the current effective policy. Explicit teacher-entered grade overrides retain their supplied score/maximum. Existing challenge records survive disabling new challenges.

Settings saves validate the final availability window for every currently affected participant; an empty team's window is validated against the section policy. An invalid window or target rejects the complete transaction, including General edits. Subsequent membership changes do not rewrite or prevalidate activity rules; normal access checks continue enforcing the resulting dates.

## Live updates and teacher notices

Assigned learner pages refresh policy every 20 seconds and on focus, including pages blocked by an attempt limit. Added attempts become available without reloading. The host refreshes access, visibility, SEB, and standalone attempt availability/timing; the Test runtime refreshes its timing and availability while retaining unchanged child objects and restoring/reconciling responses when authored content changes. Ordinary writes always resolve current server policy. A newly timed standalone activity still requires its explicit start if there is no started core attempt.

At zero the standalone host rechecks the combined server deadline before requesting the ordinary plugin submission. Countdown, answer-write guards, and finalization use the same duration/Until calculation, including expiry exactly at the closing timestamp. Core timeout finalization rejects a deadline that is no longer expired after a duration/Until extension, clearing Until, or disabling timing. Automatic compound Test submission sends `onlyIfExpired`; the route checks live timing before claiming submission or running child graders and returns the still-active runtime if time remains. An already accepted final submission continues through its existing finalization path. Countdowns advance from server-reported remaining seconds using monotonic elapsed time, so an incorrect device clock cannot expire work early. Deferred or failed automatic Test submission retries wait at least 20 seconds. There is no scheduled server submission: authorized teacher results/gradebook reads recover expired Tests after a 30-second grace, resolving current exceptions again and preserving saved responses as submitted-ungraded work. See [Test timeout recovery](TEST_COMPOUND_ACTIVITY_IMPLEMENTATION_PLAN.md#timeout-recovery).

When a settings save finds answering students (the activity messenger's 45-second presence window, excluding completed/deleted attempts), it returns `ACTIVITY_SETTINGS_ACTIVE_STUDENTS` with the active count before changing data. The teacher can cancel, apply without a notice, or enter an optional message for all currently answering students in the save's activity/section scope. Presence and this warning remain active when messaging is disabled. Optional notices require the resulting activity-level [messaging setting](ACTIVITY_MESSAGING.md) to be enabled (enabling can include a notice; disabling cannot). Notices retain existing teacher messaging permissions; the warning returns `canNotifyStudents`, and a course designer without that scope gets confirmation without a message field. Confirmation uses `confirmActiveStudents`; `studentMessage` is trimmed and limited to 4,000 characters. The settings change and in-app broadcast share one database transaction. Invalid settings roll back the message too. This does not send email. Students can still read their own stored conversation when a live availability/visibility/SEB change closes activity access; reading that history does not renew answering presence.

Question prompts, answer keys, Test composition, and plugin-private tests can also change during active attempts through [audited live authoring](LIVE_ACTIVITY_AUTHORING.md). Submitted history remains stable; regrading and mode conversion remain explicit workflows.

## API and persistence

`GET /api/courses/:courseId/activities/:activityId/assign-all-groups` returns each section's `students`, `teams` (including grouping titles and member enrollment IDs for the inheritance preview), and ordered `exceptions` alongside the existing assignment settings. It remains course-management-only. The activity-settings UI sorts section tabs and the corresponding section selector in ascending natural alphabetical order using the viewer’s locale (for example Gr01, Gr2, Gr10); the first section in that order opens when there is no selected section. Sorting never changes group identities or assignment values. Roster permission alone does not grant activity-settings access.

The existing POST accepts `groupAssignments[].exceptions`. Each entry uses `teamId` or `participantId`, `overrideFields`, and the same values as a section override. The array is ordered highest-priority first for teams. Omitting `exceptions` preserves existing rules for older clients; sending `[]` removes them. Values for unchecked fields may be retained for editing, but never affect policy. Formative-mode pruning still applies when an older client omits exceptions.

`ActivityAssignmentException` stores assignment/target foreign keys, array-derived priority, and validated JSON settings. Unique constraints prevent duplicate targets; database checks enforce exactly one target and nonnegative priority. Core verifies that targets belong to the assigned section and are students. Saves replace the assignment's exceptions and append `activity_assignment_exceptions_updated` audit snapshots in the same transaction as assignment, content visibility, and gradebook updates.

Deleting a team/grouping removes its team exceptions. Unenrollment removes individual exceptions and team memberships. Unassignment, activity deletion, and section deletion cascade their exception rows; moving a deleted section's roster does not transfer rules. Renaming a team preserves its rules through the stable team ID. Duplicating an activity creates an unassigned draft and does not copy exceptions. These rules customize individual execution; they do not implement shared team submissions.

Migration `202610120004_activity_assignment_exceptions` is additive and leaves existing assignment/grade data unchanged. Apply with `npm run db:migrate:all`, regenerate Prisma clients, and restart running API processes before exercising the new relation. The standard deployment migration/backup workflow remains unchanged.

## Verification

- `packages/contracts/src/activity-assignment-exceptions.test.ts`: target cardinality, duplicate targets, and bounded inputs.
- `packages/core/src/activity-assignment-exceptions.test.ts`: field-level priority, participant/assignment isolation, student precedence, explicit null/false, all override categories, formative restrictions, and invalid stored settings.
- `packages/core/src/activity-timing.test.ts`, `test-execution.test.ts`, and `activity-settings-live.test.ts`: live deadline changes, stale expiry protection, and confirmation/message boundaries.
- `tests/e2e/timed-availability-deadlines.spec.ts`: real standalone/Test countdowns for General, section, hidden-team, and student Until precedence; live extension/clearing, stale submission protection, preserved answers, automatic closing-time submission, and fixed submitted deadlines.
- `tests/e2e/live-test-settings.spec.ts`: compound runtime refresh, stale automatic submission, and submitted timing preservation.
- `packages/core/src/gradebook.test.ts`: effective attempt limits and due-date inheritance through team and student rules.
- `tests/e2e/activity-exceptions.spec.ts`: search, inherited team values, real editor Save/Cancel/reorder/reopen, desktop and phone navigation, live deadlines, optional notices and cancellation, draft preservation, extra-attempt refresh, submitted timing preservation, all ten override fields, learner access and grading, private targets, membership changes, cleared dates, atomic rejection, legacy omission, formative pruning, and deletion cascades.

The browser scenarios belong to `@regression` and use disposable MCQ fixtures with real API/database integration, without AI or sandbox runners. See [browser test instructions](../tests/e2e/README.md) and [student groupings](STUDENT_GROUPINGS.md).

## Reopened submissions

[Reopening the last submission](SUBMISSION_CONTINUATION.md) preserves its original start but resolves the current effective policy again. Extensions or team/student exceptions added after submission apply to the resumed work, including on compound Tests; reopening itself never adds time or changes assignment settings.

## Finalization after the deadline

The assigned dispatcher rechecks the effective deadline after reading an unsafe request body. Expiry-allowed plugin routes reconstruct input from saved server work through `expiredAttemptInput`; they cannot accept new answers/code/files after expiry. New homework uploads and draft deletion obey the ordinary write cutoff. This prevents slow request bodies from extending an attempt. See [Security boundaries](SECURITY_BOUNDARIES.md).
