# Teacher answer exports

This document covers teacher downloads of student answers. Teacher-enabled learner downloads of the whole visible course use the separate [student course export](STUDENT_COURSE_EXPORTS.md) projection and ZIP workflow.

Teachers open **Export student answers** from the activity report’s three-dot Activity actions menu (Class overview, Student results or Logs), or **Export answer as PDF** from a student's result-row menu. The individual dialog selects the exact submitted attempt, defaulting to the latest. Both dialogs offer **Include the prompt with each answer** (on by default) and **Include grades, rubric scores, comments and test results** (off by default).

Bulk export lists only students with submitted or graded attempts within the authorized course/section scope. Check all / Uncheck all and individual checkboxes control the selection. Teachers choose the latest submitted attempt (default) or all submitted attempts, and either one combined PDF or a ZIP containing one PDF per selected student enrollment. Multiple attempts for a student stay together in that student's PDF. Each attempt starts a new page. Filenames include a sequence number to avoid collisions between duplicate names. Started and deleted attempts never qualify; invalid, foreign, or concurrently removed selections fail instead of silently exporting a different student's work.

Exporting reads stored answers and the latest recorded grading evidence; it never reruns tests, calls AI, starts/submits attempts, marks messages read, or changes grades. Ungraded submissions remain exportable and are labelled ungraded when grading is included. Each attempt's recorded grade is labelled separately from the current gradebook grade, so teacher overrides and best/weighted-average selections are not attributed to an unrelated historical attempt. Teacher override comments accompany the current gradebook grade. Enabling grading includes recorded results and human-facing feedback, not raw model requests, provider credentials, internal provenance, or grading instructions. Disabling it suppresses all score/result/rubric/comment and correctness content.

## Content and boundaries

**Export team answers** in a team’s Student results menu opens the same PDF/ZIP options. Both roster lookup and export execution restrict enrollments to the named team in the section’s configured assignment grouping. A stale selection containing a former member is rejected.

`grading.supportsAnswerExport` advertises the capability. A server plugin registers `submissionExport.getContent`, scoped by activity type, to project its own submitted work into Markdown, code, and tables. Core authorizes and selects students/attempts; the API owns document layout and downloads. Core never queries plugin tables or guesses their payload formats.

- MCQ: selected choices; optional question text and available choices; optional answer key and saved feedback. Question numbers remain when prompts are omitted.
- Programming Exercises: submitted source, latest saved automatic-test results, rubric scores and saved feedback. No Judge0 or model call occurs.
- Parsons: submitted block order and indentation, optional prompt and saved feedback. No reevaluation occurs.
- Web Design: submitted files rendered as escaped source, plus optional saved Playwright results and comments. Student HTML/JavaScript is never executed.
- Programming Homework: stored text/source files and challenge answers, optional assignment Markdown/question text, appended assignment-PDF pages, and teacher comments. Binary attachments are identified by filename/size rather than executed or converted into source. The PDF is not a replacement for downloading original uploaded attachments.
- Compound Tests: the submitted manifest determines item membership/order; stored child responses and submission-time revision prompts/config are used where available. Child exports use the same plugin contracts. Recovered, submitted-ungraded saved responses remain exportable.

Standalone activities without a stored prompt snapshot use their current authored prompt, matching teacher review. A missing or inaccessible image is visibly identified in the PDF. Markdown tables, code, inline/display formulas, and authorized uploaded images render in the document. Public remote raster images are fetched without session headers, with DNS-pinned public IPv4 checks, revalidated redirects, and byte/time limits. The renderer itself is offline, enables Chromium sandboxing, and denies network requests and scripts. Its process receives only browser/font environment variables, never application secrets; a data-only image/font CSP also blocks CSS-based resource loads. Raw submitted HTML is escaped. Uploaded homework assignment PDFs, when prompts are enabled, follow the associated attempt; their page artwork is embedded into clean pages without copying document scripts/actions.

`GET /api/courses/:courseId/gradebook/activities/:activityId/answers-export` returns eligible student/attempt metadata. `POST` accepts the shared `AnswerExportRequestSchema` and returns PDF or ZIP with `Cache-Control: no-store`. Both routes enforce course/section grading access; a learner cannot use them. POST revalidates every selected participant and exact attempt. Files are generated in memory and returned only to the requesting teacher; there is no stored public export URL. The UI uses the shared blocking progress dialog and restores options on a failed export.

Exports are bounded to 500 selected enrollments and 1,000 attempts. Two per-process slots cover preparation through rendering; authorization precedes bounded 2 MiB request parsing. A SQL size preflight caps stored metadata/revisions/results at 32 MB before loading; incremental projected text and PDF attachments share 64 MB. HTML is capped at 64 MB before and during image substitution, including repeated cached images; substitution assembles fragments without repeated full-document replacement. Output files share 128 MB. Each export admits 100 unique images, 20 MB of total image bytes, and 30 seconds of image work. Remote images additionally have a 10 MB per-image ceiling and five-second deadline per hop including DNS, within the shared redirect budget; failed transfers still consume budget. Inline and authorized `/api/media-assets/` images share the same byte allowance. Larger selections fail with guidance to select fewer students; no answer is silently truncated.

## Individual grading reports

Programming Homework offers **Download grading report (PDF)** in each teacher result row and in **Review and grade**. A teacher can download the saved state before release, including an ungraded submission. The review dialog uses the submission being viewed. A student can download their own report from the Grades tab or the graded activity after release, subject to the same content-access policy as the released details.

Page one shows the recorded grade, any override or late adjustment, and the points from each grading component. Subsequent pages show recorded test outcomes and per-function points, rubric criterion titles and comments, and the saved questions, answers and evaluations. Private runner output, model artifacts and grading directions stay out of the PDF. Reports use the existing offline PDF renderer and revalidate the authorized grade and submission before delivering the file.

## Runtime installation

The API uses pinned Playwright Chromium for **trusted, escaped, script-disabled print HTML**. This runs in the API environment and is separate from the Web Design execution runner. Install the API's Chromium before using this feature on a new machine:

```bash
npm run pdf:install-browser
```

On Linux, install system dependencies as root and the browser as the application service account. Use a shared browser-cache directory accessible to that account, and set the same `PLAYWRIGHT_BROWSERS_PATH` in its service environment:

```bash
sudo npx playwright install-deps chromium
sudo apt-get install -y fonts-noto-core fonts-noto-cjk
sudo install -d -m 0750 -o instance1 -g instance1 /srv/cognelo/instance1/shared/browsers
sudo -u instance1 env PLAYWRIGHT_BROWSERS_PATH=/srv/cognelo/instance1/shared/browsers npm run pdf:install-browser
```

Run those commands from the checked-out release directory. Refresh the cached browser when the pinned Playwright version changes. The fonts provide multilingual PDF text, including Arabic and Chinese. KaTeX fonts are embedded from the locked package; printing does not require a CDN.

Linux hosts must permit unprivileged user namespaces for the selected Chromium executable, including any required AppArmor profile. Keep the sandbox enabled; follow [Chromium’s host-policy guidance](https://chromium.googlesource.com/chromium/src/+/main/docs/security/apparmor-userns-restrictions.md) if the host rejects its namespace sandbox. Test an actual export during upgrade rehearsal.

Alternatively, `PDF_CHROMIUM_EXECUTABLE_PATH` can select an already-installed compatible Chrome/Chromium executable. Local browser testing's `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` is also honored, so development can use its configured Chrome. Teacher answer exports need no database migration; the separate student course opt-in adds its documented Course column.

Teacher and student exports share the two per-process slots and a four-minute operation lifetime. The shared renderer closes Chromium on cancellation/timeout, propagates the original abort reason and releases its slot in all cases. Its 30-second image-work budget excludes time spent printing PDFs while retaining shared byte/cache limits across documents. Student image projections add an export-owner allowlist and trusted activity-scoped SEB validation before the ordinary delivery check.

Student course exports supply their own repeated copyright footer and optional watermark. Their appended artwork receives a clipped, Unicode-capable notice PDF above reserved pagination space. Teacher answer exports retain their existing prompt/grading selections and pagination; site/course student-export rights do not apply to that separate staff workflow.

## Verification

Core tests cover grading scope, submitted-only selection, latest/all/exact attempts, changed selections, grade suppression, and Test revision/order preservation. Renderer tests cover escaped content, option isolation, filenames, and denied private image targets. E2E scenarios download real PDF/ZIP files from bulk and individual actions, check access denial and selection behavior, and verify exports do not mutate attempts. PDFs are rendered with Poppler for visual review of code wrapping, tables, formulas, page breaks, and footers.
