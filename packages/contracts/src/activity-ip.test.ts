import { expect, it } from "vitest";
import { ActivityIpPolicySchema, normalizeIpAddress, normalizeIpRange } from "./activity-ip";

it("normalizes IPv4, IPv6 and mapped addresses into consistent identities", () => {
  expect(normalizeIpAddress("2001:0DB8:0000:0:0:0:0:1")).toBe("2001:db8::1");
  expect(normalizeIpAddress("::ffff:192.0.2.1")).toBe("192.0.2.1");
  expect(normalizeIpAddress("::ffff:c000:201")).toBe("192.0.2.1");
  for (const value of ["192.000.2.1", "256.0.0.1", "localhost", "192.0.2.1, 192.0.2.2", "::1%lo0", "[::1]:80", ""]) expect(normalizeIpAddress(value)).toBeNull();
});
it("validates CIDR bounds and treats individual addresses as exact ranges", () => {
  expect(normalizeIpRange("192.0.2.1")).toBe("192.0.2.1/32");
  expect(normalizeIpRange("2001:DB8::/32")).toBe("2001:db8::/32");
  expect(normalizeIpRange("::ffff:192.0.2.0/120")).toBe("192.0.2.0/24");
  for (const value of ["192.0.2.0/33", "::/129", "::/", "192.0.2.0/-1", "192.0.2.0/24/2", "::ffff:192.0.2.0/80"]) expect(normalizeIpRange(value)).toBeNull();
  expect(ActivityIpPolicySchema.parse({})).toEqual({ signalChanges: false, restrictAccess: false, allowedRanges: [] });
  expect(ActivityIpPolicySchema.safeParse({ restrictAccess: true, allowedRanges: [] }).success).toBe(false);
  expect(ActivityIpPolicySchema.safeParse({ restrictAccess: true, allowedRanges: ["invalid"] }).success).toBe(false);
  expect(ActivityIpPolicySchema.parse({ restrictAccess: false, allowedRanges: ["invalid"] }).restrictAccess).toBe(false);
});
