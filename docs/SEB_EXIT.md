# Safe Exam Browser exit controls

## Activity setup

In **Activity settings → General**, enable **Require Safe Exam Browser** for a summative activity or supported submission stage. Exit settings are shared across the activity. SEB requirements still follow the [assignment and exception rules](ACTIVITY_ASSIGNMENT_EXCEPTIONS.md). Teachers save the exit settings with the assignment.

- Leave the shared quit password blank for password-free exit. A saved password appears as a placeholder. Enter a replacement or use **Clear shared password** and save.
- For individual passwords, select a length of 6–32 characters (default 12) and whether to include symbols. Saving this mode locks the generator settings. The activity keeps its individual credentials when SEB is temporarily disabled. Passwords are assigned on first use, including an advance roster download. Adding an enrollment, opening a new attempt, refreshing the page, and downloading the list again preserve existing passwords.
- In **Activity actions** or the activity’s course Content menu, choose **Download SEB quit passwords (PDF)**. The current section selection scopes the export. All sections includes the teacher's authorized sections assigned this activity. The PDF includes student names, email addresses, sections and passwords, including pending enrollments. It is available before the activity opens and before any attempts are started.
- Use **Student results → … → Manage SEB quit password** to view a student's password, replace it, or generate a fresh one. Confirm the change and download a fresh roster. A running SEB client continues using its loaded configuration until relaunched. A new configuration uses the current password.

Course-wide grading teachers and administrators can access the full roster. Section teachers can access their own sections. TAs and learners have no password-management or PDF access. Rosters are generated in memory with the shared offline renderer and the server checks access and roster consistency before delivery.

## Submission and exit

Cognelo supplies a unique quit URL per SEB launch and the optional SHA-256 quit hash in the generated configuration. Both participate in the Config Key proof. The ordinary page and the verified browser keep separate sessions. After a completed manual submission or automatic timeout submission, the learner can use **Quit Safe Exam Browser** on the section page or the closed-content receipt. A verified session can also detect completion on the existing activity heartbeat. Rendering the link requires server confirmation of that student's completed summative attempt in the corresponding section and activity.

SEB handles the link directly. As with any SEB quit link, the URL is present in the downloaded configuration. This feature controls the normal exit workflow. Existing test resume and timing settings apply independently.

## Storage and routes

Apply core migration `202612160002_seb_quit_passwords` through `npm run db:migrate:all`. The policy and student credentials live in private core tables. The shared password is stored as its SEB hash. Individual credentials use the existing instance credential key with authenticated encryption bound to the activity and enrollment. Keep that key with the instance backup. Deleting the activity removes its policy and passwords. Removing the enrollment removes its password. Activity copies start independently.

- The course activity assignment endpoint accepts an optional `sebQuit` input and returns only mode settings and a revision. Existing clients can omit the input.
- The activity's `seb-passwords` route accepts a scoped GET by participant, PATCH with a revision and optional replacement, or POST for a roster PDF. Single-password changes append an audit event with the student enrollment and actor. The audit excludes password values.
- The section's `seb-exit` route and the assigned activity's content-access response return an exit link only for a matching verified SEB session after submission.
