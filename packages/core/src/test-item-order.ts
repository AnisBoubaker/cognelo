import { liveTestLayout, testLayoutQuestionIds } from "./test-layout-order";

/** Keep exercise numbering in messages and grading aligned with learner page order. */
export function orderedLiveTestItems<T extends { id: string }>(items: T[], metadata: unknown, settings: unknown) {
  const indexed = new Map(items.map(item => [item.id, item]));
  const layout = liveTestLayout(settings, items.map(item => item.id), metadata);
  return testLayoutQuestionIds(layout).map(id => indexed.get(id)!);
}
