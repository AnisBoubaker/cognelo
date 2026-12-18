# Cognelo Documentation

This is the routing page for repository-maintained documentation. Read the small orientation files first, then load only the topic that matches the work. A link is not an instruction to read every linked document.

## Always-Read Orientation

- [Root README](../README.md): project entry point, quick start, and commands.
- [Architecture](ARCHITECTURE.md): stable boundaries and repository layout.
- [Project memory](PROJECT_MEMORY.md): cross-cutting invariants and traps.

## Detailed Platform Reference

- [Platform details](reference/PLATFORM_DETAILS.md): exhaustive current feature, API, data-model, seed, development, deployment-summary, and frontend notes formerly kept in the root README. Search or open the relevant section; do not load it by default.
- [Detailed platform decisions](reference/PLATFORM_DECISIONS.md): expanded decisions and implementation constraints formerly kept in project memory. Read only relevant sections.
- [Application timezone and server time](APPLICATION_TIME.md): admin default, optional owner-managed course zones, scheduling conversion, server-clock enforcement, and regression checks.
- [System errors and administrator logs](SYSTEM_ERRORS.md): support codes, filtered instance events, opt-in raw diagnostics and historical journal import.
- [User profiles and name changes](USER_PROFILES.md): administrator control of self-service names, profile permissions, independent password changes and migration.
- [Contextual help](CONTEXTUAL_HELP.md): shared teacher guidance tooltips and quiet date/time presentation.
- [Activity authoring sections](ACTIVITY_AUTHORING_UI.md): shared section headers, grouped controls, responsive editors and draft ownership across activity types.
- [Action buttons and icons](ACTION_BUTTONS.md): shared appearance, semantic icons, activity-report menus, interaction states, and regression coverage.
- [Dialog headers and dismissal](DIALOGS.md): persistent close controls, compact review actions, app-wide coverage, and dismissal semantics.
- [Code editor undo and saved answers](EDITOR_UNDO.md): in-memory history isolation, saved-answer baselines, model disposal, and autosave regression checks.
- [Email delivery and test recipients](EMAIL_DELIVERY.md): outbound mail boundary and private local capture for synthetic recipients.
- [Durable background jobs](BACKGROUND_JOBS.md): atomic enqueue, concurrency, heartbeat/recovery and cancellation ownership.
- [AI connections and model selection](AI_MODEL_CONNECTIONS.md): shared credentials, model catalogues, consumer preferences and compatibility.
- [Programming Exercise file workspaces](../packages/plugin-activities/plugin-coding-exercises/docs/MULTI_FILE.md): named files in code/blanks, project execution, snapshots and runner setup.
- [Programming Homework grading](../packages/plugin-activities/plugin-coding-homework-grader/docs/GRADING.md): per-function Judge0 tests, whole-project and answer rubrics, AI/manual review, team scores and released results.
- [Programming Homework editor and optional questions](PROGRAMMING_HOMEWORK_EDITOR.md): top/left navigation, question-free hand-in and ZIP-based simulation.
- [Shared activity references and homework simulation](ACTIVITY_MATERIAL_REFERENCES.md): core reference UI, course embedding configuration and teacher-only question simulation.
- [Prepared material embedding services](MATERIAL_EMBEDDING_SERVICES.md): plugin ownership, configured embedding reuse, freshness, extraction limits and teacher previews of indexed text.
- [Text material editor and display](../packages/plugin-content-types/plugin-text/docs/REFERENCE.md): full Markdown authoring, display modes, and material image access.
- [Rich-text media](MEDIA_ASSETS.md): media assets, references, lifecycle, and garbage collection.
- [Browser user flows](../tests/e2e/README.md): E2E coverage, prerequisites, and failure policy.

## Plugin Development

- [Plugin authoring entry point](PLUGIN_AUTHORING.md)
- [Plugin authoring handbook](plugin-authoring/README.md)

For a specific plugin, begin with its package README and `PROJECT_MEMORY.md`. Those short files route to detailed references for authoring, persistence, execution, grading, or operations.

Activity plugin entry points:

- [Programming Exercises](../packages/plugin-activities/plugin-coding-exercises/README.md)
- [Programming Homework](../packages/plugin-activities/plugin-coding-homework-grader/README.md)
- [MCQ](../packages/plugin-activities/plugin-mcq/README.md)
- [Parsons](../packages/plugin-activities/plugin-parsons/README.md)
- [Web Design Coding Exercises](../packages/plugin-activities/plugin-web-design-coding-exercises/README.md)
- [Placeholder](../packages/plugin-activities/plugin-placeholder/README.md)

Content-type plugin entry points live under `packages/plugin-content-types/`; their documents are already small and topic-specific. See [Link content](../packages/plugin-content-types/plugin-link/README.md) for described web links and configurable new-tab navigation.

## Feature Designs And Implementation State

Open these only when changing or reviewing the named area:

- [Scalability and exam reliability](SCALABILITY_PLAN.md) covers autosave, navigation, authentication, database load, code execution and capacity testing.
- [Required teacher grading reviews](GRADING_REVIEWS.md): shared plugin review requests, grade/release gates and audited teacher resolution.
- [Safe Exam Browser exit controls](SEB_EXIT.md) cover shared and individual quit passwords, printable rosters, teacher changes and post-submission exits.
- [Activity IP controls](ACTIVITY_IP_CONTROLS.md): per-activity IP-change signals, allowed IPv4/IPv6 ranges, trusted request source and observation lifecycle.
- [Automatic activity targets](ACTIVITY_KNOWLEDGE_TARGETS.md): saved description/solution evidence, subject catalogue matching and draft review.
- [Teacher evaluation flags](EVALUATION_FLAGS.md): core warning icons, teacher confirmation/overrides, private research history and Homework answer thresholds.
- [Atomic AI and homework test grading](AI_GRADING_RUNS.md): execution units, live progress, cancellation and Keep/Discard recovery.
- [AI feedback, grading, and challenges](AI_FEEDBACK_GRADING_CHALLENGES_IMPLEMENTATION_PLAN.md)
- [Programming Homework](CODING_HOMEWORK_GRADER_IMPLEMENTATION_PLAN.md)
- [Programming Homework implementation progress](CODING_HOMEWORK_IMPLEMENTATION_PROGRESS.md): resumable implementation checklist, assumptions, validation and incremental commits.
- [Programming Homework approved submission workflow](CODING_HOMEWORK_SUBMISSION_WORKFLOW.md): approved workflow, indexing/freshness policy, implementation assumptions and acceptance.
- [Content-type plugins](CONTENT_TYPE_PLUGIN_IMPLEMENTATION_PLAN.md)
- [Course content tree](COURSE_CONTENT_TREE_IMPLEMENTATION_PLAN.md)
- [Reopening student submissions](SUBMISSION_CONTINUATION.md)
- [Gradebook](GRADEBOOK_IMPLEMENTATION_PLAN.md)
- [Activity-contributed gradebook actions](GRADEBOOK_PLUGIN_ACTIONS.md): generic activity-owned download contracts, authorized roster scope and original homework ZIP downloads.
- [Activity logs and student actions](ACTIVITY_LOGS.md): shared report history, scoped pagination, per-student submission actions and confirmed class-wide recovery/cancellation.
- [Inspecting work in progress](WORK_IN_PROGRESS_INSPECTION.md): read-only saved-work views, current Test questions, file previews and progress-load recovery.
- [Teacher answer PDF/ZIP exports](ANSWER_EXPORTS.md)
- [Student course exports](STUDENT_COURSE_EXPORTS.md): teacher opt-in, site/course usage rights, attribution and watermarks, visible PDFs/original files, learner-only answers and access limits.
- [Activity bank access](ACTIVITY_BANK_ACCESS.md) covers sharing, content permissions, bank history, publication and revocation.
- [Role authorization and multi-teacher E2E plan](ROLE_AUTHORIZATION_E2E_IMPLEMENTATION_PLAN.md)
- [Student groupings and teams](STUDENT_GROUPINGS.md)
- [Team activity submissions](TEAM_ACTIVITY_SUBMISSIONS.md): approved shared-workspace, membership, individual challenge and grading rules; implementation checkpoints.
- [Submission stages and scheduling](ACTIVITY_SUBMISSION_STAGES.md): plugin-declared phases, independent teacher activation, core deadlines/time limits, per-stage SEB, homework compatibility and test coverage.
- [Activity assignment exceptions and live settings](ACTIVITY_ASSIGNMENT_EXCEPTIONS.md)
- [Activity messaging](ACTIVITY_MESSAGING.md)
- [Student solution release](ACTIVITY_SOLUTIONS.md)
- [Activity content access after attempts end](ACTIVITY_CONTENT_ACCESS.md)
- [Live question edits, audit, and grade privacy](LIVE_ACTIVITY_AUTHORING.md)
- [Student model](STUDENT_MODEL_IMPLEMENTATION_PLAN.md)
- [Student view](STUDENT_VIEW_IMPLEMENTATION_PLAN.md)
- [Compound Test activity](TEST_COMPOUND_ACTIVITY_IMPLEMENTATION_PLAN.md)
- [Edit action bar rollout inventory](EDIT_ACTION_BAR_ROLLOUT_INVENTORY.md)
- [Security boundaries](SECURITY_BOUNDARIES.md): access, request/upload/export limits, authentication, rendering, credentials, sandboxing, and upgrade requirements.
- [Security remediation tracker](SECURITY_REMEDIATION_TRACKER.md) (local, ignored): defensive review status; private evidence remains outside the repository.

Implementation plans contain design rationale and delivery state. They are not required reading for unrelated work.

## Operations

- [Initial Ubuntu/Apache deployment](DEPLOYMENT_UBUNTU_APACHE.md)
- [Upgrade and rollback](DEPLOYMENT_UPGRADE_UBUNTU_APACHE.md)
- [Release notes template](RELEASE_NOTES_TEMPLATE.md)

## Point-In-Time Records

- [Live activity settings verification — 2026-10-12](LIVE_ACTIVITY_SETTINGS_VERIFICATION_2026-10-12.md)
- [Automatic assignment and team-choice verification — 2026-10-12](TEAM_CHOICE_VERIFICATION_2026-10-12.md)
- [Activity exception verification — 2026-10-12](ACTIVITY_EXCEPTIONS_VERIFICATION_2026-10-12.md)
- [Grouping verification — 2026-10-12](E2E_RUN_2026-10-12.md)
- [E2E run — 2026-09-07](E2E_RUN_2026-09-07.md)

Point-in-time records preserve evidence; they are not current product reference unless explicitly linked from an active issue or task.

## Document Ownership Rules

- Root `README.md`: orientation, setup, commands, and links only.
- Root `docs/PROJECT_MEMORY.md`: short cross-cutting invariants only.
- `docs/reference/`: detailed searchable platform reference that is not loaded by default.
- Implementation plans: feature rationale, phases, status, and deferred decisions.
- Plugin README: concise purpose, capabilities, package map, and links.
- Plugin `PROJECT_MEMORY.md`: only non-obvious invariants and failure-prone decisions.
- Plugin `docs/`: detailed behavior grouped by subject.
- Deployment docs: executable operational procedures; do not summarize steps elsewhere.

Prefer one canonical owner and links over copied paragraphs. When moving information, update inbound links and leave no second normative version.
