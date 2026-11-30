/** Attach the exam session only to this app's authenticated media endpoint. */
export function testMaterialImageUrl(source: string, webOrigin: string, sessionId: string, previous: boolean): string {
  if (!sessionId) return source;
  let url: URL;
  try { url = new URL(source, webOrigin); } catch { return source; }
  if (url.origin !== webOrigin || !["https:", "http:"].includes(url.protocol) || url.username || url.password ||
      !/^\/api\/media-assets\/[A-Za-z0-9_-]+\/content$/.test(url.pathname)) return source;
  url.searchParams.set("testSessionId", sessionId);
  if (previous) url.searchParams.set("testView", "previous");
  else url.searchParams.delete("testView");
  return url.pathname + url.search + url.hash;
}
