import { isDeepStrictEqual } from "node:util";
import { getContentTypePluginForType } from "@cognelo/content-type-sdk";
import { TestSettingsSchema, type CurrentUser, type TestLayoutElement, type TestLayoutMaterial, type TestSettings } from "@cognelo/contracts";
import { prisma } from "@cognelo/db";
import { AppError } from "./errors";
import { prepareTestMaterial, projectTestMaterial } from "./test-materials";
import { getTestLayout, testLayoutQuestionIds } from "./test-layout-order";

export * from "./test-layout-order";

export async function prepareTestLayoutSettings(
  user: CurrentUser, context: {courseId?: string; activityBankId?: string; activityId: string},
  currentSettings: unknown, patch: Partial<TestSettings>, questionIds: string[], expectedLayout?: TestLayoutElement[]
) {
  const settings = TestSettingsSchema.parse({ ...TestSettingsSchema.parse(currentSettings), ...patch });
  if (!patch.layout) return settings;
  const current = getTestLayout(currentSettings, questionIds);
  if (expectedLayout && !isDeepStrictEqual(current, expectedLayout)) {
    throw new AppError(409, "TEST_LAYOUT_CHANGED", "The Test layout changed. Reload it before saving.");
  }
  const ordered = testLayoutQuestionIds(patch.layout);
  const materials = patch.layout.filter((element): element is TestLayoutMaterial => element.kind === "material");
  if (ordered.length !== questionIds.length || new Set([...questionIds, ...ordered]).size !== questionIds.length ||
      new Set(ordered).size !== ordered.length || new Set(materials.map(material => material.id)).size !== materials.length) {
    throw new AppError(409, "TEST_LAYOUT_ITEMS_CHANGED", "The Test layout must include each current question and material identifier exactly once.");
  }
  const previous = new Map(current.flatMap(element => element.kind === "material" ? [[element.id, element] as const] : []));
  const layout: TestLayoutElement[] = [];
  for (const element of patch.layout) {
    if (element.kind === "pageBreak" && (!layout.length || layout.at(-1)?.kind === "pageBreak")) continue;
    layout.push(element.kind === "material" ? await prepareTestMaterial(user, element, context, previous.get(element.id)) : element);
  }
  return { ...settings, layout };
}

export async function studentTestLayout(layout: TestLayoutElement[], canReadMaterials: boolean) {
  if (!canReadMaterials) return layout.filter(element => element.kind !== "material");
  if (!layout.some(element => element.kind === "material")) return layout;
  const keys = new Set(layout.flatMap(element => element.kind === "material" ? [getContentTypePluginForType(element.contentTypeKey)?.key] : []));
  const installations = await prisma.contentTypePluginInstallation.findMany({
    where: { isActivated: true, key: { in: [...keys].filter((key): key is string => Boolean(key)) } }, select: { key: true }
  });
  const active = new Set(installations.map(row => row.key));
  return layout.map(element => {
    if (element.kind !== "material") return element;
    if (active.has(getContentTypePluginForType(element.contentTypeKey)?.key ?? "")) return projectTestMaterial(element);
    return { ...element, contentTypeKey: "unavailable", metadata: {} };
  });
}
