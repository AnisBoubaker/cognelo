import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { mkdir, open, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { z } from "zod";
import { AppError, readBoundedFormData } from "@cognelo/core";
import type { TestMaterialAdapter, TestMaterialContext } from "@cognelo/content-type-sdk/server";

const maxBytes = 25 * 1024 * 1024;
const fileMetadata = z.object({
  fileId: z.uuid(),
  originalName: z.string().min(1).max(255),
  size: z.number().int().min(0).max(maxBytes)
});
const uploadDay = z.iso.date();
const storage = () => path.resolve(process.cwd(), "../../storage/test-material-files");
const scope = (context: TestMaterialContext) => [context.courseId ? "course" : "bank", context.courseId ?? context.activityBankId, context.activityId].join("/");
const unavailable = () => new AppError(404, "TEST_FILE_UNAVAILABLE", "This Test attachment is unavailable.");

async function readReceipt(directory: string) {
  const value = JSON.parse(await readFile(path.join(directory, "receipt.json"), "utf8"));
  return fileMetadata.extend({ scope: z.string() }).parse(value);
}

async function removeExpiredStages(stagingRoot: string) {
  const earliest = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString().slice(0, 10);
  for (const entry of await readdir(stagingRoot, { withFileTypes: true })) {
    if (entry.isDirectory() && uploadDay.safeParse(entry.name).success && entry.name < earliest) {
      await rm(path.join(stagingRoot, entry.name), { recursive: true, force: true });
    }
  }
}

export const testFileMaterial: TestMaterialAdapter = {
  async upload(request, context) {
    const form = await readBoundedFormData(request);
    const file = form.get("file");
    if (!(file instanceof File)) throw new AppError(400, "VALIDATION_ERROR", "Choose a file.");
    if (file.size > maxBytes) throw new AppError(413, "UPLOAD_TOO_LARGE", "Files must be 25 MB or smaller.");
    const metadata = fileMetadata.parse({ fileId: randomUUID(), originalName: file.name || "file", size: file.size });
    const day = new Date().toISOString().slice(0, 10);
    const root = path.join(storage(), "staged");
    const directory = path.join(root, day, metadata.fileId);
    await mkdir(directory, { recursive: true, mode: 0o700 });
    try {
      await removeExpiredStages(root);
      await writeFile(path.join(directory, "content"), new Uint8Array(await file.arrayBuffer()), { mode: 0o600, flag: "wx" });
      await writeFile(path.join(directory, "receipt.json"), JSON.stringify({ ...metadata, scope: scope(context) }), { mode: 0o600, flag: "wx" });
      return { ...metadata, uploadDay: day };
    } catch (error) {
      await rm(directory, { recursive: true, force: true });
      throw error;
    }
  },

  async normalize(input, context, previous) {
    const fileId = z.uuid().parse(input.fileId);
    if (fileId === previous?.fileId) return fileMetadata.parse(previous);
    const day = uploadDay.parse(input.uploadDay);
    const staged = path.join(storage(), "staged", day, fileId);
    const retained = path.join(storage(), "files", fileId);
    let receipt;
    try {
      receipt = await readReceipt(staged);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      // A repeated save can reach an upload already promoted by the first request.
      receipt = await readReceipt(retained).catch(() => { throw unavailable(); });
    }
    if (receipt.fileId !== fileId || receipt.scope !== scope(context)) throw unavailable();
    await mkdir(path.dirname(retained), { recursive: true, mode: 0o700 });
    try {
      await rename(staged, retained);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      if ((await readReceipt(retained)).scope !== scope(context)) throw unavailable();
    }
    return fileMetadata.parse(receipt);
  },

  studentMetadata(input) {
    const parsed = fileMetadata.safeParse(input);
    return parsed.success ? parsed.data : {};
  },

  async download(input) {
    const metadata = fileMetadata.parse(input);
    const descriptor = await open(path.join(storage(), "files", metadata.fileId, "content"), constants.O_RDONLY | constants.O_NOFOLLOW)
      .catch(() => { throw unavailable(); });
    try {
      const stat = await descriptor.stat();
      if (!stat.isFile() || stat.size !== metadata.size) throw unavailable();
      return new Response(Readable.toWeb(descriptor.createReadStream()) as ReadableStream, { headers: {
        "Cache-Control": "private, no-store",
        "Content-Type": "application/octet-stream",
        "X-Content-Type-Options": "nosniff",
        "Content-Length": String(stat.size),
        "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(metadata.originalName).replace(/['()*]/g, c => "%"+c.charCodeAt(0).toString(16))}`
      } });
    } catch (error) {
      await descriptor.close();
      throw error;
    }
  }
};
