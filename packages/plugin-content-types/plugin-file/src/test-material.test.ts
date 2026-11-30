import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, it, vi } from "vitest";
import { testFileMaterial } from "./test-material";

it("attaches a staged file only to its authoring Test and keeps the original bytes usable in copies and retries", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "cognelo-test-file-"));
  const cwd = vi.spyOn(process, "cwd").mockReturnValue(path.join(root, "apps", "api"));
  const bank = { activityBankId: "bank", activityId: "test-a" };
  const other = { courseId: "course", activityId: "test-b" };
  try {
    const form = new FormData();
    form.append("file", new File(["worksheet"], "Résumé (1).txt"));
    const upload = await testFileMaterial.upload!(new Request("http://localhost/upload", { method: "POST", body: form }), bank);
    await expect(testFileMaterial.normalize(upload, other)).rejects.toMatchObject({ status: 404 });
    const stored = await testFileMaterial.normalize({ ...upload, originalName: "changed", size: 100 }, bank);
    expect(stored).toEqual({ fileId: upload.fileId, originalName: "Résumé (1).txt", size: 9 });
    await expect(testFileMaterial.normalize(upload, bank)).resolves.toEqual(stored);
    await expect(testFileMaterial.normalize(upload, other)).rejects.toMatchObject({ status: 404 });
    await expect(testFileMaterial.normalize(stored, other, stored)).resolves.toEqual(stored);
    expect(testFileMaterial.studentMetadata({ ...stored, uploadDay: upload.uploadDay, scope: "private" })).toEqual(stored);
    const response = await testFileMaterial.download!(stored);
    expect(response.headers.get("Content-Disposition")).toMatch(/^attachment/);
    expect(await response.text()).toBe("worksheet");
  } finally {
    cwd.mockRestore();
    await rm(root, { recursive: true, force: true });
  }
});
