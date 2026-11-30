import { afterEach, expect, it, vi } from "vitest";
import { localizedActivityIpError } from "./activity-ip-errors";
afterEach(() => vi.unstubAllGlobals());
it("localizes IP start errors using the current interface language", () => {
  vi.stubGlobal("document", { documentElement: { lang: "fr" } });
  expect(localizedActivityIpError("ACTIVITY_IP_RESTRICTED")).toContain("adresse IP actuelle");
  expect(localizedActivityIpError("ACTIVITY_IP_UNVERIFIED")).toContain("n’a pas pu être vérifiée");
  vi.stubGlobal("document", { documentElement: { lang: "en" } });
  expect(localizedActivityIpError("ACTIVITY_IP_RESTRICTED")).toContain("outside the allowed ranges");
  expect(localizedActivityIpError("FORBIDDEN")).toBeUndefined();
});
