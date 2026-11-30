import { TestLayoutElementSchema, testLayoutPages, type TestLayoutElement, type TestLayoutContentElement } from "@cognelo/contracts";

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

const pageBreak = (): TestLayoutElement => ({ kind: "pageBreak" });

/** Pre-layout Tests used one page per question. New children follow that convention. */
export function getTestLayout(settings: unknown, questionIds: readonly string[]): TestLayoutElement[] {
  const stored = record(settings).layout;
  const remaining = new Set(questionIds);
  const layout: TestLayoutElement[] = [];
  let droppedQuestion = false;
  if (Array.isArray(stored)) {
    for (const entry of stored) {
      const parsed = TestLayoutElementSchema.safeParse(entry);
      if (!parsed.success) continue;
      const element = parsed.data;
      if (element.kind === "pageBreak") {
        if (!droppedQuestion && layout.length && layout.at(-1)?.kind !== "pageBreak") layout.push(element);
        droppedQuestion = false;
        continue;
      }
      droppedQuestion = element.kind === "question" && !remaining.delete(element.testItemId);
      if (!droppedQuestion) layout.push(element);
    }
  }
  for (const testItemId of remaining) layout.push({ kind: "question", testItemId }, pageBreak());
  return layout;
}

export function testLayoutQuestionIds(layout: TestLayoutElement[]) {
  return layout.flatMap(element => element.kind === "question" ? [element.testItemId] : []);
}

export function withNormalizedTestLayout<T extends { settings: unknown; items: { id: string }[] }>(test: T) {
  return { ...test, settings: { ...record(test.settings), layout: getTestLayout(test.settings, test.items.map(item => item.id)) } };
}

export function remapTestLayoutSettings(settings: unknown, itemIds: Map<string, string>) {
  if (!Array.isArray(record(settings).layout)) return record(settings);
  const layout = getTestLayout(settings, [...itemIds.keys()]).map(element =>
    element.kind === "question" ? { ...element, testItemId: itemIds.get(element.testItemId)! } : element);
  return { ...record(settings), layout };
}

/** The legacy item-position API moves a question together with the break after it. */
export function moveTestLayoutQuestion(settings: unknown, questionIds: string[], itemId: string, position: number) {
  const layout = getTestLayout(settings, questionIds);
  const old = layout.findIndex(element => element.kind === "question" && element.testItemId === itemId);
  if (old < 0) return layout;
  const [question, marker] = layout.splice(old, layout[old+1]?.kind === "pageBreak" ? 2 : 1);
  const nextQuestion = testLayoutQuestionIds(layout)[position];
  const target = nextQuestion ? layout.findIndex(element => element.kind === "question" && element.testItemId === nextQuestion) : layout.length;
  layout.splice(target, 0, question, ...(marker ? [marker] : []));
  return layout;
}

export function shuffledTestLayout(layout: TestLayoutElement[]) {
  const pages = testLayoutPages(layout);
  for (let index = pages.length - 1; index > 0; index--) {
    const swap = Math.floor(Math.random() * (index + 1));
    [pages[index], pages[swap]] = [pages[swap], pages[index]];
  }
  return pages.flatMap(page => [...page, pageBreak()]);
}

function elementKey(element: TestLayoutContentElement) {
  return element.kind === "question" ? "q:" + element.testItemId : "m:" + element.id;
}

/** Attempt logs store order only. Authored material belongs to the frozen Test revision. */
export function layoutOrderKeys(layout: TestLayoutElement[]) {
  return layout.flatMap(element => element.kind === "pageBreak" ? [] : [elementKey(element)]);
}

export function testManifestSettings(settings: unknown) {
  const { layout: _layout, ...options } = record(settings);
  return options;
}

export function testAttemptResumeBlocked(attemptMetadata: unknown, settings: unknown, sessionId?: string | null) {
  const metadata = record(attemptMetadata);
  const manifest = record(metadata.manifest);
  return !metadata.continuation && record(settings ?? manifest.settings).allowResume === false &&
    typeof manifest.sessionId === "string" && Boolean(manifest.sessionId) && manifest.sessionId !== sessionId;
}

/** Preserve the initial page shuffle while adopting live changes within each page. */
export function liveTestLayout(settings: unknown, questionIds: string[], attemptMetadata: unknown): TestLayoutElement[] {
  const layout = getTestLayout(settings, questionIds);
  if (record(settings).randomizeItems !== true || !attemptMetadata) return layout;
  const attempt = record(attemptMetadata);
  const manifest = record(attempt.submissionManifest ?? attempt.manifest);
  const initialIds = (Array.isArray(manifest.items) ? manifest.items : []).flatMap(item =>
    typeof record(item).testItemId === "string" ? [record(item).testItemId as string] : []);
  const order = Array.isArray(manifest.layoutOrder)
    ? manifest.layoutOrder.filter((key): key is string => typeof key === "string")
    : layoutOrderKeys(getTestLayout(manifest.settings, initialIds));
  const ranks = new Map(order.map((key, index) => [key, index]));
  const pages = testLayoutPages(layout).map(page => ({
    page, rank: Math.min(...page.map(element => ranks.get(elementKey(element)) ?? Infinity))
  }));
  return pages.sort((a,b) => a.rank - b.rank).flatMap(({page}) => [...page, pageBreak()]);
}
