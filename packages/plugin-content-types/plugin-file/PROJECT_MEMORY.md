# File Content Plugin Memory

- Preserve original PDF/archive bytes in course exports even when host-generated pages receive attribution/watermarks. Usage-rights policy and page decoration remain host-owned; see [export integration](README.md#student-course-exports).

- Plugin key: `file-content`.
- Content type key: `file`.
- Uploaded bytes are stored under `storage/course-content-files/:courseId`.
- Safe file metadata lives in `CourseContentResource.metadata`: `originalName`, `storedName`, `mimeType`, `size`, and `setupStatus`.
- Course and group content rows derive uploaded-file icons from the stored MIME type through the platform's centralized Tabler icon layer; missing or generic binary MIME types use the neutral file icon.
- The server plugin implements `getEmbeddingDocuments` and owns file-specific extraction. It currently supports text/source-like files and a basic local PDF text extractor, returning diagnostics instead of throwing for unsupported file types.
- The server plugin implements `indexEmbeddingDocuments` and `searchEmbeddingDocuments`. The legacy dev index remains under `embeddingIndex`; prepared semantic consumers use `indexing.prepare` and private core storage.
- No plugin-owned table is used; source metadata stays on the generic resource and prepared indexes use private core storage.
- The server `duplicate` handler copies safe metadata and shares the immutable `storedName` file reference, but removes `embeddingIndex`. A future mutable/object-storage backend must replace this with explicit reference counting or physical copy semantics.

- Reuse `ActionIcon` from `@cognelo/activity-ui` and the shared [action-button rules](../../../docs/ACTION_BUTTONS.md); keep localized labels and action semantics, without plugin-local SVG/emoji substitutes.

- Use bounded form parsing and the shared no-follow storage opener for downloads and extraction. Never trust a metadata path or restore the backtracking PDF literal regex; malformed and whitespace-heavy input must remain linear.

- Validate multipart title and original filename through the existing shared/plugin schemas before writing bytes. A failed metadata validation must leave neither a staged file nor a changed resource.

- The prepared service extracts text-based PDFs with bounded Poppler execution and indexes reusable semantic vectors through core. Reject unreadable/empty PDFs; OCR is not implemented.


- Own `indexing.policy` and `indexing.prepare`; core supplies authorized embedding storage and search. Never call a sibling plugin. Prepared semantic indexes remain outside public resource metadata. See [service contract](../../../docs/MATERIAL_EMBEDDING_SERVICES.md).

- Prepared ZIP extraction is file-plugin-owned (`archive-text.ts`), never a call to the homework plugin. Bound archives to 25 MB/1000 directory entries and selected text to 200 files, 512 KB each, 4 MB total. Check paths, encryption, symlinks, local/central headers, declared/actual sizes and CRC before returning any documents; zlib must enforce the output ceiling even when metadata lies. Do not execute files, write extracted content to disk, or recurse into nested archives. Skip binaries, generated directories and macOS metadata. Preserve per-entry paths and source provenance; empty/binary-only archives fail explicitly.

- [Student course exports](README.md#student-course-exports) use the explicit server `studentExport` hook. Export original uploaded bytes and the original filename through the same no-follow scoped opener as downloads. Check the 25 MiB limit and stored size before buffering; never extract or execute the file for export.

- [Test attachments](README.md#test-attachments) use Test-bound staging receipts and immutable saved bytes. Preserve physical files referenced across course/bank copies and revisions. Resolve downloads from the authorized Test element ID.
