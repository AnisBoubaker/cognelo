# Plugin: File Content

`@cognelo/plugin-file-content` owns uploaded file content resources.

It provides picker metadata, upload/download behavior, safe file metadata, embedding source hints, extracted embedding documents for supported files, and vector search handlers. Safe file metadata stays in `CourseContentResource.metadata`; legacy deterministic indexes remain there for older consumers. Prepared semantic indexes use core private storage.

Course content rows pass the stored `mimeType` to the platform icon layer, which selects semantic Tabler icons for PDFs, office documents, spreadsheets, presentations, images, audio, video, archives, code/text, and unknown files.

The file plugin owns file-specific extraction. The prepared service handles source/plain text, text-based PDFs through bounded Poppler extraction, and source/text entries inside ZIPs. Archives are read in memory with bounded expansion, path/header/checksum validation, and no code execution. Executables, nested archives, generated folders and macOS metadata are skipped; an archive without readable source/text fails with an actionable explanation. Older extraction handlers retain the basic local PDF compatibility path.

Course content duplication copies the safe file metadata while sharing the immutable stored-file reference. The copied resource drops any derived embedding index so it can be rebuilt under the new resource identity.

Interface actions use the shared [button style and semantic icons](../../../docs/ACTION_BUTTONS.md), including teacher and learner controls.

Uploads validate titles (180 characters) and original filenames (255 characters) before staging, use bounded multipart reads and remove staged files after persistence failures. Download and extraction share the server-owned storage containment check. Basic PDF extraction scans literal strings in linear time, including malformed files. See [security boundaries](../../../docs/SECURITY_BOUNDARIES.md).

The [Coding Homework workflow](../../../docs/CODING_HOMEWORK_SUBMISSION_WORKFLOW.md#initial-material-formats) consumes this plugin’s prepared PDF/text service. Scanned PDFs require OCR before upload; unreadable PDFs fail explicitly.

## Prepared embedding service

This material provides plugin-owned preparation/refresh through core. See [material embedding services](../../../docs/MATERIAL_EMBEDDING_SERVICES.md) for source extraction, reuse, freshness and limits. The prior deterministic index handlers remain a legacy compatibility path; Coding Homework uses the prepared semantic service.

## Student course exports

The optional server `studentExport` handler contributes to the teacher-enabled [course ZIP](../../../docs/STUDENT_COURSE_EXPORTS.md). Export original uploaded bytes and the original filename through the same no-follow scoped opener as downloads. Check the 25 MiB limit and stored size before buffering; never extract or execute the file for export. Core owns actual learner enrollment, effective folder/section visibility, plugin activation and final access revalidation.

Original PDFs and archives remain byte-for-byte unchanged when the host adds copyright attribution and optional Confidential watermarks to generated PDFs. Rights-of-use policy and page decoration belong to the host, outside file-plugin storage and extraction.

## Test attachments

The File material in a course or reusable bank Test accepts a title and an upload of up to 25 MiB. The server stages the bytes under private `storage/test-material-files/staged` and issues a receipt bound to the owning Test. Saving the layout promotes the file to immutable storage under `storage/test-material-files/files`. Later uploads clear expired staging directories. Saved metadata contains the opaque file ID, original filename and byte count.

A learner download resolves the attachment from the authorized current or submitted Test layout, then streams the original bytes. Copies, published versions and retained revisions continue to reference those bytes, including after the author replaces the attachment in a draft. Include the entire Test attachment directory in instance storage backups. See [Test composition](../../../docs/TEST_COMPOUND_ACTIVITY_IMPLEMENTATION_PLAN.md#material-and-page-authoring).
