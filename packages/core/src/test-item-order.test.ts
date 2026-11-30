import { describe, expect, it } from "vitest";
import { orderedLiveTestItems } from "./test-item-order";

describe("shared active Test order", () => {
  const items = [{ id: "a" }, { id: "b" }, { id: "new" }];
  const manifest = { items: [{ testItemId: "removed" }, { testItemId: "b" }, { testItemId: "a" }] };
  it("retains teacher order when randomization is off", () => {
    expect(orderedLiveTestItems(items, { manifest }, { randomizeItems: false })).toEqual(items);
  });
  it("keeps shuffled surviving items in order and appends newly added exercises", () => {
    expect(orderedLiveTestItems(items, { manifest }, { randomizeItems: true }).map((item) => item.id)).toEqual(["b", "a", "new"]);
  });
  it("uses the saved submission order for a reopened attempt", () => {
    expect(orderedLiveTestItems(items, { manifest, submissionManifest: { items: [{ testItemId: "a" }, { testItemId: "b" }] } }, { randomizeItems: true })).toEqual(items);
  });
});

import { getTestLayout, liveTestLayout, remapTestLayoutSettings } from "./test-layout-order";
import { testLayoutPages } from "@cognelo/contracts";

describe("Test material and page order", () => {
  const question = (testItemId: string) => ({ kind: "question" as const, testItemId });
  const material = (id: string) => ({ kind: "material" as const, id, contentTypeKey: "text", title: "Instructions", metadata: { body: id } });
  const br = { kind: "pageBreak" as const };
  const first = [material("intro"), question("a"), question("b")];
  const other = [material("note"), question("c")];

  it("keeps a page marker on legacy/new questions and removes the deleted question's own marker", () => {
    expect(getTestLayout({}, ["a", "b"])).toEqual([question("a"), br, question("b"), br]);
    expect(getTestLayout({ layout: [...first, br, ...other, br] }, ["a", "b", "d"])).toEqual([
      ...first, br, material("note"), question("d"), br
    ]);
    expect(testLayoutPages([br, question("a"), br, br])).toEqual([[question("a")]]);
  });

  it("remaps copied children without assigning materials or page breaks grades", () => {
    const settings = remapTestLayoutSettings({ layout: [...first, br] }, new Map([["a","new-a"], ["b","new-b"]]));
    expect(settings.layout).toEqual([material("intro"), question("new-a"), question("new-b"), br]);
  });

  it("retains the randomized page sequence and reading material while adopting later question edits", () => {
    const manifest = { settings: { layout: [...other, br, ...first, br] }, items: ["c", "a", "b"].map(testItemId => ({ testItemId })) };
    const live = { randomizeItems: true, layout: [material("intro"), question("b"), question("a"), br, ...other, br, question("d"), br] };
    expect(testLayoutPages(liveTestLayout(live, ["b", "a", "c", "d"], { manifest }))).toEqual([
      other, [material("intro"), question("b"), question("a")], [question("d")]
    ]);
  });
});
