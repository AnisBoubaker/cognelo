# Automatic activity learning targets

The shared **Concepts** tab offers **Select targets automatically** for course and bank activity editors. It uses the teacher's selected activity-generation AI connection and the owning subject's active concept catalogue. Configure that connection in AI preferences and add subject concepts before using the action.

The action reads the saved title, description, prompt and available reference solution. Save recent activity or solution edits before requesting suggestions. It selects existing concepts, exact skills and relevant misconceptions rather than creating catalogue entries. A relevant concept without skills or misconceptions can be selected as a whole concept.

Suggestions replace only the Concepts draft after confirmation when a selection already exists. Review or adjust the result and use the ordinary **Save** action to persist it. **Cancel** discards unsaved selection changes. The progress dialog can cancel a pending request, and late responses cannot replace the draft after cancellation or leaving the editor. The activity's other editors stay mounted with their existing draft and undo state.

## Server boundary

Manager-only POST endpoints accept an empty body at the course or bank activity's `/knowledge-suggestions` path. Core verifies ownership before loading private evidence, obtains the catalogue from the owning subject, and returns only validated `ActivityKnowledgeConceptSelection` values. Unknown concepts and unlisted skills/misconceptions are discarded. Stable skill/misconception IDs come from stored catalogue records; older title-only catalogues retain title selections without invented IDs. Ordinary saves revalidate current subject membership.

Core reuses the plugin's read-only `aiAuthoringContext.getContent` projection for the current saved activity. Programming Exercises includes named references and completed blanks; MCQ includes answer-key source; Parsons includes correct code; Web Design includes reference files; Programming Homework includes teacher solution files. A plugin without this capability still supplies the generic saved title and description. Private evidence goes only to the selected model and never enters this endpoint's response.

For a core Test, core projects the active saved questions and materials in authored page order. A contained activity also receives the existing [preceding Test context](TEST_COMPOUND_ACTIVITY_IMPLEMENTATION_PLAN.md#ai-authoring-context) to interpret dependencies while selecting targets for that activity. This never changes question execution or attempts. Model correction retries retain the catalogue and full activity evidence. No database migration or environment variable is required.

## Verification

`activity-knowledge-suggestion.test.ts` checks authorization, owning-subject scope, private evidence, legacy/stable IDs, missing solutions, empty catalogues, cancellation and Test aggregation. The mapper suite checks filtering, concept-only selections and correction evidence retention. `tests/e2e/automatic-activity-targets.spec.ts` uses real local course/bank APIs and persistence with a controlled model boundary to check draft review, Save/Cancel, overwrite confirmation, late-response cancellation and request rejection.
