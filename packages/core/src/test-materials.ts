import { isDeepStrictEqual } from "node:util";
import { getContentTypePluginForType } from "@cognelo/content-type-sdk";
import { getServerContentTypePlugin, type TestMaterialContext } from "@cognelo/content-type-sdk/server";
import { type CurrentUser, type TestLayoutMaterial, TestLayoutElementSchema } from "@cognelo/contracts";
import { prisma } from "@cognelo/db";
import { assertCanManageCourse } from "./authorization";
import { AppError, notFound } from "./errors";
import { assertContentResourcePluginActive, assertContentTypePluginEnabled } from "./plugins";
import { assertCanManageActivityBank } from "./subjects";

function materialPlugin(contentTypeKey: string) {
  const plugin = getContentTypePluginForType(contentTypeKey);
  return plugin ? getServerContentTypePlugin(plugin.key) : undefined;
}

export async function prepareTestMaterial(_user: CurrentUser, element: TestLayoutMaterial, context: TestMaterialContext, previous?: TestLayoutMaterial): Promise<TestLayoutMaterial> {
  const existing = previous?.contentTypeKey === element.contentTypeKey ? previous : undefined;
  if (existing && isDeepStrictEqual(existing.metadata, element.metadata)) return { ...element, metadata: existing.metadata };
  const plugin = materialPlugin(element.contentTypeKey);
  if (!plugin?.testMaterial) throw new AppError(400, "TEST_MATERIAL_UNAVAILABLE", "This material type is unavailable in Tests.");
  if (existing) await assertContentResourcePluginActive(plugin.key);
  else await assertContentTypePluginEnabled(element.contentTypeKey);
  return { ...element, metadata: await plugin.testMaterial.normalize(element.metadata, context, existing?.metadata) };
}

export function projectTestMaterial(element: TestLayoutMaterial): TestLayoutMaterial {
  return { ...element, metadata: materialPlugin(element.contentTypeKey)?.testMaterial?.studentMetadata(element.metadata) ?? {} };
}

export async function uploadTestMaterialFile(user: CurrentUser, context: TestMaterialContext, contentTypeKey: string, request: Request) {
  if (context.courseId) {
    await assertCanManageCourse(user, context.courseId);
    if (!await prisma.test.findFirst({ where: { courseId: context.courseId, activityId: context.activityId }, select: { id: true } })) throw notFound("Test");
  } else if (context.activityBankId) {
    await assertCanManageActivityBank(user, context.activityBankId);
    if (!await prisma.bankTest.findFirst({ where: { bankActivityId: context.activityId, activity: { bankId: context.activityBankId } }, select: { id: true } })) throw notFound("Bank Test");
  } else throw notFound("Test");
  await assertContentTypePluginEnabled(contentTypeKey);
  const adapter = materialPlugin(contentTypeKey)?.testMaterial;
  if (!adapter?.upload) throw new AppError(400, "TEST_FILE_UNSUPPORTED", "Choose an uploadable material type.");
  return adapter.upload(request, context);
}

/** Only pass settings returned by the authorized student/preview Test runtime. */
export async function downloadTestMaterialFile(settings: unknown, materialId: string) {
  const layout = settings && typeof settings === "object" && "layout" in settings ? settings.layout : undefined;
  const element = Array.isArray(layout) && layout.find(value => value?.kind === "material" && value.id === materialId);
  const parsed = TestLayoutElementSchema.safeParse(element);
  if (!parsed.success || parsed.data.kind !== "material") throw notFound("Test material");
  const plugin = materialPlugin(parsed.data.contentTypeKey);
  if (!plugin?.testMaterial?.download) throw notFound("Test attachment");
  await assertContentResourcePluginActive(plugin.key);
  return plugin.testMaterial.download(parsed.data.metadata);
}
