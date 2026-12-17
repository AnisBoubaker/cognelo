# Activity bank access

Owners and administrators open **⋯ → Manage access** from the catalogue or a bank. Search by name or email for an active teacher or course designer. Select a person to grant access, change their permissions, or revoke access. Existing banks start private to their owners and administrators. The catalogue groups accessible banks under **My banks** and **Shared with me**. Administrators can also open **Other banks**. The people icon beside the owner counts active teachers and course designers with explicit access. Owners and administrators have implicit access and are excluded. A count of zero indicates a private bank.

| Permission | What it allows |
| --- | --- |
| Read | Browse folders, inspect activities and reusable Tests, see solutions, rubrics and private tests, and import published versions into managed courses of the same subject. |
| Edit | Update and publish existing activities, change their grading material, rename folders, reorganize items, and publish a linked course copy back to the bank. |
| Create | Add activities, Test questions, materials and folders. Duplicate activities, generate variations, and publish a new course activity or Test to the bank. |
| Delete | Remove activities, Test questions, materials and folders. Folder deletion preserves activities at the bank root. |

Every grant includes Read. Create and Delete independently require Edit. Clearing Edit clears both. Moving between banks requires Delete at the source, Create at the destination and matching subjects. Removing an entire bank, editing its settings, viewing its history and managing access remain owner and administrator actions. Only administrators can transfer ownership. A transfer clears any existing grant for the new owner.

## Course copies and revocation

Course membership grants no bank rights. Course content pickers list readable banks. **Publish to a bank** creates and links a new version for an independent course activity. A course Test uses its dedicated publication flow. **Sync with bank** uses Read for status and retrieval, and Edit for publication. Existing attempt and compound Test synchronization restrictions still apply.

Every protected request resolves the user's bank grant from the database. Open bank workspaces refresh permissions on focus. Revocation immediately blocks new reads, imports, synchronization and edits. Existing course copies keep their own authoring, grading material, activity settings and attempts. Course responses include version provenance without embedding the bank draft. Access to copied media can also come from the course.

## Persistence and audit

Apply the additive core migration `202612170001_activity_bank_access` with `npm run db:migrate:all`. The presence of an `ActivityBankGrant` row grants Read. The three additional flags are constrained in the API and database. A bank row lock and grant revision protect concurrent permission edits from stale saves. Eligible global roles are checked on access. Owners and administrators have implicit full rights.

The bank's `access` route supports caller permissions, collaborator search for owners and administrators, grants and paginated history. PUT accepts a target user, the current grant revision (null for a new grant), and rights (null to revoke). **History** records actor, time, action and target. Permission events preserve before and after rights. Core records the mutation and event together. Plugin-private saves use the [bank dispatcher](plugin-authoring/04-building-a-plugin.md) to record successful declared writes. Events omit authored content and private answers. Bank deletion removes its grants and history.

See [role checks](ROLE_AUTHORIZATION_E2E_IMPLEMENTATION_PLAN.md) and [browser coverage](../tests/e2e/README.md).
