# Cognelo scalability and exam reliability

**Open engineering plan.** Start with the time between a student's last edit and safe navigation. In parallel, isolate password verification so a sign-in burst cannot stall students already working. Measure both again with a class signing in, writing code, running tests and submitting together.

**First milestone.** Demonstrate that 80 students can complete an exam with every accepted answer intact. Treat larger cohorts as experiments until repeated tests establish capacity. The changes below remain proposals.

## What makes an exam slow

| Student experience | Current behavior in 0.15.6 | How to tell whether it improved |
| --- | --- | --- |
| Sign-in spins and other pages stall | Password comparisons share the API's JavaScript thread. Login protection also needs a database transaction. | Measure login failures and latency of an existing session during the same burst. |
| Previous and Next stay disabled | Each code change queues a full answer. The Test sends saves one at a time and blocks navigation while any are pending. | Measure the interval from the last edit to safe navigation and verify the restored answer. |
| An exam takes a long time to reopen | Access, course and group data, the Test runtime and draft restoration depend on several requests. | Trace from the click to the first editable question with the correct draft. |
| An open exam keeps the API busy | Access and presence, SEB, activity details, solution availability, grades and Test runtime refresh independently. | Count requests, database statements and bytes per active learner per minute. |
| Run stalls or the connection warning appears | A run needs the API, database and Judge0. A failed session check can show a warning while the activity remains mounted. | Record where a run stopped and distinguish a rejected session from an unavailable service. |

**Why short requests can still produce long waits.** At four changes per second, a serial save taking over 250 ms falls behind. Sixty such editors produce 240 changes per second. The browser queues the excess. Even a successful response for every write can leave navigation disabled long after typing stops. Separately, six requests every 20 seconds across 80 open Tests amount to 1,440 requests per minute before typing, focus events, time sync or code execution.

## First changes to evaluate

### 1. Protect the latest answer and unblock navigation

- [ ] For full replacement drafts, keep one save in flight and only the newest unsent snapshot **per learner, attempt and question**. Preserve all files and blanks in that snapshot. Never combine independent questions or discard ordered actions, submissions or audit events.
- [ ] Compare immediate saving with a short delay that groups edits. Bound the time to a durable save during continuous typing. Flush the latest edit when changing pages, entering review or submitting. Show **Saving**, **Saved**, **Retrying** and **Unsaved** with the last confirmed save time.
- [ ] Track a revision and request identity. A delayed response must never mark a newer edit saved. Resolve ambiguous timeouts by checking the accepted revision. Detect stale tabs, reopened attempts and conflicting writes before retrying. Use bounded retries with backoff and jitter for transient failures.
- [ ] Keep the editor mounted and preserve unsent work across a temporary disconnect. Warn before a risky reload where the browser permits it. Restore the confirmed answer before accepting edits. A failed draft load must never overwrite work with starter code. Keep answer persistence separate from [editor undo history](EDITOR_UNDO.md).
- [ ] Initially allow page changes once the latest relevant edit is confirmed. Evaluate navigation during a save only if the host can retain, retry and visibly identify an unsaved question after it unmounts. Final review must match the persisted answers. Race the last edit against manual submission, expiry and recovery.

Follow an edit from the [programming editor](../packages/plugin-activities/plugin-coding-exercises/src/web/coding-exercise-activity-view.tsx) to the [Test save queue and navigation controls](../apps/web/src/components/test-activity-view.tsx).

### 2. Reduce database work for each save

- [ ] Trace the [item save route](../apps/api/src/app/api/courses/%5BcourseId%5D/groups/%5BgroupId%5D/activities/assigned/%5BactivityId%5D/test/items/%5BtestItemId%5D/route.ts) through [Test execution](../packages/core/src/test-execution.ts), [group access](../packages/core/src/groups.ts) and [course visibility](../packages/core/src/course-content.ts). Count repeated membership, participant, content tree, exception and activity reads.
- [ ] Build one request-scoped authorization context. Fetch just the required assignment, question and attempt fields. Reuse the verified activity type to serialize the response. Measure a small revision acknowledgement against returning a full answer and resending unchanged configuration.
- [ ] Preserve current enrollment, ancestor visibility, exceptions, IP and SEB checks, resume rules and server deadlines. Recheck mutable state at the write boundary, including the submission claim. Keep the transaction short and retain the lock that protects finalized answers. Test policy changes during a save.
- [ ] Inspect query plans, lock waits and pool acquisition time before introducing indexes, larger pools or shared caches. A cached decision must never grant access after revocation. Follow the [security boundaries](SECURITY_BOUNDARIES.md).

### 3. Keep sign-in bursts from blocking active exams

- [ ] Compare a bounded password worker pool with a compatible asynchronous native implementation. Size concurrency from available CPU, measure queue delay and reserve capacity for active sessions. Preserve hash strength, existing hashes, unknown-account work, session verification and revocation.
- [ ] Shorten [rate-limit transactions](../packages/core/src/rate-limits.ts). Evaluate moving expired-bucket cleanup off the login path while retaining correct atomic expiry and increments across processes. Never hold a database connection while waiting for password work.
- [ ] Exercise shared campus addresses, separate browser and SEB sessions, and retries. The existing source limit is 200 requests per minute. Two sign-ins each for 100 learners can use that entire allowance. Distinguish expected throttling from server errors. Preserve account protection, trusted proxy handling and `Retry-After` [semantics](SECURITY_BOUNDARIES.md#authentication-and-browser-requests).

### 4. Make opening, refreshing and reconnecting cheaper

- [ ] Trace [assigned activity entry](../apps/web/src/app/courses/%5BcourseId%5D/groups/%5BgroupId%5D/activities/assigned/%5BactivityId%5D/page.tsx) through draft restoration. Prioritize authorized content, timing and the active answer. Defer unrelated history, grades and authoring data. Parallelize independent reads and avoid fetching the same draft twice.
- [ ] Prototype one lightweight refresh with change versions for access, content, timing, messaging and grade release. Fetch details only on changes. Merge overlapping focus and timer requests, stagger clients and prevent slow responses from replacing newer state.
- [ ] Preserve [live updates](ACTIVITY_ASSIGNMENT_EXCEPTIONS.md#live-updates-and-teacher-notices) within 20 seconds and on focus, [presence](ACTIVITY_MESSAGING.md#live-controls-and-presence), [content closure](ACTIVITY_CONTENT_ACCESS.md), [entry audit semantics](ACTIVITY_LOGS.md) and [SEB exit](SEB_EXIT.md) after manual or automatic submission. Keep server-side enforcement independent of polling.
- [ ] Retain the current activity through temporary failures. Distinguish a confirmed unauthorized session, a transport failure, invalid startup data and server overload. Bound request waits and coordinate retries so a reconnecting class cannot start another synchronized burst.

### 5. Keep code runs and submissions available under load

- [ ] Time the entire Run action, separating access checks, reservation, language discovery, dispatch, queue wait, compilation, execution, polling and result persistence. Test simultaneous single-file and multi-file programs. Evaluate short-lived language metadata caching per runner with invalidation on configuration changes.
- [ ] Bound concurrent work per runner and protect fairness across classes. Show queued and running states and safe recovery after a timeout. Reconcile an uncertain run before repeating it. Preserve practice allowances and [Judge0 failure handling](../packages/plugin-activities/plugin-coding-exercises/docs/REFERENCE.md#judge0-integration).
- [ ] Keep answer saves and final submission responsive when the runner is slow. Test deferred and immediate grading separately. Freeze eligible work exactly once, preserve the original submission time and provide a durable receipt. After expiry, only eligible server-saved state can be finalized. Verify [Test recovery](TEST_COMPOUND_ACTIVITY_IMPLEMENTATION_PLAN.md#timeout-recovery) with the browser closed.

## How to measure capacity

Build a repeatable load suite for **local or isolated preproduction only**. Use synthetic identities, generated answers and isolated integrations. Combine scheduled API traffic with browser tests for actual button states, editor restoration and time to first interaction. Verify the real SEB client separately. An API session fixture cannot establish native browser behavior.

| Scenario | Workload and checks |
| --- | --- |
| Arrival | Compare 80 concurrent sign-ins with arrivals over 10 and 30 seconds. Probe the clock and existing sessions throughout. Separately measure already-authenticated launch, SEB configuration, opening and starting. |
| Sustained writing | Keep 80 attempts open. Have 60 learners make 30 changes at 333 ms intervals, then repeat with 90 changes at 250 ms. Include background refreshes. Record queued edits at stop, navigation delay and byte-for-byte readback of unique final drafts. |
| Mixed classroom | Run 50 typists, 20 simultaneous program executions and 10 reloads. Compare a controlled runner with a real isolated compiler. Include the teacher dashboard, live time extensions, messages and participants joining late. |
| Failures and deadlines | Delay or drop acknowledgements, interrupt connectivity, reopen a session, revoke access and slow the runner. Race manual submission, retries and automatic expiry. Verify receipts, preserved work, attempt counts, exit links and grade privacy. |
| Scale and duration | Repeat at 100, 200 and 500 learners, then with overlapping courses and a full exam duration. Record which limit is reached first, how quickly queues drain and whether ordinary course traffic still works. |

Record offered and completed work separately. Schedule edits independently of server speed so a slow system cannot lower its own test load. Compare like-for-like builds, data volumes, resource limits and network conditions. Repeat runs with cold and warm caches. Report counts, median, p95, p99 and maximum by phase, including failures and timeouts.

**Proposed release checks.** Make a repeatable exam workload part of release validation. Reject lost acknowledged answers, wrong restored drafts, duplicate attempts or submissions, unauthorized access and late writes. Require legitimate traffic within configured limits to complete without unexpected errors. As an initial target for discussion, aim for p95 under two seconds from the last edit to safe navigation and under five seconds from opening an authenticated Test to editing. Agree on sign-in, run and submission budgets from repeated measurements before declaring a supported cohort size.

## Evidence to collect and decisions to revisit

Correlate client timings with request IDs, proxy response status and duration, API event-loop delay, CPU, memory, database pool waits, query counts, locks and runner queue depth. Track the age of the oldest unsaved edit. Keep answers, credentials, SEB keys and personal data out of performance telemetry. [System error codes](SYSTEM_ERRORS.md) classify symptoms. They cannot alone identify the source of a minute-long wait, a dropped connection or a failed run.

| Open question | Experiment that would guide the decision |
| --- | --- |
| Would more API processes help? | Compare one and multiple processes under identical CPU and total connection budgets. Include every process's password workers and [background jobs](BACKGROUND_JOBS.md). Verify shared limits, job ownership and idempotency after a restart. |
| Which traffic needs isolation? | Run grading, AI tasks, exports and reports alongside exam traffic. Compare bounded background concurrency with separate workers. Reserve database and CPU capacity for active learning and submission. |
| Would server push help? | Compare versioned polling with push plus reconnect and polling fallback. Measure fan-out, policy freshness and the cost of reconnecting an entire class. |
| Where should capacity grow next? | Compare database, API and runner saturation independently. Increase one resource at a time. Retain a change only if it improves learner outcomes without moving failures to another operation. |
| Do improvements carry over to the rest of Cognelo? | Repeat the same measurements for opening large courses, browsing activity banks and reviewing a full gradebook. Check for per-row queries, repeated permission checks and large responses. Compare pagination and smaller projections with the current screens. |

**Maintaining this plan.** Add each idea at the step it affects. Record the observed symptom, hypothesis, smallest comparison, success measure and correctness risk. Mark a task complete only with a link to its implementation and regression test. Summarize rejected options and what evidence would justify reconsidering them. Keep environment-specific results and incident records private.
