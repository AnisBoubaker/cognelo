import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { AppError } from "./errors";
function credentialKey() {
  const value = process.env.EMAIL_CREDENTIALS_ENCRYPTION_KEY;
  if (!value || !/^[0-9a-f]{64}$/i.test(value)) throw new AppError(503, "CREDENTIAL_KEY_REQUIRED", "Configure the instance credential encryption key.");
  return Buffer.from(value, "hex");
}
export function encryptCredential(value: string | null) {
  return encryptSecret(value, "ai-v1", "cognelo-ai-key-v1");
}
export function encryptSebPassword(value: string, activityId: string, participantId: string) {
  return encryptSecret(value, "seb-v1", JSON.stringify(["seb-v1", activityId, participantId]))!;
}
function encryptSecret(value: string | null, prefix: string, context: string) {
  if (!value) return null;
  const iv = randomBytes(12), cipher = createCipheriv("aes-256-gcm", credentialKey(), iv);
  cipher.setAAD(Buffer.from(context));
  const ciphertext = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return [prefix, iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), ciphertext.toString("base64url")].join(":");
}
export function decryptCredential(value: string | null) {
  if (!value) return null;
  // Read compatibility only; the credential migration removes legacy plaintext.
  if (!value.startsWith("ai-v1:")) return value;
  return decryptSecret(value, "cognelo-ai-key-v1");
}
export function decryptSebPassword(value: string, activityId: string, participantId: string) {
  if (!value.startsWith("seb-v1:")) throw new AppError(503, "CREDENTIAL_UNAVAILABLE", "Invalid SEB credential.");
  return decryptSecret(value, JSON.stringify(["seb-v1", activityId, participantId]));
}
function decryptSecret(value: string, context: string) {
  try {
    const [, iv, tag, encrypted] = value.split(":");
    const decipher = createDecipheriv("aes-256-gcm", credentialKey(), Buffer.from(iv, "base64url"));
    decipher.setAAD(Buffer.from(context));
    decipher.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([decipher.update(Buffer.from(encrypted, "base64url")), decipher.final()]).toString("utf8");
  } catch { throw new AppError(503, "CREDENTIAL_UNAVAILABLE", "The stored service credential could not be read."); }
}
