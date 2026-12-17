# Browser user flows

`subjects-list.spec.ts` covers French alphabetical and numeric ordering, row-menu navigation, mobile and keyboard access, cancellation, deletion, and separate bank and course blockers. It also checks a stale confirmation and a teacher’s picker-only access.

`parsons-authoring-preview.spec.ts` checks course/bank Preview placement after Concepts, local moves/check/reset, hidden-panel keyboard isolation, unsaved/saved prompt retention, French mobile navigation and absence of preview writes.

`activity-authoring-sections.spec.ts` checks shared sections across MCQ, Parsons, Web Design, Programming Homework, Test and generic activity shells, including Save/Cancel/reload and desktop/mobile navigation.

`automatic-activity-targets.spec.ts` checks concepts/skills selected from saved descriptions and private solutions in course and bank editors, legacy titles and stable IDs, review before persistence, Save/Cancel, overwrite confirmation, cancelled late responses and rejected unauthorized/forged requests. It uses an isolated local model fixture and disposable owner preferences.

`student-course-export-rights.spec.ts` covers site-wide terms and teacher edit locks, teacher overrides/inheritance and watermark Save/Cancel, stale/direct write denial, translated first rights files, copyright and watermark checks on every generated PDF page, unchanged original PDFs/academic records, and mobile containment. It restores its temporary site policy and uses only an isolated local/preprod database.

`student-course-export.spec.ts` checks default-off teacher activation and save/cancel, learner-only downloads, multiple enrollments/section folders and dual-role isolation, nested/hidden content, printable links, original file integrity, Homework frozen source/assignment PDFs/original provided ZIPs and staged-feedback exclusion, feedback release, saved compound Test answers, pre-start/closed exam privacy, read-only attempts, mobile containment and cancellation of late downloads. It uses Poppler's `pdftotext` (also required by material PDF preparation) to inspect real archive PDFs. Run only against a local or isolated preprod database.

`text-fullscreen.spec.ts` checks Text material fullscreen on desktop/mobile, both editing modes, viewport bounds, retained drafts, long-content scrolling, close/Escape, body-scroll restoration and saving.

`coding-multiple-files.spec.ts` checks default filenames, inline add/rename/remove, per-file references, real separate C translation units, Python modules, full-screen navigation, autosave/reopening, cross-file annotation undo and blank partial credit, Test submission/regrading, retained source after file renames, legacy single-file regrading after workspace conversion, released reports and shared teacher-review conflicts. It also verifies TypeScript imports from unvisited files without an initial draft write. Existing single-file suites run alongside it.

`coding-files-coverage.spec.ts` checks a shared run allowance across multiple blank files, public examples and personalized input, cancellation, stale/unknown file rejection, exhaustion, a new attempt and reopening. It also runs a multi-file project in teacher Student view and verifies that preview creates no academic or execution records.

`coding-multifile-generation.spec.ts` generates and saves tests for current, unsaved C blank completions across separate files in course and bank authoring, plus ordinary single-file and single-file blank controls. `coding-ai-generation-coverage.spec.ts` exercises multi-file generation through the real route and runner: retries retain passing cases, partial results survive failed corrections, Add rejects duplicates while Replace permits them, private cases stay protected, and a truly invalid C project reports a compilation failure. Callable C regressions verify that all-failing generated harnesses enter correction and duplicate `main` definitions can return template guidance without blaming the reference. Both use an isolated local model fixture.

`coding-blanks-coverage.spec.ts` submits an untouched blank question inside a Test and verifies zero credit without running or exposing the private reference or requesting teacher review.

`test-deferred-runner-submission.spec.ts` covers the default-on Test setting and its Save/Cancel behavior, manual and expired submission without Judge0 or Web Design executions, ordinary MCQ grading, later teacher grading, and immediate grading when the setting is off. It uses only an isolated local/preprod database and runners.

`coding-template-placement.spec.ts` checks the mounted Solution tab, execution CPU display/persistence, horizontal files and left editor sections, draft retention, marker placement/moving, dedicated test-only files, desktop/mobile layout, long-code growth without inner vertical scrolling, and real code/blanks grading with fixtures outside the entry file. AI generation coverage also compiles and saves a selected non-entry fixture file.

`coding-blank-grading.spec.ts` covers equal partial credit for missing and syntax/compile-invalid Python/C blanks, the combined/isolated interaction conflict, generic review/release gates, stale final-grade protection, teacher resolution, current-test regrading, private substituted output, and Test-question resolution/reopening. All executions and academic fixtures are local.

`coding-authoring-layout.spec.ts` checks cross-tab public/private/Concepts draft saving and reload, generation-action visibility, rubric add/discard and desktop/mobile containment across the programming authoring panels. It captures all panels for visual inspection.

`coding-test-management.spec.ts` checks overview and editor navigation, focus restoration, editing hidden weights and identifiers, failure diagnostics, Save/Cancel, and mobile layout with real local reference validation.

`coding-grading-general.spec.ts` checks General component switches/weights and keyboard navigation, persistence, blank-zero/ordinary-unlimited defaults, full runner hiding, per-run confirmation/cancellation/countdown, concurrent last-run reservation, forged scope rejection, reload/new-attempt/reopening behavior, independent Test-question budgets and new sittings, final submission after exhaustion, and rubric-only manual grading with disabled retained cases and re-enablement validation.

`coding-blanks.spec.ts` checks teacher answer-format selection, in-place highlighted blank authoring with multiline selections disabled, syntax-colored fixed learner code, equally sized single-line fields with right-edge mouse dragging, real touch dragging, keyboard resizing, fixed heights and bounded widths, visually separated prompts/answers, private reference editing, text undo, unmarking without deleting code and persistence, equivalent completions against real Judge0 tests, authoritative source reconstruction, stale-template rejection, autosave/reload, desktop/mobile containment, submission/reopening and compound Test answer review/submission.

`activity-report-menu.spec.ts` checks the shared three-dot menu across all available activity types, visible contextual Back navigation, settings opening, disabled actions, section-staff permissions, keyboard focus/navigation/dismissal, mobile containment and internal menu scrolling. Existing activity tests open the report menu through `openActivityReportActions` before selecting class-wide actions.

`homework-batch-actions.spec.ts` checks confirmed/reasoned class-wide generation recovery and cancellation, current-reference adoption, frozen file/timestamp retention, no new file hand-in or answering attempt, section/staff/student boundaries, stale previews and idempotent receipts, common/separate team generation, retained answer history and grade withdrawal, mobile confirmation and cancelled-dialog safety. Its AI provider and course are isolated local fixtures.

`homework-rubric-grading.spec.ts` verifies Grading-tab draft/guidance independence, manual rubric save and released learner details, long criterion feedback through teacher editing, AI artifacts and database/released-result round trips, exact filename/line citation instructions and privately numbered submitted source, mobile containment, deterministic release blocking for partial components, real rubric generation and authorization, cancellation/late-response isolation, team code propagation with individual answers/overrides, and staged batch discard/atomic publication. It uses isolated local AI connections and creates no production data.

`homework-question-assessment.spec.ts` covers Grading threshold/mode persistence, individual assessment targeting only one of two eligible students, individual confirmation/cancellation and ineligible-row omission, challenge-only class assessment with preserved code scores, mean/equality/any-answer flags, core warning icons beside graded and ungraded rows, keyboard/Escape/touch/mobile detail, published-feedback storage before grading, final-override preservation, unsupported action rejection and learner privacy/denial. Its provider and course are disposable local fixtures; production and the user's manual preprod data are untouched.

`evaluation-flag-decisions.spec.ts` confirms/clears/resets automatic Homework warnings and manually flags MCQ results without a detector. It verifies required reasons, graded/ungraded decisions, teacher-source icons, persistence through AI reassessment, stale concurrent saves, unchanged grades/release, private research/audit before/after data and pseudonymization, student/section-scope denial, and new-submission identity after reopening. The controlled model and all accounts/data are isolated local fixtures.

`homework-grading-navigation.spec.ts` covers General and conditional Code rubric / Challenge questions tabs, component selection, zero-point questions staying visible, contribution fields together in General with complementary weights and a 100-point total, question rubric/warnings grouped together, retained instructions/warnings across disable/re-enable, unified Save/Cancel/reload, unchanged question-generation mode, no deferred Tests tab and mobile containment. Desktop/mobile screenshots support visual review.

`activity-creation-defaults.spec.ts` creates fresh bank/course activities and course/bank Test children through the real pickers. It checks empty descriptions, prompts, solutions, starter files and programming sample tests, reload persistence, and the retained MCQ syntax example. It uses disposable course/bank data and requires no AI or execution runner.

`homework-submission-guide.spec.ts` checks numbered one/two-stage learner guidance, absent/applicable durations and deadlines, original upload clocks, an earlier global cutoff, live question-mode changes, conditional SEB text and desktop/mobile layout. The activation scenario also checks active answering time, continuation after deactivation and navigation to the question form without resetting its original start.

The guide keeps the challenge action visible while unavailable. Homework readiness assertions must wait for it to become enabled; unavailable/failed question generation keeps it disabled.

`homework-answer-submission.spec.ts` checks that server failures show the shared support code in notifications and message history while preserving answers and permitting a retry.

Mocked HTTP 5xx recovery checks use `SYS-001` and verify that raw diagnostics stay hidden, including file previews, profile-policy loading and rubric guidance/generation.

`work-inspection.spec.ts` checks pre-submission MCQ/code/file work, private Parsons state, active Test question selection, Homework preparation/frozen-file previews and stale keys, read-only behavior, saved-response refresh, keyboard/mobile containment, and explicit progress-load failure/Retry.

`coding-activity-progress.spec.ts` covers graded work with legacy empty/whitespace/starter/unchanged-code drafts, genuine later work and numbered started attempts alongside an earlier grade. It also verifies that initial editor loading creates no draft and real typing saves normally.

`activity-logs.spec.ts` checks shared core and pre-attempt Homework history, tied-timestamp pagination, private-field exclusion, section-staff boundaries, Logs editor return links, desktop/mobile layout, cancellation/reset reason prompts and stale-target rejection. `homework-workflow.spec.ts` cancels completed work from the student row menu.

The log navigation scenario checks that a delayed scroll event does not close a newly opened Activity actions menu, while subsequent outside scrolling does. Workspace layout checks the report export inside that same menu. Rubric guidance waits for private authoring to load before deciding whether grading needs enabling.

`activity-student-progress.spec.ts` covers both Content/Gradebook entry points, a dedicated desktop Progress column, live untimed participation and Done, narrow layouts, Homework preparation/frozen hand-in/cancellation/file-only completion before grading, and private Parsons edits after formative checks. `submission-stage-activation.spec.ts` also checks question-answering and completed progress against real staged homework. Progress reads create no academic attempts.

`gradebook-activity-filters.spec.ts` checks summative-only Gradebook rows/sections, title and description search, targeted concepts, combined and empty filters, matching CSV scope, retained choices, mobile layout, and formative reports still accessible from Content.

`system-errors.spec.ts` intercepts only its own browser requests to verify database/network startup codes, malformed clock responses, Retry recovery, retained forms after later sync failures, and sign-in system-error notifications. It creates no accounts and never stops the shared database/API. `E2E_SYSTEM_ERRORS_PRODUCTION=1` checks code-only wording against an isolated production build.

`authoring-recovery.spec.ts` checks the shared system support code for a failed Save and leave, rather than raw server-supplied 5xx text, while retaining draft preservation and successful retry/navigation checks in development and optimized builds.

`gradebook-current-names.spec.ts` submits homework under an imported name, changes the account name through profile and administrator APIs, and checks matching Student results, contextual review, API results and grade-export names. Pending enrollments retain their entered names; stored enrollments and submitted attempts stay unchanged.

`user-name-policy.spec.ts` covers the administrator name-change switch, Save/Cancel/reload, stale profile drafts and unauthorized API writes, admin name edits, password changes and renewed/fresh sessions while names are locked, re-enabling names, and policy-load failure. It restores the original policy and removes its disposable account.

`ai-model-connections.spec.ts` verifies one credential with multiple model names, account/course selectors, token-preserving edits and redaction, Codex/Ollama embedding reuse and invalidation, frozen queued generation choices, and OpenAI/Claude rubric generation. `atomic-ai-grading.spec.ts` also verifies that compound and standalone grading use the course model override. Only local provider boundaries are simulated; API, persistence, queues and browser controls remain real.

`student-course-return.spec.ts` verifies browser-local restoration after activity navigation/reload for both accordion and folder-tab layouts, in learner and teacher Student view. It covers title/Open actions, workspace tabs, nested expansion, scroll position, malformed preferences, and blocked localStorage. The tab-restoration check waits for Grades to become selected before forcing a document navigation, so it does not abort the client-side tab transition it intends to preserve. No runner or model is required.

`activity-menu-preview.spec.ts` checks direct activity-menu Preview links from Course and Group perspectives, actual section assignments, disabled unassigned actions, new-tab/opener isolation, and temporary answers without academic records.

`rubric-generation-guidance.spec.ts` verifies guidance dialogs and real private persistence in course/bank exercises, visible blocking progress from the Grading tab, keyboard/mobile cancellation, late-response/retry isolation, failed-generation recovery, cancellation/clearing, unchanged grading instructions and rubric drafts, and authorization. Model responses are mocked.

`action-buttons.spec.ts` waits for non-empty computed styles after action-bar hydration before comparing appearance; a detached reading must not be mistaken for a style regression. It checks consistent outlined actions and semantic icons across core/admin/plugin UI, actual saves/cancellation, danger and disabled states, keyboard focus, and login legibility.

`assigned-activity-editor.spec.ts` verifies that active and expired section links open Class overview before the explicit Edit activity action opens the complete Activity / Concepts / Grading editor; it checks concept persistence, grading placement, learner-route preservation, and editor return to the same section overview after reload. `activity-report-settings.spec.ts` checks matching course/section report entry points, shared settings persistence/cancellation from both report tabs and course content, section-aware back navigation (including editor return to the currently selected report tab), messaging refresh, scroll restoration, and desktop/mobile header and dialog layout.

`editor-undo.spec.ts` checks actual Monaco undo/redo with persisted answers: fresh restored baselines, slow/failed loading, ordered autosaves during undo and failures, question/file isolation, identical file IDs across questions, reopening/reloading, previous submissions and later attempts, same-tab account changes, and protected templates. Undo history stays in memory and never enters answer writes or browser storage.

`activity-content-access.spec.ts` verifies optional exam-content closure: setting persistence, final-attempt receipts, current exceptions and reopening, restricted histories/solutions/reports/images, released grade totals, compound Test finalization, and installed plugin routes. It uses disposable course data and requires no AI or execution runner.

The Playwright suite covers the platform's critical browser journeys with real API and database integration:

- anonymous access control, sign-in, first-time activation UI, and sign-out;
- unsaved authoring across Activity/Concepts tabs and navigation prompts, discard persistence, failed Save-and-leave recovery, and preservation of editable work through a network session-check failure;
- global administrator, course manager, teacher, and student boundaries; explicit multi-teacher course staffing; section-scoped teacher/TA grading, roster, release, and identifier-tampering boundaries; immediate partial/final revocation; final-owner protection; and preservation of academic history;
- personal settings, profile and password changes, email verification, forced password replacement, and fresh-session sign-in, plus administrator user creation, confirmation, filtering, and password reset;
- administrator AI-model CRUD and preference selection, retained email-secret handling and test-email progress, activity/content plugin lifecycle controls, and media-cleanup progress and results;
- installed plugin composition across real API route bundles and the course browser, including activity metadata/icons and coding-renderer mounting;
- subject, activity bank, course and group creation by a teacher with the course designer role, plus linked users, pending participants, existing-account matching, CSV validation/import progress and totals, participant removal, and moving a learner between groups without breaking access;
- complete knowledge-graph concept, prerequisite, skill, and misconception editing and persistence, including stable activity targeting and mocked AI generation/iteration progress. In the read-only subject preview, pointer and keyboard selection show the concept’s skills and misconceptions beneath the graph;
- course settings lifecycle for metadata, publication/archive restoration, and content-layout persistence;
- teacher Student view in a separate window, including the group-scoped learner projection, absence of Grades, temporary answer reset, real formative evaluation, and proof that no attempt/draft/grade record is created;
- nested course-content resource workflows for folders, rich text, GitHub links, exact-byte file download, drag-and-drop placement, duplication, inherited group visibility, ordinary deletion, blocked folder batches that name activities with attempts, and the separate individual activity data-loss warning;
- browser authoring, publication, course copying, assignment, and student completion for MCQ, Parsons, coding exercise, web-design coding exercise, and Coding Homework Grader activities;
- Programming Exercise test generation in Add and Replace modes, visible-only/hidden-only requests, rejection of an all-zero request, capacity checks, preserved existing cases despite repeated model IDs, full existing-test request context only in Add mode, and real save/reload persistence; partial results show a count warning and a later failed generation preserves the saved suite. These scenarios intercept model availability/output only and save through real Judge0 validation;
- authoring a core compound Test from reusable bank activities and completing its student assessment flow, plus authoring and publishing reusable bank Tests, preserving their owned activity copies after source deletion, importing their full graphs into courses, and publishing course-authored Tests back to a bank;
- the placeholder activity's intentional unsupported authoring and learner states;
- summative assignment policy, automatic learner-visible content materialization when a direct assignment omits placement, draft autosave and resume, multiple attempts, attempt limits, automatic grading, gradebook filtering, per-activity CSV/XLSX export from the gradebook and course-content menu, release/hide controls, and student grade visibility;
- reopening the latest submitted attempt from Student results and detailed gradebook, saved-answer restoration across all answering plugins and compound Tests, resubmission without a new attempt, and current extensions/student exceptions from the original start;
- partial-grade identification, exclusion from exports, publication blocking, and the valid no-submission release case;
- formative/summative conversion semantics, including the destructive-change confirmation, conversion of existing summative attempts, preservation of formative attempts after switching back, and separation of new summative attempts;
- opt-in summative grade challenges with General/per-group assignment policy, in-place teacher review and audited grade changes, teacher responses, resolved-item filtering, and open-before-resolved ordering;
- guided batch AI grading with up to three reviewed templates, instruction persistence, progress feedback, and exclusion of selected templates from regrading;
- consistent detailed-gradebook actions through the per-student three-dot contextual menu, including course-content entry into the two-tab activity report, its persistent editor action, lightweight live monitoring of in-progress attempts and their start times, automatic MCQ regrading, MCQ and Parsons review/override persistence, lazy newest-to-older attempt inspection, nested Test-item grading, and the Programming Exercise review surface that combines submitted work, rubric feedback, and the editable final grade;
- learner-visible Programming Exercise reports covering the automatic/rubric/total recap, teacher comments, rubric explanations, source attempts, and individual test outcomes and scores;
- shared accessible confirmation dialogs for grade release, AI assessment, participant removal, and other guarded actions instead of native browser popups;
- activity-settings dialog layout and the AI placeholder, Cancel behavior, formative/summative field filtering, generic General timing plus changed/disabled group overrides, Assign-to-all preservation, unassignment cleanup, inheritance and every group override category, save/reopen persistence, assigned/unassigned access, group visibility, upcoming and expired availability, Safe Exam Browser gating, and effective per-group gradebook policy;
- compound Test submission review in free/sequential navigation: point entry with calculated exercise percentages in authoring, answering, and review (including single-item Student view), last-exercise-only entry, answered/unanswered statuses without correctness, persisted answers when returning to edit, cancellation before final grading, and desktop/mobile layout;
- explicit timed starts and automatic zero-time submission for standalone activities, plus one-time Test-authoring default copy, independent later Test edits, and the compound Test countdown/finalization path;
- activity-level messaging settings with live enable/disable during timed, untimed, and compound Test attempts, preserved answers/history, cancellation, and default-off server enforcement;
- student answer export (`answer-export.spec.ts`): individual and bulk PDF/ZIP downloads, latest/all/exact attempt selection, check/uncheck all, submission/access guards, and compound Test code/questions without changing attempts;
- teacher message alerts (`activity-message-alerts.spec.ts`): visible unread notices and real Web Audio chimes through the existing poll, quiet history/repeats, persistent mute, safe initial dialog/composer focus, per-teacher reads, section scope, and cleanup on leaving the report;
- Test message exercise context (`activity-message-test-context.spec.ts`): selected exercise and per-attempt numbering, retained snapshots after author edits/removal, invalid-context rejection, and no stale exercise on review or standalone activity pages;
- author-only message deletion (`activity-message-deletion.spec.ts`): teacher and learner strikethrough, retained text, broadcast fan-out, idempotency, old paginated history, and revision changes through the existing heartbeat;
- core activity chat (`activity-chat.spec.ts`): student-initiated private conversations, offline broadcast delivery, live two-way toggles, student isolation, permitted post-submission history, grading review, content closure, pagination, and read receipts; attempt-labelled history persists across attempts while the combined timer/envelope control and recent-presence warnings remain intact;
- bank activity publication from the editor and list, version comparison, duplication, movement between banks, and AI-assisted variation progress for both individual activities and compound Tests, including midpoint failure cleanup and retry, plus successful completion with per-exercise review warnings, authoring links, and shared warning notifications. Variation UI scenarios mock job responses; plugin and orchestration unit tests verify retained subsets, empty-suite fallback, continued child processing, and fatal-failure cleanup;
- explicit bank-to-course synchronization confirmation/cancellation, preservation of assignment and placement, immutable earlier versions, post-submission retrieval rejection, and course-to-bank publication without changing attempts or grades;
- on-demand gradebook summary loading, continued content-menu interaction while the gradebook request is pending, desktop/mobile scroll and collapsed-folder preservation during slow content-settings refreshes and visibility changes, and actual wheel scrolling after overlapping bank-import dialogs and settings saves;
- administrator-managed Judge0, web-design, and SageMath execution-runner endpoints, including per-endpoint capability checks; and
- group settings updates and restoration;
- English/French locale persistence across navigation and reload; and
- keyboard-only context-menu operation plus narrow-viewport containment for the course workspace and fixed menus.

Browser interactions use accessible roles, labels, and visible text. Direct structural selectors are limited to stable editor surfaces that cannot be uniquely addressed or verified through an accessible name. Teardown invokes the public activity and bank deletion routes first so plugin-private records receive their lifecycle hooks, then uses direct database access only as an exact-ID fallback for records created by that test run. Stateful tests provision disposable, currently available scenarios through authenticated public API routes because durable seed courses can legitimately have expired availability dates. The ZIP-upload path builds its fixture in memory instead of committing a binary archive.

After navigating between Test exercises, wait for the destination heading and saved-response controls before the next navigation or final-review action. Consecutive clicks against an unchanged footer can target the same exercise while its navigation is still completing.

`test-manual-feedback.spec.ts` covers numbered Test activity navigation, shared rubric/narrative editing, legacy and recovered answers without execution, partial review, explicit item overrides, student navigation and unsaved-draft isolation, stale/foreign/student rejection, history restrictions, release visibility, and preservation of source/execution/timing. It uses real review and grading APIs without a model call.


`test-material-pages.spec.ts` covers teacher page breaks, explanatory material and independent learner answers. `bank-test-materials.spec.ts` covers reusable File, Link and GitHub materials and verifies the imported attachment bytes. `editor-undo.spec.ts` exercises two Programming Exercises on one page, including keyboard undo/redo, page navigation, autosaves and reload.

## Run locally

`homework-test-grading-cancel.spec.ts` uses local Judge0 and disposable homework submissions to exercise live case details, one suite per shared hand-in, batch Keep/Discard, single-run cancellation and preservation of previous grades and reports.

`activity-report-teams.spec.ts` checks team-menu placement, same-named teams in different sections, scoped test and guided grading requests, pending-review discovery, and team answer-export selection. The team case in `homework-rubric-grading.spec.ts` exercises server-scoped grading runs with shared code, individual answers and preserved overrides.

`system-logs.spec.ts` verifies desktop filter alignment, mobile event layout, the administrator’s three-day default, date/type filters, explicit raw-detail fetch and hide, and denial of both endpoints to a learner. It uses synthetic encrypted diagnostics in the local database and removes the entries at teardown.

### AI fixture isolation

Never temporarily replace the shared teacher/admin account's AI preferences to route a test through a mock. Concurrent local/manual submissions can freeze that mock connection at hand-in, and restoring a whole metadata snapshot during cleanup can discard unrelated changes. A provider's generic fixture response also bypasses the actual language/question-design policy; it is not evidence of real-model quality.

`isolatedAiOwner(data)` accepts only the exact disposable activity-suite course, creates a unique account with teacher/admin roles and explicit membership only in that synthetic course, and temporarily makes it the course creator/owner. The existing teacher keeps course access by default. Staff-fallback tests may opt out with `keepSharedTeacherAccess: false`, temporarily detaching only that synthetic course's shared-owner memberships so its real AI choice cannot affect the fallback assertion; cleanup restores those memberships. The admin role permits the private loopback model endpoint through the normal core transport policy. Cleanup restores only that course's creator while it still matches the fixture account, disposes its sessions and deletes its own account/connections; it never writes the shared login's metadata.

`homeworkModelFixture(data, options)` owns a private connection on that account and sets only its preferences. Course-staff fallback therefore resolves the mock exclusively in the fixture course, including embedding and queued challenge requests. Use its `api` and `page(browser)` when a test changes account preferences or explicitly selects the private connection. Normal shared logins cannot list/select it. The standalone homework workflow uses this same helper; model-catalogue, rubric, administrator connection CRUD and staff-fallback preference tests use disposable sessions.

`homework-model-isolation.spec.ts` checks shared preferences throughout setup/cleanup, an unaffected control course, two simultaneous fixture courses selecting different endpoints, hidden/unselectable private connections, and course-owner restoration. Normal academic content/prompt settings are never rewritten to repair a mock-fixture incident. Keep any environment-specific inspection evidence outside Git.

### Commands

Never point this suite at production or create test accounts, submissions, grades, or other synthetic data there. Use local or isolated preprod services and storage. A general request to run E2E, prepare a release, or deploy does not authorize production testing; only an explicit user request for browser tests on production can override this standing rule for the requested scope. See the [production validation boundary](../../docs/DEPLOYMENT_UPGRADE_UBUNTU_APACHE.md#production-validation-boundary).

Start from a migrated and seeded development database, then run:

```bash
npm run test:e2e
```

Install Playwright's bundled Chromium first when needed:

```bash
npm run test:e2e:install
```

To use an existing Chromium executable instead, set `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH`. `E2E_WEB_URL`, `E2E_API_URL`, and the `E2E_<ROLE>_EMAIL` / `E2E_<ROLE>_PASSWORD` variables can override the local defaults. The default accounts are the documented seeded admin, teacher, and student accounts. For a private preprod transport that namespaces cookies, set `E2E_COOKIE_PREFIX` to that prefix (default `cognelo_`); the exam session-lifetime assertions still inspect the actual session and SEB access cookies and token expiries.

The runner starts the API and web development servers when they are not already available, uses a single worker to protect shared development data, and writes reports, traces, and screenshots under ignored `tmp/` paths.

The broad activity suite exercises real plugin integrations. Coding exercise runs require Judge0, web-design runs require the Playwright runner, and Coding Homework uses its isolated model fixture plus the API background worker. Start those services before running the complete suite; homework tests do not require changing a shared account's model connection.

## Test email

The shared API delivery boundary captures `cognelo.local` and reserved example/test recipients in the private `storage/email-outbox/` directory, even when the reused server has real SMTP or Graph configured. The account verification scenario reads the captured code and exercises the real send/verify APIs. A separate administrator scenario verifies capture through the actual test-email endpoint. The email-settings progress/secret-retention scenario still intercepts its settings requests to avoid changing the instance configuration.

Outbox assertions require local access to the API’s storage. Use synthetic domains for overridden E2E account emails; ordinary domains retain real delivery behavior. See [Email delivery and test recipients](../../docs/EMAIL_DELIVERY.md) for exact matching, privacy, cleanup, and failure behavior.

`activity-solutions.spec.ts` covers default-off solution settings, explicit learner reveal, live revocation, summative release/re-hide, compound Test solution providers, and repeatable-grade privacy.

`workspace-layout.spec.ts` checks desktop/mobile page identity, navigation and action retention, and horizontal containment across list/detail pages, course and bank authoring, learner/preview workspaces, results/manual grading, and all account-setting sections after hero removal. Teacher course workspaces show one thin “Subject title - Course title” header above all tabs, with no repeated course identity in the content panels or tab toolbar. The Course/Group perspective controls appear only on Content, including after switching away from a selected group perspective and returning. Learner section headings and Student view previews show the subject title followed by the course/section titles, without section availability dates, including across the learner workspace tabs.

`monaco-workers.spec.ts` verifies the loaded maintained sanitizer and exercises the actual HTML/CSS formatting workers and JavaScript diagnostics, including teacher inspection of an expired Web Design assignment. Empty authoring JavaScript files are checked through solution/starter file and panel switches, followed by navigation without unhandled errors. It requires no grading runner; editor rendering by itself does not prove worker initialization succeeded.

`submission-deletion.spec.ts` covers the shared teacher action for MCQ, coding, Web Design, and compound Tests, mandatory reasons/cancellation, preserved records and student history, older/formative submissions, and permission/state rejection. Its Web Design scenario requires the local runner to create a real submission.

`submission-history-before-start.spec.ts` verifies Coding, MCQ, Parsons, and Test history before a new timed start, including no draft writes or attempt creation during inspection. Deletion regressions also verify retained coding source after reload and Web Design file display.

`coding-run-history.spec.ts` uses real Judge0 runs in standalone exercises and embedded Test questions to verify the latest result, the reveal/hide link, desktop/mobile placement, keyboard access, collapse after a new run, and standalone history persistence after reload. It requires the configured Judge0 runner.

`link-content.spec.ts` activates/enables the local Link plugin and verifies settings, the default new-tab target and same-tab override, description placement on desktop/mobile, teacher preview, duplication, unsafe-URL rejection, authorization, visibility, and removal. External destinations are synthetic browser-intercepted pages; the content APIs and persistence are real.

`link-summary.spec.ts` verifies the internal summary draft, default/custom word limit, explicit Save, failure preservation, mobile controls, private endpoint authorization, absence from learner metadata, duplicate isolation, and private-row cleanup. Only the generated AI response/error is simulated in the browser; persistence and access checks use real services. Server tests prove HTTP 200 gating, network restrictions, no AI call after failed fetches, and course-language/word-limit enforcement. Run `npm run db:migrate:all` first to create the private Link settings table.

Link server regressions also verify that Reveal.js Markdown files reach the summary prompt even with link following disabled, every required source passes its HTTP/public-address gate, failed sources never call AI, later chapters survive bounded summary extraction, and prepared embeddings retain the full source independently of summary limits. Public teaching-page probes run locally without generating paid AI output or writing an index.

## Focused regression checks

Run the independent authoring-recovery, bank-synchronization, course-loading, student-grouping, activity-exception, and live compound-Test scenarios with:

```bash
npm run test:e2e -- --grep @regression
```

`test-timeout-recovery.spec.ts` covers browser clock skew, delayed retries after a live extension defers submission, recovery when teacher results/gradebook are read, effective exceptions and disabled timing, active/stale claims, preserved responses, idempotence, and teacher grading of recovered work. It requires no execution runner. Its submission-count assertion waits for response parsing as well as the database commit; the commit can become visible first.

`test-exam-window.spec.ts` adds a three-hour exam acceptance matrix: a 180-minute limit inside 190/195-minute availability windows, late starts, no closing date, 240/270-minute hidden-team accommodations with extended closing dates, and the cap when only minutes are extended. It checks opening/closing access, individual overrides over ordered team rules, live changes from the original start, inclusion/exclusion, countdowns and reload. Its six-question C scenarios use real compilation, code autosaves, SEB activation, sufficiently long login/access cookies and tokens, resume and automatic submission at either duration expiry or the closing date, preserving unanswered questions and rejecting late edits. Native SEB proof is simulated at the browser boundary; server activation and authorization are real. Accelerated expiry changes only the disposable attempt's start timestamp or its assignment cutoff; it never changes the system clock or imported exams.

Help controls have distinct accessible names prefixed with `Help:`. Form-field locators should use exact labels or explicit control roles so a partial label search cannot also match help. Use exact action-button names too: a dialog's help title may contain the action's text. Code-editor fixtures should select the owning field container rather than assuming its label's immediate parent contains the input. Coordinate-based editor dragging first scrolls the handle clear of sticky actions and waits for the actual resized layout.

`live-test-content.spec.ts` adds prompt/answer-key edits during an active Test, preserved answers, cancellation/notices, composition history, standalone prompt refresh, and release/re-hide API checks. Its coding cases cover unanswered and non-compiling Test submissions, test-free submission, and live private-test corrections with audit evidence, and require Judge0.

These focused tests require the normal migrated/seeded database, API, and web app, but no AI provider, Judge0, or web-design runner. Each test provisions its own disposable course/section scenario (with bank/MCQ content where needed) through public APIs and runs lifecycle-aware cleanup, so failures do not skip later scenarios in a serial chain. The bank/course fixture creates both shared course placement and group assignment, which are distinct content scopes.

Grouping scenarios also cover the compact section-selector toolbar, initially collapsed grouping folders with exclusive expansion, keyboard toggling, reload/section reset, the shared actions menu, the automatic-assignment dialog, individual capacities and the apply-all shortcut, unassigned-only redistribution and insufficient slots, the Smart placeholder, student choice dates and permissions, names-only My teams cards, explicit confirmation, deadline expiry on an open page, concurrent last-slot claims, and stale teacher saves after student choices. They cover course-language default team names, editable-name persistence and collision avoidance, balanced random assignment with cancel/save, independent team assignments, section boundaries, concurrency, pending enrollments, failed-draft recovery, teacher/TA/student permissions, and enrollment/section deletion cascades.

Visibility coverage proves that hidden groupings are absent from learner responses and reject known-ID choice requests, including for existing members. It exercises Save/Cancel, reveal/hide/manual transitions that retain memberships, an open learner page refreshing after hiding, persisted assignment summaries, and responsive teacher settings.

Activity-exception scenarios cover the searchable team and student pickers, desktop and mobile editing, displayed inheritance, all ten section override categories, teacher-ordered team priority, individual precedence, hidden grouping targets, Save/Cancel, effective learner access/SEB/attempts/grading/challenges, live started deadlines (including duration/Until caps across General, section, team, and student policy in `timed-availability-deadlines.spec.ts`), teacher warning/cancellation and optional in-app messages, draft preservation during refresh and temporary hiding, extra attempts on an open page, submitted timing preservation, current membership, cleared section dates, atomic invalid-target/window rejection, legacy preservation, formative pruning, and lifecycle cleanup.

Only deliberate save/session failures and content/gradebook latency are intercepted. Recovery, synchronization, submission, and persistence assertions use the real services. Loading tests release their pending responses in `finally`; they use request/UI state instead of fixed sleeps. The `@regression` tag selects this focused set, not every regression assertion in the wider suite.

Messaging assertions that wait for the shared 20-second heartbeat allow 30 seconds, including the first presence update after a timed start. Learner Test fixtures use the public nested `item.activity.id`; authoring-only duplicate fields are not part of that response contract.

The content-resource duplication scenario waits for the successful duplicate response before opening the learner page. The teacher's optimistic copy title can appear before the database transaction commits; using that title alone as the completion signal caused the intermittent missing-copy observation recorded on October 12.

Parsons restoration tests wait for enabled controls before resolving the first block to move. Restoring a saved shuffle can move keyed rows while Playwright is waiting on a disabled button; otherwise the pending click can follow the old first row into the last position and perform no move.

The plugin-composition check provisions its own root-level activities and submitted coding answer, and follows the teacher report’s Edit activity action. It does not depend on mutable seed titles, folder expansion, or seed availability dates.

The broader suite still runs only the configured Chromium project. Useful next additions include the remaining synchronization branches (restore-original and both-copies-changed), compound-Test resume/navigation boundaries, and Firefox/WebKit coverage if those browsers become supported test targets.

Playwright transpiles the specs without type-checking them, and the root `npm run typecheck` currently omits `tests/e2e`. A dedicated E2E TypeScript gate is another useful follow-up; existing specs need type corrections before that gate can pass across the entire suite.

`participant-lifecycle.spec.ts` also covers initially collapsed group folders, exclusive expansion, keyboard toggling, reload reset, desktop/mobile layout, and participant add/remove/CSV/transfer workflows within the expanded roster and shared group actions menu. `teacher-authoring.spec.ts` verifies that a newly created group opens for setup.

The compact course gradebook keeps filters, inline totals, linked activity/group titles, grading progress, and release status visible, with secondary actions in a row menu. Workspace layout checks cover desktop/mobile expansion and group navigation; course-management, learning-flow, grade-challenge, and partial-grade scenarios exercise menu-based export/release/hide and the release readiness guard.

## Handling product failures

An E2E run is observational unless the task explicitly asks for product fixes. When a browser test exposes an application defect, preserve the evidence, document expected and observed behavior, and open or link a GitHub issue; do not change product code as part of the run. A stable known defect may use Playwright's expected-failure annotation only when it includes the issue URL, so the intended behavior remains executable and an unexpected recovery is reported. Test-code mistakes and fixture defects may still be corrected to let the requested product paths execute.

The maximum-attempt integrity check waits for each submission to finish, verifies the exhausted activity exposes only submission history, and confirms a direct extra submission request is rejected. The released-grade visibility check asserts that the selected released grade appears to the learner without exposing raw grading payloads.

The Coding Homework completion check waits for successful final answer submission, then verifies navigation back to the learner's course group and the activity's **Submitted** status. The assigned-activity host navigates away on success, so completion text inside the previous activity renderer is not a stable assertion.

The Parsons Student view check accepts either correct feedback or the current “out of order” feedback because the initial block order is randomized. The assertion must not depend on the initial shuffle. See the [2026-10-12 verification record](../../docs/E2E_RUN_2026-10-12.md) for this correction and the unresolved intermittent nested-content duplication observation.

## Authorization scenario catalog

The implemented section-scoped staff model, resolved policy decisions, and administrator, course-designer, teacher, TA, and multi-teacher traceability catalog are documented in [Role Authorization And Multi-Teacher E2E Plan](../../docs/ROLE_AUTHORIZATION_E2E_IMPLEMENTATION_PLAN.md). `access-control.spec.ts` covers global navigation/API boundaries and the course-designer grading policy; `staff-authorization.spec.ts` provisions independent co-teacher, section-teacher, TA, unrelated-teacher, and learner accounts across two sections and proves durable grants, denial, audit attribution, stale-edit rejection, removal, ownership transfer, and academic-data preservation.

`test-regrading.spec.ts` covers individual and whole-class Test regrading with measured child progress, changed answer keys, preserved answers/timestamps/release gates, student rejection, and Programming Exercise reruns with corrected/added hidden tests, current test weights, and immutable original execution references. The coding case requires Judge0.

- `text-content.spec.ts`: full-page text authoring, uploaded images, tables/formulas, inline/page/modal presentation, page targets, modal focus/scroll restoration, section visibility and reader/image authorization, plus media retention across duplication.

Link-summary coverage also checks the default-off same-domain checkbox, its generation payload and source report, private persistence, duplication, and disabling it independently on the original. Crawling itself is validated by server tests; browser tests mock AI generation.

- `application-time.spec.ts`: admin-only timezone updates, Toronto scheduling in a Tokyo browser, unchanged stored instants, and Test start/deadline enforcement under forward/backward browser-clock manipulation. The test restores the prior instance timezone and uses disposable course data.
- `course-time.spec.ts`: default-off administrator permission, inherited course defaults, owner-only editing and audit, Save/Cancel/reload, cross-course isolation, scheduling and learner display, disable/re-enable, and returning to inheritance. It restores the instance policy and removes disposable courses.

`text-content.spec.ts` also verifies that display settings for long imported notes send only presentation fields and preserve both the full body and concurrent content edits.

`security-boundaries.spec.ts` uses disposable fixtures to verify public activity projections, teacher-only Test authoring, future-Test denial, and concurrent one-attempt enforcement. Runner credential, command isolation, browser network, and cropped screenshot checks live in `packages/web-design-runner/src/security.test.ts`.

`security-hardening.spec.ts` checks hidden lists/downloads and section isolation, bounded authentication, concurrent email-code guesses, password-session invalidation, purpose-bound model-key encryption/private-endpoint denial, atomic homework reservation/finalization, and a submission body crossing its deadline. Its homework case uses the same running worker and isolated model fixture as the broad activity suite. It waits for the exact disposable job to complete before concurrent finalization, rather than inserting questions that race the worker, and removes that job during cleanup. Keep `COGNELO_BACKGROUND_JOBS_DISABLED` unset or false for the complete suite.

`seb-quit-passwords.spec.ts` checks both PDF entry points with pending and linked students before the first attempt, password stability across attempts, a single-student change, shared-password removal, scoped teacher access and TA/learner denial. `test-exam-window.spec.ts` verifies the post-submission link for both timer and closing-date expiry and for a recovered closed exam. These tests simulate the SEB client and verify Cognelo's generated configuration and proof. PDF assertions require Poppler.

`safe-exam-browser.spec.ts` verifies launch dismissal, return to section Content, focus/back navigation after handoff, fresh configuration issuance when reopening, and no academic attempt or question disclosure. It uses the real launch API and intercepts only the OS protocol handoff; native SEB startup itself is outside this browser test.

`security-comprehensive.spec.ts` covers section-scoped private configuration (including current/retained Test children), concurrent password writes, bounded optional DELETE bodies, file metadata limits, credential-free repository URLs, real foreign framing and CSS/form injection, authored Web Design file/locked-content integrity, exhausted attempts, MCQ identifier filtering, and literal CSV export cells. It requires the ordinary local runners and uses disposable records.

Judge0 uses queued submissions and authenticated result polling. Run a real compile/execute probe for each required language when changing images or limits; the normal E2E coding scenarios mainly execute Python and do not validate every advertised runtime. Keep Docker Desktop address-space fallback limitations distinct from production cgroup memory accounting.

`test-review-save-all.spec.ts` is an API-only integration scenario: no browser/page fixture is used. It verifies multi-question rubric grading, weighted totals, full rollback when a later question is stale, explicit overrides and return to calculation, overall-comment preservation without grade changes, learner denial, and immutable submission evidence. `test-manual-feedback.spec.ts` covers the matching one-button UI, retained question drafts, and unsaved-change warnings when changing students/submissions or closing. `test-review-generic.spec.ts` verifies a single Save all request persists MCQ feedback and Parsons comments/grades together, with a live weighted total and persisted results after reopening.

`test-coding-ai-grading.spec.ts` also verifies choosing a graded Test as a template without an instructions field, excluding that submission from reassessment, matching each question’s source and feedback, rejecting global instruction overrides, and sending each question’s own authoritative policy in the system message. It uses real APIs/persistence with a local model stand-in.

Solution-release/revocation assertions allow 30 seconds for the documented 20-second policy refresh: a synthetic focus event can arrive while another refresh is still in flight. Direct solution API denials are still checked immediately; the longer UI assertion is not an authorization grace period.

The Web Design undo-isolation check polls the persisted file values after the final undo. An enabled navigation button alone can be observed before the React update queues that autosave; it is not a database-commit signal.

Learner grading-details coverage extends `test-review-generic.spec.ts` with released MCQ/Parsons exercise accordions, comments, deterministic breakdowns, hide/release boundaries, and desktop/mobile containment. `test-manual-feedback.spec.ts` checks every programming child’s rubric/narrative and recovered code under an overridden Test total. `student-programming-report.spec.ts` opens the standalone report through the same Grades disclosure.

`atomic-ai-grading.spec.ts` checks per-Test atomicity, in-flight cancellation, named Keep/Discard lists, provider failure, reload/heartbeat recovery, staged-result privacy, optimistic conflicts and keyboard/mobile behavior against real local APIs with a controlled model endpoint. Guided batch tests use the durable run routes.

`test-ai-instructions.spec.ts` verifies bulk instruction replacement in course and bank Test editors, mixed-type eligibility, removed-child exclusion, cancellation, exact private-setting preservation, student denial, stale-dialog rejection, mobile layout, reload persistence and bank republication. It uses real local APIs/storage and requires no AI provider or execution runner.

Coding Homework acceptance is split into `homework-preparation.spec.ts`, `homework-workflow.spec.ts`, `homework-queue-seb.spec.ts`, `homework-materials.spec.ts`, and `homework-incomplete.spec.ts`. They exercise real local APIs/storage and a controlled OpenAI boundary: revisioned file/ZIP preparation, C signatures, private solutions, embedding reuse/model independence, PDF extraction, GitHub freshness, frozen hand-in, explicit SEB answering, saved/blank timeout finalization, grade withdrawal and replacement, 30-student FIFO/concurrency, provider failure, stale worker recovery and cancellation during queued/running work. The PDF test requires Poppler. SEB proof/activation is real; native application startup is simulated.

`activity-bank-folders.spec.ts` covers default-collapsed nested folders, reload/editor-return restoration, newly loaded folder defaults, bulk controls, four-hour renewal/expiry, bank/account isolation in one browser, blocked storage and mobile containment. `activity-bank-organization.spec.ts` checks the catalogue’s default subject selection, combined subject and text filtering, drag and drop, and concept-filter expansion. `course-folders.spec.ts` guards the shared course behavior.

`homework-authoring-files.spec.ts` covers private solution ZIP replacement in bank/course editors (including macOS metadata), compact checkboxes, side-by-side filename/signature selection with first-file/keyboard/deletion fallback and cross-file selection persistence, persistent file/function deletion, linked-requirement cleanup with unrelated drafts retained, header-first uploads, invalid-upload rollback, PDF preview/new-tab transport and student file authorization. PDF fixtures are generated in memory.

`homework-editor-tabs.spec.ts` verifies core Reference materials and left editor sections, compact choice controls, assignment/reference draft retention across tab switches and saves, concurrency changes without selection loss, visible cancellable embedding progress, activation/reload persistence and mobile containment. Existing homework UI acceptance selects Reference materials for preparation and Submission settings plus the main Save to open submissions.

`homework-duplication.spec.ts` duplicates a configured homework through the course-content menu. It verifies independent attachment/private-solution records, requirements, retained model choices/concurrency, an independently owned prepared snapshot reusing identical index IDs without model calls, no copied assignments/student work/grades, and continued file/reference use after deleting the original. An unprepared copy retains the source placement's default material selection. Model connections belong only to the disposable fixture owner; copied activities are deleted before that account during cleanup.

`homework-reference-preview.spec.ts` inspects saved text through real APIs/UI: stable pinned content after another homework updates the same material, latest-index behavior before preparation, source-string escaping, passage pagination/focus/mobile containment, close/reopen, no model calls or attempts, and student/index-identity rejection. Link-plugin unit regressions separately verify that recognizable navigation/loading/login shells and unreadable slide sources never reach embedding storage.

## Activity bank access

`activity-bank-access.spec.ts` uses disposable collaborators to check private-by-default access, owner search, grant dependency and revision checks, revocation, course imports and publishing, audit history, private coding material, folder rights and cross-bank moves. Run it with the bank organization, reusable Test, synchronization and staff authorization specs.

## Optional imported-course acceptance

`imported-course.spec.ts` checks a privately prepared local course copy without creating activities, generating AI output, grading, or deleting records. It verifies teacher content access, original uploaded file bytes, retained compound-test review evidence, the extra test participant login, and a sampled learner's retained submission history. It also checks that review leaves attempt/grade counts unchanged.

Set `E2E_IMPORTED_COURSE_ID` and `E2E_IMPORTED_STUDENT_EMAIL` privately, then run `npm run test:e2e -- tests/e2e/imported-course.spec.ts`. `E2E_IMPORTED_STUDENT_PASSWORD` defaults to the ordinary dev student password; copied sample learners must use the same local test credential. The tests skip when the private configuration is absent and reject non-loopback web/API/database targets before fixture setup.

Course exports, rosters, source submissions, credentials, storage archives and instance-specific import instructions stay outside tracked files. Retain only an explicitly authorized student subset, preserve their academic evidence and scheduling/release settings, use dev credentials, and disable outbound mail before testing copied real addresses. Existing synthetic fixtures remain independent. Actual embedding generation remains an explicit teacher action with the configured provider.

`homework-material-errors.spec.ts` exercises real ZIP uploads/extraction with a controlled embedding provider: nested C/text provenance, ignored binary/macOS entries, named binary-only failures in the page and notification history, preparation gating, and successful retry that reuses completed indexes. Unit coverage additionally checks deflate/UTF-16, corrupt/unsafe/encrypted/symlink archives, invalid text and decompression bounds.

`homework-question-context.spec.ts` checks Settings instruction persistence, course-language generation despite a conflicting session locale, frozen language/instructions during queue processing, the Answer gate, read-only submitted code with filename/function provenance, legacy context fallback, private-data exclusion, answer autosave/reload and mobile containment. The provider boundary is simulated; course APIs, queue, parsing, storage and browser UI are real.

`homework-submitted-files.spec.ts` checks shared left-tab styling, automatic first-file loading, keyboard navigation, filename/content alignment without repeated metadata, polling stability, delayed-response isolation, errors/retry, empty files, mobile containment and reset on reload. It uses real submitted files and a held local model fixture, and verifies that file viewing does not start an answering attempt.

The preparation scenario also verifies the simplified upload UI: no manual folder controls, individual files at the root, ZIP replacement confirmation, nested ZIP paths preserved after reload, and no answering attempt created by file preparation.

`homework-downloads.spec.ts` verifies the two conditional student buttons, real PDF/ZIP browser downloads, original bytes/nested ZIP passthrough, exclusion of private solution files, course/group authorization and preparation access before SEB without an academic attempt. `homework-structure-check.spec.ts` verifies explicit structural-only checks, complete missing-requirement results, acknowledgement/Submit visibility, invalidation after uploads/removals, confirmation cancellation and the absence of AI/academic work during checking.

`homework-prepared-file-tabs.spec.ts` verifies the same explorer before submission, confirmed/cancelled tab deletion, selection fallback, replacement-content refresh, read-only panes and mobile layout. Preparation checks include atomic Remove all files, folder cleanup, a single revision increment and stale/frozen-request rejection; submitted tabs expose no delete controls.

`homework-editor-save.spec.ts` verifies one shared Save/Cancel across left sections, model/concurrency/requirements draft retention, no writes before Save, atomic private persistence, reload and absence of the former plugin deadline editor. `homework-authoring-save.spec.ts` checks private rollback when enablement fails, file-only opening and closing plus requirements edits in one save. Core Reference materials keeps its independent save boundary.

`submission-stages-api.spec.ts` covers optional/global/earlier/equal calendar combinations, field omission/null/inheritance, invalid inputs, authorization and legacy policy delegation. `submission-stages-ui.spec.ts` exercises those combinations through the shared core Settings dialog, durations/late controls, independent section overrides/clearing, Cancel/reload and mobile layout. `submission-stages-answering.spec.ts` starts real queued homework answering under each date/duration combination and checks saved-only finalization after an expired stage. `submission-stages-enforcement.spec.ts` verifies individual/team first-upload clocks, no resets after file removal, automatic incomplete recovery and teacher cancellation. These use disposable local fixtures; ordinary standalone/Test expiry and other plugin content-access tests remain regressions.

`text-content.spec.ts` verifies declared Python fences through Visual/Markdown editing and student rendering, including actual token colors, escaped HTML samples and unknown-language fallback.

`test-ai-authoring-context.spec.ts` verifies dependent function solutions through real course/bank Test authoring APIs with a controlled local model. It checks completed blank functions, current saved references, prior materials and page relationships.

`activity-ip.spec.ts` covers the shared IP settings tab, invalid CIDRs, mixed IPv4/IPv6 allowed starts, denied starts without attempt creation, active/completed teacher signals, disabling monitoring and localized standalone start errors. It injects synthetic trusted addresses only into the isolated local API.
