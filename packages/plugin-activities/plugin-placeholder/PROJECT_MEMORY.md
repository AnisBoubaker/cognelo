# Placeholder Plugin Memory

- [Shared authoring sections](../../../docs/ACTIVITY_AUTHORING_UI.md) are presentational. Preserve the owning editor’s draft, guarded Save/Cancel and independent operation boundaries.

This file is for placeholder-plugin memory only.

## Current Decisions

- The placeholder plugin should stay minimal.
- It declares `studentView: { mode: "unsupported" }`; preview must fail closed until the plugin gains an explicit non-recording adapter.
- It is a reference example for the plugin boundary more than a feature-heavy activity.
- If it ever grows real behavior, that behavior should remain inside this package.
- If it ever grows custom authoring or settings forms, those forms must use the shared unsaved-change guard.
- It includes two dummy plugin-owned tables, `PluginPlaceholderDummyRecord` and `PluginPlaceholderDummyAudit`, only so platform plugin activation/deactivation backup and restore flows can be tested. They are modeled through the plugin-local Prisma schema/client rather than the core Prisma schema.
- It currently needs no real plugin-owned persistence or bank-to-course copy hook because generic bank/course activity config is enough.
- It also needs no explicit synchronization hook: core copies its generic authoring state, locks bank-to-course retrieval after attempts, continues to allow course-to-bank publication, and enforces bank permissions.
- It needs no bank-version diff extension; the shared core visualizer covers its generic version snapshots.
- Its bank drafts follow core publication versioning: only a changed Published save creates an immutable version.

- Honor the host [activity content closure policy](../../../docs/ACTIVITY_CONTENT_ACCESS.md) for prompts, histories, solutions, and files. Final submission may return a host-handled closure signal instead of a review payload; preserve records and finalization cleanup.

- Teacher report actions stay in the host-owned Activity actions menu across activity types; the context-sensitive Back link stays visible. Keep plugin permissions, eligibility, handlers and confirmation/reason flows unchanged. See [shared report actions](../../../docs/ACTION_BUTTONS.md#activity-report-actions).
