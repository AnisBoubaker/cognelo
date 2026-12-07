# Activity authoring sections

Teacher activity editors share bordered sections with tinted headers, semantic icons and grouped controls. The presentation is provided by `AuthoringSection` from `@cognelo/activity-ui`. The host owns the matching Concepts presentation.

## Shared component

`AuthoringSection` accepts a title, an `ActionIcon` name, optional contextual help, optional header actions, children, a teal or violet tone, an optional class and a heading level of 2 or 3. It creates a semantic section with a heading while retaining unique form-control labels. The title container expands into available header space before wrapping. Actions wrap within narrower headers.

Use teal for ordinary content and controls, and violet for private references, grading or generation. Keep visible labels and semantic icons alongside the colors. Ordinary actions retain the shared outlined button recipe. Boolean settings use `ToggleSwitch`; file, function, answer and material selections retain checkboxes.

The section body groups related fields and editors. Responsive grids stack when their container becomes narrow. Editors retain their existing height, model identity, syntax protection and fullscreen controls. Contextual help follows its heading on the same line.

## Editors

- Programming Exercises group exercise details, prompt, source files, grade composition, practice limits, automatic feedback and weighted rubric criteria. Visible practice tests and private grading tests retain their focused overview/editor workflow.
- MCQ groups activity details, optional AI generation, settings and automatic feedback. Its portable source and live student preview sit in separate sections alongside each other on wide screens and stack on narrower screens.
- Parsons groups activity details, prompt, private solution and line-group/precedence authoring. Selection rails and group operations remain attached to the original solution editor. Its interactive Preview tab follows Concepts and keeps its local reconstruction state across navigation.
- Web Design retains Setup, Solution files, Student starting files and Playwright tests. Source editing and reference preview have separate sections; sample and hidden tests have distinct headers with their Add actions.
- Programming Homework retains its top and left navigation. Assignment details, instructions, PDF, provided files, private solution, requirements, question generation, submission limits, simulation, per-function tests and rubric grading use shared sections. Reference materials remains a core-owned surface.
- Course and reusable bank Tests group assessment details and question/page composition into separate sections. Generic unsupported activity shells use the shared information-section presentation.
- Concepts uses the same heading, selection and skill/misconception treatments across activity types.

## Mounted authoring previews

Definitions may opt into `authoring.previewTab`. The host places Preview immediately after Concepts and provides `useActivityEditorPreviewPortalTarget` to the web composition layer. The owning plugin renders its existing preview into that mounted target and retains its state with the authoring draft. Hidden preview panels suspend their keyboard shortcuts.

## Draft and operation ownership

Sections are presentational. Keep field state, validation, permissions, navigation guards and Save/Cancel with their existing owners. Maintain the same activity draft across mounted top/left tabs. Explicit uploads, solution collection edits, reference preparation and reference selection retain their separate operations and persistence boundaries.

Keep generation and other long-running progress outside hidden panels. Moving an action into a section header must retain its availability checks, handler, cancellation and resulting draft. A header action never submits an enclosing form implicitly.

Sections use inline-size containment for responsive field grids. Keep fixed dialog backdrops at the form root or in a shared portal so their bounds stay tied to the viewport.

## Verification

`tests/e2e/activity-authoring-sections.spec.ts` checks normal course-editor entry points, Save/Cancel/reload, Concepts navigation and desktop/mobile containment across the activity types, including nested Web Design and Homework panels. Programming-specific coverage remains in `coding-authoring-layout.spec.ts`. Existing activity, bank-Test, file, reference and grading suites cover the corresponding workflows.
