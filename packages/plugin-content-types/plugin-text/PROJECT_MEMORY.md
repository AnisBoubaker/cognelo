# Text Content Plugin Memory

- Plugin key `text-content`; content type key `text`. No plugin-owned table.
- Persist authored Markdown in `metadata.body` with `format: "markdown"`. The dedicated editor reuses shared `RichTextEditor`; student views use sanitized `MarkdownRenderer`.
- The settings-only form forwards only `displayMode` and `openInNewTab` to the host, with visibility handled separately. Never resend stored body/derived metadata: imported notes may exceed authoring limits, and another editor may have saved newer text. The dedicated text editor still owns its full draft.
- Missing `displayMode` means `inline`. `page` and `modal` are alternatives. `openInNewTab` defaults to false and only affects page mode. The modal is 80vw wide.
- Declare `markdownFields: ["body"]`; core transactionally retains uploaded images on resource saves/copies. Never bypass media ownership and section visibility checks.
- Embedding extraction uses only the Markdown body. The legacy deterministic development vector index remains `metadata.embeddingIndex`; duplication removes it for independent rebuilding.
- Editor and reader navigation reuse the activity header action layout and shared “Back to course” translation; do not introduce local wording or alignment.
- Keep host integration generic through renderer, editor, settings, and presentation registry keys. See [reference](docs/REFERENCE.md) and [media lifecycle](../../../docs/MEDIA_ASSETS.md).

- Reuse `ActionIcon` from `@cognelo/activity-ui` and the shared [action-button rules](../../../docs/ACTION_BUTTONS.md); keep localized labels and action semantics, without plugin-local SVG/emoji substitutes.

- Keep fenced-code syntax highlighting in the shared Markdown renderer and preserve the declared language/source through Visual edits.
- Keep rendering behind the shared raw-HTML allowlist and sanitizer. Authored styles/forms/attributes must never become live page markup; use the editor’s Markdown image and formatting features instead.

- Modal text readers keep the localized close cross in a sticky header; full-screen editing exits through the top cross without remounting or losing draft content. Card hover transforms must be disabled while a descendant rich-text editor is fullscreen, because they otherwise make fixed positioning relative to the card. See [dialog headers](../../../docs/DIALOGS.md).

- Own `indexing.policy` and `indexing.prepare`; core supplies authorized embedding storage and search. Never call a sibling plugin. Prepared semantic indexes remain outside public resource metadata. See [service contract](../../../docs/MATERIAL_EMBEDDING_SERVICES.md).

- [Student course exports](docs/REFERENCE.md#student-course-exports) use the explicit server `studentExport` hook. Export only the saved public Markdown body; omit embedding indexes and other metadata. Authorized images use the shared media references.

- Test elements retain their Markdown body under the owning Test layout. Use the plugin’s bounded body schema and shared sanitized renderer. See [Text in Tests](docs/REFERENCE.md#text-in-tests).
