import { describe, expect, it } from "vitest";
import { testMaterialImageUrl } from "./test-material-image";

describe("images in a Test material", () => {
  const origin = "https://learn.example.org";
  const imageUrl = (source: string) => testMaterialImageUrl(source, origin, "exam-session", false);

  it("adds the session to first-party media images and keeps their sizing", () => {
    const media = "/api/media-assets/img1/content?version=1#cognelo-size=px:320";
    expect(imageUrl(origin + media)).toBe("/api/media-assets/img1/content?version=1&testSessionId=exam-session#cognelo-size=px:320");
    expect(testMaterialImageUrl(media, origin, "exam-session", true)).toContain("testView=previous");
  });

  it("leaves external images and other paths untouched", () => {
    const media = "/api/media-assets/img1/content";
    for (const source of ["/other", "//outside.example.org" + media, "https://learn.example.org.outside.example.org" + media, "data:text/plain,x"]) {
      expect(imageUrl(source)).toBe(source);
    }

  });
});
