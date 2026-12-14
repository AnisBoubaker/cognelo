# Atomic AI grading and interruption recovery

Teacher **Assess with AI** actions (one submission or a class batch) use a durable `AiGradingRun`. Each compound Test is evaluated completely before any of its exercise grades or feedback can replace existing work. Normal completion saves the prepared results; cancellation or interruption asks the initiating teacher whether to keep completed copies or discard the run.

## Teacher experience

- The shared progress dialog shows completed students and a keyboard-accessible **Cancel** button. A copy counts as complete only after every applicable question has succeeded and the Test can produce a complete grade.
- Cancellation stops further requests. The decision dialog names the students with completed grading and those not graded, including the interrupted or failed copy, and offers **Keep completed grading** and **Discard this run**. Existing grades and feedback stay unchanged until Keep or successful completion.
- A provider failure, transport error, or expired browser heartbeat stops the run with the same decision. Reopening the activity report recovers the unresolved run. A fresh heartbeat from another open controlling tab is respected; otherwise a lost browser is detected after 45 seconds. Recovery reads retry after temporary connection errors.
- Keep publishes only complete copies. Discard removes the prepared results from the run and preserves previous grades, feedback, submission state and release settings. Private staged evaluation artifacts remain for audit and are excluded from ordinary reports/history.
- A successful run saves all completed results automatically. The short final database save cannot be cancelled once it commits; the UI disables Cancel while saving. A lost final response is reconciled with the saved terminal status and never repeats grading.
- Templates remain excluded from targets. The optional standalone instruction-persistence checkbox still saves the teacher's instructions independently of the grading decision. Test instructions remain question-owned.

## Persistence and concurrency

`AiGradingRun` is core-owned, cascades with its actor/course/activity, and records the targets, names, status, heartbeat, guidance, and private prepared results. One unresolved run is permitted per initiating teacher/activity. Requests are restricted to the initiating user and recheck current course/section grading permissions. Responses expose only progress, participant names, and safe failures; evaluation payloads never enter the progress DTO.

The browser drives one target request at a time, with a heartbeat every 10–12 seconds. This does not use `BackgroundJob`, a scheduled worker, submission-triggered evaluation, or automatic model retries. A database row lock claims each target once. A repeated request for an already-completed target returns its status. Cancellation changes the durable state under the same lock, so a late provider response cannot reattach its results or start another question. Lease expiry is enforced on reads and before accepting prepared results; no scanner is necessary.

Model calls occur outside database transactions. Preparation captures the attempt, existing grade, and every child revision. A short serializable transaction rechecks those revisions, publishes plugin artifacts, writes all child feedback/grades, recomputes the parent total, and records ordinary grade events plus research/course audit events. Keeping a subset of completed students uses the same transaction for that entire selected set. A stale/reopened/deleted submission, competing regrade, or changed grade rejects the save without overwriting a newer teacher decision. The run remains available to discard. No partial Test is committed, and release flags remain unchanged.

The legacy direct Test AI endpoint also stages every child and commits them together, protecting callers outside the new run UI.

### Programming Homework test grading

The same run controller supports single and batch homework test grading. The server expands a selected teammate to the authorized submitted members of the same team. Each team has one execution claim on its frozen code, one progress stream, and one private staging row. Individual hand-ins have their own claims. A transaction publishes the whole unit, with fresh membership, submission, assignment, reference and grade checks. A selected shared code rubric uses the same unit whether or not tests also run. Within that unit, only the first member’s evaluation assesses the code. The plugin reuses the result after checking the exact shared source and rubric policy. Core publishes the shared rubric once and composes the result with each member’s own components and final override in one transaction. Challenge answers still generate individual assessments when selected. Keep excludes unfinished units and isolation-only diagnostics from an interrupted run. Normal completion can record a required review instead of a grade. Discard deletes staged test payloads. Single cancellation discards immediately. Previously accepted Judge0 jobs may finish in the sandbox, but late responses cannot publish an interrupted unit.

The progress dialog’s **Show details** control displays up to 100 recent messages for the current unit, with timestamps, case names, functions and test outcomes. The details are available only to the authorized grader. A saved test-context revision is checked at publication. A successful assisted rerun can resolve the exact unchanged isolation review atomically with the new results. Interrupted reports retain the plan so remaining cases are visible as Not run. The service rechecks cancellation between test cases and while a runner request is in flight.

## Plugin contract

Plugins may register `aiFeedback.additionalActions.list/evaluate` for component-specific assessment. Core validates localized descriptors and eligible attempt IDs against the current authorized roster, exposes them in the report Activity actions menu, and stores the chosen `actionId` in existing run guidance. Creation and each target preparation revalidate availability. The evaluator receives server-loaded `currentFeedback` so it can preserve unaffected components. Compound Tests reject standalone action IDs. Full assessment retains its existing behavior.

Core also exposes these actions in each eligible student's row menu. The row action sends only that row's eligible current submitted attempt to the same durable run; it never forwards the class target list. Optional localized `participantMessages` supply the individual confirmation with a `{name}` placeholder; otherwise the host uses its ordinary grade-impact confirmation. Ineligible/formative rows omit the action, and an unresolved run disables duplicate starts. The activity-wide menu retains its scoped batch targets.

An action result may set `preserveFinalGradeOverride`, `synchronizeSharedGrading: false` and `allowUngradedFeedback`. The host then retains an explicit teacher final override, skips shared-component propagation and, when no contributing grade is complete, stores audited feedback on the submitted attempt without creating a synthetic grade. Ordinary feedback-only plugins still require their existing grade. Unselected historical attempts cannot replace override feedback. Homework uses these policies for challenge-answer assessment; [evaluation flags](EVALUATION_FLAGS.md) remain separate, staff-only and nonblocking.

`aiFeedback.evaluateAttempt` accepts `deferPublication: true`. Supported providers save successful private artifacts with status `staged`, which every ordinary history/report fallback excludes. `aiFeedback.publishEvaluation` validates the exact activity, core attempt and feedback reference and promotes that artifact through the host's neutral transaction executor. Deterministic no-answer feedback may have no artifact. Plugins without this explicit capability cannot enter cancellable grading. Programming Exercises, MCQ and Programming Homework implement it; ordinary formative evaluation remains unchanged.

For activities declaring shared grading components, a kept batch writes all prepared individuals before synchronizing shared scores in the same transaction. Existing individual overrides remain intact.

Team-menu runs retain the section and team IDs in run guidance. Creation, preparation and the final Keep/finish transaction recheck membership against the activity’s assigned grouping. The component choices, eligible attempts and examples remain team-scoped through the setup dialog. Edited team-run instructions apply to that run.

The host never updates plugin tables directly, deletes immutable model evidence, runs code during publication, or stores private provider credentials in a run. Submitted answers and authored configurations remain untouched.

## Migration and verification

Shared Homework grading uses the staging table from `202612130001_staged_test_results` and the existing grading run table. The same storage holds rubric-only unit results pending the teacher’s publication decision. `homework-test-grading-cancel.spec.ts` exercises local Judge0 with individual and shared hand-ins, verifies a single suite per team, and checks Keep, Discard and the single-review progress panel.

Migration `202610310001_atomic_ai_grading_runs` adds the core run table and indexes idempotently. Apply through `npm run db:migrate:all` and restart application services so they load the generated client. There are no environment-variable or execution-service changes.

`atomic-ai-grading.spec.ts` uses disposable local records and a controlled model endpoint to verify mid-Test failure, cancellation with an in-flight response, named lists, Keep, Discard, expired-session recovery after reload, hidden staged results, student rejection, optimistic conflicts, mobile layout and keyboard cancellation. `test-coding-ai-grading.spec.ts` verifies successful atomic publication with question-specific templates; `guided-ai-grading.spec.ts` covers standalone guidance/exclusion. Core preparation and plugin tests cover deferred publication, cancellation checks, common transaction use and stale-grade rejection. No production browser tests are permitted.
