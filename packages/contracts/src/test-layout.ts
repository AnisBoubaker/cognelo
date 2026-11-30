import { z } from "zod";

const elementId = z.string().trim().min(1).max(191);
export const TestLayoutElementSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("question"), testItemId: elementId }).strict(),
  z.object({
    kind: z.literal("material"),
    id: elementId,
    contentTypeKey: z.string().trim().min(1).max(80),
    title: z.string().trim().min(1).max(180),
    metadata: z.record(z.string(), z.unknown())
  }).strict(),
  z.object({ kind: z.literal("pageBreak") }).strict()
]);
export const TestLayoutSchema = z.array(TestLayoutElementSchema).max(4000);
export type TestLayoutElement = z.infer<typeof TestLayoutElementSchema>;
export type TestLayoutMaterial = Extract<TestLayoutElement, { kind: "material" }>;
export type TestLayoutContentElement = Exclude<TestLayoutElement, { kind: "pageBreak" }>;

/** A trailing marker is editable, but does not create an empty learner page. */
export function testLayoutPages(layout: TestLayoutElement[]): TestLayoutContentElement[][] {
  const pages: TestLayoutContentElement[][] = [];
  let page: TestLayoutContentElement[] = [];
  for (const element of layout) {
    if (element.kind === "pageBreak") {
      if (page.length) pages.push(page);
      page = [];
    } else {
      page.push(element);
    }
  }
  if (page.length) pages.push(page);
  return pages;
}
