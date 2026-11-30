import { access, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  $transaction: vi.fn(),
  courseGroupActivity: { findMany: vi.fn() },
  courseGroup: { findMany: vi.fn() },
  activityAttempt: { findFirst: vi.fn() }, test: { findFirst: vi.fn() },
  contentTypePluginInstallation: { findMany: vi.fn() },
  mediaAsset: { count: vi.fn(), create: vi.fn(), deleteMany: vi.fn(), findMany: vi.fn(), findUnique: vi.fn(), updateMany: vi.fn(), update: vi.fn() },
  mediaAssetReference: { findMany: vi.fn(), createMany: vi.fn(), deleteMany: vi.fn(), count: vi.fn() },
  mediaBlob: { deleteMany: vi.fn(), upsert: vi.fn() }
}));
const authorization = vi.hoisted(() => ({
  canManageCourse: vi.fn(),
  isAdmin: vi.fn(),
  isCourseManager: vi.fn(),
  isTeacher: vi.fn()
}));
const groups = vi.hoisted(() => ({
  assertCanViewGroup: vi.fn(),
  assignmentRequiresSafeExamBrowser: vi.fn(),
  getGroupAssignedActivity: vi.fn()
}));

vi.mock("@cognelo/content-type-sdk", async (importOriginal) => ({
  ...await importOriginal<typeof import("@cognelo/content-type-sdk")>(),
  getContentTypePluginForType: () => ({ key: "text-plugin" })
}));
vi.mock("@cognelo/content-type-sdk/server", async (importOriginal) => ({
  ...await importOriginal<typeof import("@cognelo/content-type-sdk/server")>(),
  getServerContentTypePlugin: () => ({ testMaterial: { studentMetadata: (metadata: { body: string }) => ({ body: metadata.body }) } })
}));
const activityDefinition = vi.hoisted(() => vi.fn());
vi.mock("@cognelo/activity-sdk", () => ({ getActivityDefinition: activityDefinition }));
vi.mock("@cognelo/db", () => ({ prisma: db, Prisma: {} }));
vi.mock("./authorization", () => authorization);
vi.mock("./groups", () => groups);
const content = vi.hoisted(() => ({ getContentResourceForPluginRoute: vi.fn() }));
vi.mock("./course-content", () => content);

import { collectMediaGarbage, extractMediaAssetIds, getMediaAssetForDelivery, getMediaMaintenanceOverview, reconcileMediaAssetReferences, uploadMediaImage } from "./media-assets";

let storageRoot = "";

describe("media asset references", () => {
  beforeEach(async () => {
    vi.clearAllMocks(); activityDefinition.mockReturnValue(undefined);
    storageRoot = await mkdtemp(path.join(tmpdir(), "cognelo-media-test-"));
    process.env.MEDIA_STORAGE_ROOT = storageRoot;
    db.$transaction.mockImplementation(async (callback) => callback(db));
    db.mediaAsset.count.mockResolvedValue(0);
    db.mediaAsset.findMany.mockResolvedValue([]);
    db.mediaAsset.deleteMany.mockResolvedValue({ count: 0 });
    db.mediaAssetReference.findMany.mockResolvedValue([]);
    db.mediaAssetReference.createMany.mockResolvedValue({ count: 1 });
    db.mediaAssetReference.deleteMany.mockResolvedValue({ count: 0 });
    db.mediaAsset.updateMany.mockResolvedValue({ count: 1 });
    db.mediaBlob.deleteMany.mockResolvedValue({ count: 0 });
    authorization.isTeacher.mockReturnValue(true);
    authorization.isAdmin.mockReturnValue(false);
    authorization.canManageCourse.mockResolvedValue(false);
    groups.assignmentRequiresSafeExamBrowser.mockImplementation(
      (metadata) => (metadata as { requireSafeExamBrowser?: boolean } | undefined)?.requireSafeExamBrowser === true
    );
  });

  afterEach(async () => {
    delete process.env.MEDIA_STORAGE_ROOT;
    await rm(storageRoot, { force: true, recursive: true });
  });

  it("finds first-party image references recursively without treating external URLs as assets", () => {
    expect([...extractMediaAssetIds({
      prompt: "![diagram](/api/media-assets/asset123/content)",
      nested: ["/api/media-assets/asset456/content", "https://example.test/image.png"]
    })]).toEqual(["asset123", "asset456"]);
  });

  it("activates a staged upload owned by the author when content is saved", async () => {
    db.mediaAsset.findMany.mockResolvedValue([{ id: "asset123", status: "staged", createdById: "teacher-1", expiresAt: new Date(Date.now() + 60_000) }]);

    await reconcileMediaAssetReferences(db as never, { activityId: "activity-1" }, {
      description: "![diagram](/api/media-assets/asset123/content)"
    }, { actorId: "teacher-1" });

    expect(db.mediaAssetReference.createMany).toHaveBeenCalledWith({
      data: [{ activityId: "activity-1", assetId: "asset123", fieldKey: "description" }],
      skipDuplicates: true
    });
    expect(db.mediaAsset.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ["asset123"] } },
      data: { status: "active", expiresAt: null, unreferencedAt: null }
    });
  });

  it("rejects references to another author's staged upload", async () => {
    db.mediaAsset.findMany.mockResolvedValue([{ id: "asset123", status: "staged", createdById: "teacher-2", expiresAt: new Date(Date.now() + 60_000) }]);

    await expect(reconcileMediaAssetReferences(db as never, { subjectId: "subject-1" }, {
      description: "/api/media-assets/asset123/content"
    }, { actorId: "teacher-1" })).rejects.toMatchObject({ code: "MEDIA_ASSET_REFERENCE_INVALID", status: 400 });
    expect(db.mediaAssetReference.createMany).not.toHaveBeenCalled();
  });

  it("stores accepted image bytes at a sharded content address", async () => {
    db.mediaBlob.upsert.mockResolvedValue({ id: "blob-1" });
    db.mediaAsset.create.mockResolvedValue({
      id: "asset-1",
      originalName: "diagram.png",
      blob: { mimeType: "image/png", byteSize: 8 }
    });
    const file = new File([
      new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    ], "diagram.png", { type: "application/octet-stream" });

    const result = await uploadMediaImage({ id: "teacher-1" } as never, file);

    expect(result).toMatchObject({ id: "asset-1", url: "/api/media-assets/asset-1/content", mimeType: "image/png" });
    const create = db.mediaBlob.upsert.mock.calls[0][0].create;
    expect(create.storageKey).toMatch(/^blobs\/sha256\/[a-f0-9]{2}\/[a-f0-9]{2}\/[a-f0-9]{64}$/);
    await expect(access(path.join(storageRoot, create.storageKey))).resolves.toBeUndefined();
  });

  it("rejects an SVG even when its declared MIME type says image", async () => {
    const file = new File(["<svg xmlns=\"http://www.w3.org/2000/svg\"></svg>"], "diagram.svg", { type: "image/png" });

    await expect(uploadMediaImage({ id: "teacher-1" } as never, file)).rejects.toMatchObject({
      code: "MEDIA_IMAGE_TYPE_UNSUPPORTED",
      status: 400
    });
    expect(db.mediaBlob.upsert).not.toHaveBeenCalled();
  });

  it("delivers material images only through an accessible section and visible resource", async () => {
    db.mediaAsset.findUnique.mockResolvedValue({
      id: "material-image", status: "active", createdById: "teacher-2", originalName: "diagram.png",
      blob: { storageKey: "blobs/sha256/aa/aa/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", mimeType: "image/png" },
      references: [{ contentResource: { id: "resource-1", courseId: "course-1", groupId: null } }]
    });
    db.courseGroup.findMany.mockResolvedValue([{ id: "group-1" }]);
    groups.assertCanViewGroup.mockResolvedValue({});
    content.getContentResourceForPluginRoute.mockRejectedValue(new Error("Hidden in section"));
    const student = { id: "student-1", roles: ["student"] } as never;
    await expect(getMediaAssetForDelivery(student, "material-image")).rejects.toMatchObject({ status: 403 });
    await mkdir(path.join(storageRoot, "blobs/sha256/aa/aa"), { recursive: true });
    await writeFile(path.join(storageRoot, "blobs/sha256/aa/aa/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"), "image");
    content.getContentResourceForPluginRoute.mockResolvedValue({ id: "resource-1" });
    await expect(getMediaAssetForDelivery(student, "material-image")).resolves.toMatchObject({ mimeType: "image/png" });
    expect(content.getContentResourceForPluginRoute).toHaveBeenCalledWith(student, "course-1", "resource-1", { groupId: "group-1", enforceVisibility: true });
    groups.assertCanViewGroup.mockRejectedValue(new Error("Section closed"));
    await expect(getMediaAssetForDelivery(student, "material-image")).rejects.toMatchObject({ status: 403 });
  });

  it("serves Test material images only for the selected learner sitting, allowed session and available material", async () => {
    const student = { id: "learner", roles: ["student"] } as never;
    const scope = { activityId: "test-shell", groupId: "group" };
    const image = "image123";
    const storageKey = "blobs/sha256/aa/bb/" + "c".repeat(64);
    await mkdir(path.dirname(path.join(storageRoot, storageKey)), { recursive: true });
    await writeFile(path.join(storageRoot, storageKey), "image");
    db.mediaAsset.findUnique.mockResolvedValue({ id: image, status: "active", createdById: "teacher", originalName: "image.png",
      blob: { storageKey, mimeType: "image/png" },
      references: [{ fieldKey: "testLayout", activity: { id: scope.activityId, courseId: "course" } }] });
    db.courseGroupActivity.findMany.mockResolvedValue([scope]);
    const assignment = { metadata: { timeLimitMinutes: 5 }, availableUntil: null };
    groups.getGroupAssignedActivity.mockResolvedValue({ activityType: { key: "test" }, assignment });
    db.contentTypePluginInstallation.findMany.mockResolvedValue([{ key: "text-plugin" }]);
    const settings = { allowResume: false, layout: [{ kind: "material", id: "intro", contentTypeKey: "text", title: "Instructions",
      metadata: { body: "![diagram](/api/media-assets/image123/content)" } }] };
    db.test.findFirst.mockResolvedValue({ settings });
    db.activityAttempt.findFirst.mockResolvedValue(null);
    await expect(getMediaAssetForDelivery(student, image)).rejects.toMatchObject({ status: 403 });
    db.activityAttempt.findFirst.mockResolvedValue({ startedAt: new Date(), metadata: { manifest: { sessionId: "first" } } });
    await expect(getMediaAssetForDelivery(student, image, { testSessionId: "other" })).rejects.toMatchObject({ status: 403 });
    await expect(getMediaAssetForDelivery(student, image, { testSessionId: "first" })).resolves.toMatchObject({ byteSize: 5 });
    groups.getGroupAssignedActivity.mockResolvedValue({ assignment: { ...assignment, availableUntil: new Date(0) } });
    await expect(getMediaAssetForDelivery(student, image, { testSessionId: "first" })).rejects.toMatchObject({ status: 403 });
    db.activityAttempt.findFirst.mockResolvedValue({ testRevision: { settings: { layout: [] } } });
    await expect(getMediaAssetForDelivery(student, image, { testView: "previous" })).rejects.toMatchObject({ status: 403 });
    expect(db.activityAttempt.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: {
      ...scope, courseId: "course", pluginKey: "core:test", participant: { userId: "learner", role: "student" },
      lifecycle: { in: ["submitted", "graded"] }
    } }));
    db.activityAttempt.findFirst.mockResolvedValue({ testRevision: { settings } });
    await expect(getMediaAssetForDelivery(student, image, { testView: "previous" })).resolves.toMatchObject({ byteSize: 5 });
    db.contentTypePluginInstallation.findMany.mockResolvedValue([]);
    await expect(getMediaAssetForDelivery(student, image, { testView: "previous" })).rejects.toMatchObject({ status: 403 });
  });

  it("requires an active Safe Exam Browser session before delivering protected activity media", async () => {
    db.mediaAsset.findUnique.mockResolvedValue({
      id: "asset-1",
      status: "active",
      createdById: "teacher-2",
      expiresAt: null,
      originalName: "diagram.png",
      blob: { storageKey: "blobs/diagram", mimeType: "image/png" },
      references: [{
        subjectId: null,
        bankActivityId: null,
        activityVersionId: null,
        activity: { id: "activity-1", courseId: "course-1" },
        testRevision: null,
        testRevisionItem: null
      }]
    });
    db.courseGroupActivity.findMany.mockResolvedValue([{ activityId: "activity-1", groupId: "group-1" }]);
    groups.getGroupAssignedActivity.mockResolvedValue({
      assignment: { metadata: { assessmentMode: "summative", requireSafeExamBrowser: true } }
    });
    const hasSafeExamBrowserAccess = vi.fn().mockResolvedValue(false);

    await expect(getMediaAssetForDelivery(
      { id: "student-1", roles: ["student"] } as never,
      "asset-1",
      { hasSafeExamBrowserAccess }
    )).rejects.toMatchObject({ status: 403 });
    expect(hasSafeExamBrowserAccess).toHaveBeenCalledWith({
      courseId: "course-1",
      groupId: "group-1",
      activityId: "activity-1"
    });
  });

  it("delivers protected activity media after Safe Exam Browser access is established", async () => {
    const storageKey = `blobs/sha256/${"a".repeat(2)}/${"b".repeat(2)}/${"c".repeat(64)}`;
    await mkdir(path.dirname(path.join(storageRoot, storageKey)), { recursive: true });
    await writeFile(path.join(storageRoot, storageKey), "test");
    db.mediaAsset.findUnique.mockResolvedValue({
      id: "asset-1",
      status: "active",
      createdById: "teacher-2",
      expiresAt: null,
      originalName: "diagram.png",
      blob: { storageKey, mimeType: "image/png" },
      references: [{
        subjectId: null,
        bankActivityId: null,
        activityVersionId: null,
        activity: { id: "activity-1", courseId: "course-1" },
        testRevision: null,
        testRevisionItem: null
      }]
    });
    db.courseGroupActivity.findMany.mockResolvedValue([{ activityId: "activity-1", groupId: "group-1" }]);
    groups.getGroupAssignedActivity.mockResolvedValue({
      assignment: { metadata: { assessmentMode: "summative", requireSafeExamBrowser: true } }
    });

    await expect(getMediaAssetForDelivery(
      { id: "student-1", roles: ["student"] } as never,
      "asset-1",
      { hasSafeExamBrowserAccess: vi.fn().mockResolvedValue(true) }
    )).resolves.toMatchObject({ byteSize: 4, mimeType: "image/png", originalName: "diagram.png" });
  });

  it("allows only explicitly declared deferred preparation images before SEB", async () => {
    const storageKey = `blobs/sha256/aa/bb/${"c".repeat(64)}`;
    await mkdir(path.dirname(path.join(storageRoot, storageKey)), { recursive: true }); await writeFile(path.join(storageRoot, storageKey), "test");
    db.mediaAsset.findUnique.mockResolvedValue({ id: "asset123", status: "active", createdById: "teacher", expiresAt: null, originalName: "diagram.png",
      blob: { storageKey, mimeType: "image/png" }, references: [{ activity: { id: "activity", courseId: "course" } }] });
    db.courseGroupActivity.findMany.mockResolvedValue([{ activityId: "activity", groupId: "group" }]);
    activityDefinition.mockReturnValue({ assessmentFlow: "deferred", preparationMediaFields: ["assignmentMarkdown"] });
    const assigned = { activityType: { key: "deferred-fixture" }, assignment: { metadata: { assessmentMode: "summative", requireSafeExamBrowser: true } }, config: { assignmentMarkdown: "![Diagram](/api/media-assets/asset123/content)" } };
    groups.getGroupAssignedActivity.mockResolvedValue(assigned);
    const proof = vi.fn().mockResolvedValue(false), user = { id: "student", roles: ["student"] } as never;
    await expect(getMediaAssetForDelivery(user, "asset123", { hasSafeExamBrowserAccess: proof })).resolves.toMatchObject({ byteSize: 4 }); expect(proof).not.toHaveBeenCalled();
    groups.getGroupAssignedActivity.mockResolvedValue({ ...assigned, assignment: { ...assigned.assignment, availableFrom: new Date(Date.now() + 60_000) } });
    await expect(getMediaAssetForDelivery(user, "asset123", { hasSafeExamBrowserAccess: proof })).rejects.toMatchObject({ status: 403 });
    groups.getGroupAssignedActivity.mockResolvedValue({ ...assigned, config: { questionMarkdown: assigned.config.assignmentMarkdown } });
    await expect(getMediaAssetForDelivery(user, "asset123", { hasSafeExamBrowserAccess: proof })).rejects.toMatchObject({ status: 403 });
    groups.getGroupAssignedActivity.mockResolvedValue(assigned); activityDefinition.mockReturnValue({ preparationMediaFields: ["assignmentMarkdown"] });
    await expect(getMediaAssetForDelivery(user, "asset123", { hasSafeExamBrowserAccess: proof })).rejects.toMatchObject({ status: 403 });
  });

  it("restricts the maintenance dashboard to administrators", async () => {
    authorization.isAdmin.mockReturnValue(false);

    await expect(getMediaMaintenanceOverview({ id: "teacher-1" } as never)).rejects.toMatchObject({ status: 403 });
    expect(db.mediaAsset.count).not.toHaveBeenCalled();
  });

  it("reports dated cleanup candidates without deleting them during a dry run", async () => {
    const oldTrash = path.join(storageRoot, "trash", "2000-01-01");
    const oldStaging = path.join(storageRoot, "staging", "2000-01-01");
    await mkdir(oldTrash, { recursive: true });
    await mkdir(oldStaging, { recursive: true });
    await writeFile(path.join(oldTrash, "blob"), "trash");
    await writeFile(path.join(oldStaging, "upload.part"), "staging");

    const result = await collectMediaGarbage();

    expect(result).toMatchObject({ dryRun: true, trashDirectories: 1, staleStagingDirectories: 1 });
    await expect(access(oldTrash)).resolves.toBeUndefined();
    await expect(access(oldStaging)).resolves.toBeUndefined();
  });

  it("purges only expired dated trash and staging directories on a destructive run", async () => {
    const oldTrash = path.join(storageRoot, "trash", "2000-01-01");
    const oldStaging = path.join(storageRoot, "staging", "2000-01-01");
    const futureTrash = path.join(storageRoot, "trash", "2999-01-01");
    await mkdir(oldTrash, { recursive: true });
    await mkdir(oldStaging, { recursive: true });
    await mkdir(futureTrash, { recursive: true });

    const result = await collectMediaGarbage({ dryRun: false });

    expect(result).toMatchObject({ purgedTrashDirectories: 1, purgedStagingDirectories: 1 });
    await expect(access(oldTrash)).rejects.toMatchObject({ code: "ENOENT" });
    await expect(access(oldStaging)).rejects.toMatchObject({ code: "ENOENT" });
    await expect(access(futureTrash)).resolves.toBeUndefined();
  });
});
