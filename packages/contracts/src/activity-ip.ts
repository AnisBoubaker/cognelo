import { z } from "zod";

/** Canonical textual identity, including IPv4-mapped IPv6 addresses. */
export function normalizeIpAddress(value: string): string | null {
  const input = value.trim();
  if (/^(?:\d{1,3}\.){3}\d{1,3}$/.test(input)) {
    const parts = input.split(".");
    return parts.every(part => Number(part) <= 255 && (part === "0" || !part.startsWith("0"))) ? parts.join(".") : null;
  }
  if (!input.includes(":") || !/^[0-9a-f:.]+$/i.test(input)) return null;
  try {
    const address = new URL(`http://[${input}]/`).hostname.slice(1, -1);
    const mapped = /^::ffff:([0-9a-f]+):([0-9a-f]+)$/.exec(address);
    if (!mapped) return address;
    const high = parseInt(mapped[1], 16), low = parseInt(mapped[2], 16);
    return [high >>> 8, high & 255, low >>> 8, low & 255].join(".");
  } catch { return null; }
}

export function normalizeIpRange(value: string): string | null {
  const parts = value.trim().split("/");
  if (parts.length > 2) return null;
  const address = normalizeIpAddress(parts[0]);
  if (!address) return null;
  const originalIpv6 = parts[0].includes(":");
  const maximum = originalIpv6 ? 128 : 32;
  if (parts[1] !== undefined && !/^\d{1,3}$/.test(parts[1])) return null;
  let prefix = parts[1] === undefined ? maximum : Number(parts[1]);
  if (prefix > maximum) return null;
  if (originalIpv6 && !address.includes(":")) {
    if (prefix < 96) return null;
    prefix -= 96;
  }
  return `${address}/${prefix}`;
}

export const ActivityIpPolicySchema = z.object({
  signalChanges: z.boolean().optional().default(false),
  restrictAccess: z.boolean().optional().default(false),
  allowedRanges: z.array(z.string().trim().min(1).max(100)).max(256).optional().default([])
}).strict().superRefine((policy, context) => {
  if (!policy.restrictAccess) return;
  if (!policy.allowedRanges.length || policy.allowedRanges.some(range => !normalizeIpRange(range))) {
    context.addIssue({ code: "custom", path: ["allowedRanges"], message: "Enter at least one valid IPv4 or IPv6 address or CIDR range." });
  }
}).transform(policy => ({ ...policy, allowedRanges: [...new Set(policy.allowedRanges.map(range => normalizeIpRange(range) ?? range))] }));
export type ActivityIpPolicy = z.infer<typeof ActivityIpPolicySchema>;
