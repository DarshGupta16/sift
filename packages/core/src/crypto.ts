import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

const ENCRYPTION_PREFIX = "enc:v1:";
const IV_LENGTH_BYTES = 12;
const AUTH_TAG_LENGTH_BYTES = 16;

/**
 * Normalizes SIFT_ENCRYPTION_KEY into a 32-byte Buffer for AES-256-GCM.
 * Accepts a 64-char hex string, a 32-byte base64 string, or any passphrase
 * (hashed via SHA-256). Throws if empty or missing.
 */
export function parseEncryptionKey(rawKey: string | undefined): Buffer {
  const trimmed = rawKey?.trim() ?? "";
  if (trimmed.length === 0) {
    throw new Error(
      "SIFT_ENCRYPTION_KEY is missing in .env. Set SIFT_ENCRYPTION_KEY before saving or reading encrypted API keys.",
    );
  }
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    return Buffer.from(trimmed, "hex");
  }
  const b64Candidate = Buffer.from(trimmed, "base64");
  if (b64Candidate.length === 32 && b64Candidate.toString("base64") === trimmed) {
    return b64Candidate;
  }
  return createHash("sha256").update(trimmed, "utf8").digest();
}

/**
 * Encrypts a secret string using AES-256-GCM.
 * Returns `enc:v1:<iv_b64>:<tag_b64>:<ct_b64>`.
 */
export function encryptSecret(plaintext: string, rawKey: string | undefined): string {
  if (plaintext.length === 0) {
    return "";
  }
  const key = parseEncryptionKey(rawKey);
  const iv = randomBytes(IV_LENGTH_BYTES);
  const cipher = createCipheriv("aes-256-gcm", key, iv, {
    authTagLength: AUTH_TAG_LENGTH_BYTES,
  });
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${ENCRYPTION_PREFIX}${iv.toString("base64")}:${tag.toString("base64")}:${ciphertext.toString("base64")}`;
}

/**
 * Decrypts a ciphertext formatted as `enc:v1:<iv_b64>:<tag_b64>:<ct_b64>`.
 * Throws on invalid format, wrong key, or tampered payload.
 */
export function decryptSecret(ciphertext: string, rawKey: string | undefined): string {
  if (ciphertext.length === 0) {
    return "";
  }
  if (!ciphertext.startsWith(ENCRYPTION_PREFIX)) {
    throw new Error("Encrypted secret has an unsupported format (expected enc:v1:...).");
  }
  const parts = ciphertext.slice(ENCRYPTION_PREFIX.length).split(":");
  if (parts.length !== 3) {
    throw new Error("Encrypted secret is malformed (expected 3 colon-separated segments).");
  }
  const [ivB64, tagB64, dataB64] = parts;
  const key = parseEncryptionKey(rawKey);
  const iv = Buffer.from(ivB64, "base64");
  const tag = Buffer.from(tagB64, "base64");
  const data = Buffer.from(dataB64, "base64");

  if (iv.length !== IV_LENGTH_BYTES || tag.length !== AUTH_TAG_LENGTH_BYTES) {
    throw new Error("Encrypted secret has invalid IV or auth tag length.");
  }

  const decipher = createDecipheriv("aes-256-gcm", key, iv, {
    authTagLength: AUTH_TAG_LENGTH_BYTES,
  });
  decipher.setAuthTag(tag);
  const plaintext = Buffer.concat([decipher.update(data), decipher.final()]);
  return plaintext.toString("utf8");
}

/**
 * Produces a safe display preview (e.g. `sk-...1234`) without exposing the secret.
 */
export function maskSecret(plaintext: string): string {
  const trimmed = plaintext.trim();
  if (trimmed.length === 0) {
    return "";
  }
  if (trimmed.length <= 6) {
    return "••••••";
  }
  const prefix = trimmed.slice(
    0,
    Math.min(3, trimmed.indexOf("-") > 0 ? trimmed.indexOf("-") + 1 : 3),
  );
  const suffix = trimmed.slice(-4);
  return `${prefix}...${suffix}`;
}
