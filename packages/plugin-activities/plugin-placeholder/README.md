# Plugin: Placeholder

This README is for the placeholder plugin only.

Its generic teacher information panel and Concepts tab use the [shared activity presentation](../../../docs/ACTIVITY_AUTHORING_UI.md).

The placeholder plugin exists as a minimal activity shell while a real pedagogical activity is still being designed.

## Purpose

`@cognelo/plugin-placeholder` provides:

- a lightweight registered activity type
- localized labels
- a minimal plugin boundary example

## Activity Type

- `placeholder`

## Current State

This plugin intentionally relies only on core bank/course activity records for real activity behavior.

It explicitly declares Student view as unsupported, so the preview route shows a safe unavailable message instead of falling back to an ordinary renderer. Any future learner interaction must add an explicit non-recording preview adapter before changing that declaration.

Its linked course copies therefore use the platform's generic bank synchronization without a plugin hook. Core locks bank-to-course retrieval after any attempt, while course-to-bank publication remains available to users with bank-write permission.

Its immutable bank versions are also compared entirely by the shared core diff visualizer.

Draft saves create no version; a changed save explicitly marked Published creates the next immutable snapshot.

It also declares two dummy plugin-owned tables, `PluginPlaceholderDummyRecord` and `PluginPlaceholderDummyAudit`, so the platform plugin activation/deactivation backup and restore flow can be tested with a low-risk plugin. Those tables live in this plugin's local Prisma schema and migration manifest.

If this placeholder ever grows custom authoring or settings UI, that form should register with `useUnsavedChangesGuard` from `@cognelo/activity-ui`.

Teacher activity reports use the shared three-dot **Activity actions** menu for activity-wide operations. The context-sensitive Back link stays visible outside it; student-specific actions remain in row menus. See [report actions](../../../docs/ACTION_BUTTONS.md#activity-report-actions).

## Contributor Workflow

When changing this plugin, update:

- `packages/plugin-activities/plugin-placeholder/README.md`
- `packages/plugin-activities/plugin-placeholder/PROJECT_MEMORY.md`

The shared [activity content closure setting](../../../docs/ACTIVITY_CONTENT_ACCESS.md) can restrict student access after effective attempts or closing dates end. The host then shows only receipts and released grade totals; staff records remain available.
