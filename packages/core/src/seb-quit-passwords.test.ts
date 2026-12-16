import { createHash } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { decryptSebPassword, encryptSebPassword } from "./credentials";
import { generateSebQuitPassword, sebQuitPasswordHash } from "./seb-quit-passwords";

describe("SEB quit credentials", () => {
  afterEach(() => vi.unstubAllEnvs());
  it("uses the requested length and always includes a symbol when requested", () => {
    for (const length of [6, 12, 32]) {
      const plain = generateSebQuitPassword(length, false);
      expect(plain).toHaveLength(length);
      expect(plain).toMatch(/^[A-Za-z0-9]+$/);
      const symbols = generateSebQuitPassword(length, true);
      expect(symbols).toHaveLength(length);
      expect(symbols).toMatch(/[^A-Za-z0-9]/);
    }
  });
  it("uses a SHA-256 hex digest for SEB and independent encrypted storage per enrollment", () => {
    vi.stubEnv("EMAIL_CREDENTIALS_ENCRYPTION_KEY", "a9".repeat(32));
    const value = "Épreuve!284";
    expect(sebQuitPasswordHash(value)).toBe(createHash("sha256").update(value).digest("hex"));
    const envelope = encryptSebPassword(value, "activity", "student");
    expect(envelope).not.toContain(value);
    expect(decryptSebPassword(envelope, "activity", "student")).toBe(value);
    expect(() => decryptSebPassword(envelope, "activity", "other")).toThrow();
    expect(() => decryptSebPassword(envelope, "other", "student")).toThrow();
  });
});
