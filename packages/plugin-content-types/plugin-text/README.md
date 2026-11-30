# Plugin: Text Content

`@cognelo/plugin-text-content` owns Markdown course materials. Its dedicated authoring page uses the full shared visual/Markdown editor, including image uploads, tables, formulas, and viewport-filling fullscreen editing in both modes. Settings control visibility and inline, separate-page, or modal student display. Saving those options never resends or replaces the stored Markdown.

The plugin stores Markdown and presentation preferences in generic resource metadata, declares its media-bearing fields, and provides embedding document/index/search handlers. Duplication retains the body and display settings but drops the derived search index.

Teachers can also add explanatory Text to any page of a course or reusable bank Test. See [Text in Tests](docs/REFERENCE.md#text-in-tests).

See [Text material reference](docs/REFERENCE.md) for routes, defaults, image lifecycle, and validation.

Interface actions use the shared [button style and semantic icons](../../../docs/ACTION_BUTTONS.md), including teacher and learner controls.

Language-tagged code fences use the shared syntax highlighting in Visual mode and student views. See [student display](docs/REFERENCE.md#student-display).

Raw attributed HTML is displayed literally; ordinary Markdown, attribute-free formatting, images, and bounded untrusted math remain supported through the shared renderer. See [student display](docs/REFERENCE.md#student-display).

Modal readers and full-screen editors use the shared [persistent close cross](../../../docs/DIALOGS.md).

## Prepared embedding service

This material provides plugin-owned preparation/refresh through core. See [material embedding services](../../../docs/MATERIAL_EMBEDDING_SERVICES.md) for source extraction, reuse, freshness and limits. The prior deterministic index handlers remain a legacy compatibility path; Coding Homework uses the prepared semantic service.

Teacher-enabled [student course exports](../../../docs/STUDENT_COURSE_EXPORTS.md) use a safe public projection; see [export details](docs/REFERENCE.md#student-course-exports).
