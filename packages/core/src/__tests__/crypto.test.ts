import { describe, expect, test } from "bun:test";
import { getMaskedCredentialsStatus, resolveCredentials } from "../credentials";
import { decryptSecret, encryptSecret, maskSecret, parseEncryptionKey } from "../crypto";
import { createDefaultSettings } from "../defaults";

const HEX_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

describe("crypto & credentials", () => {
  test("encryptSecret and decryptSecret roundtrip with enc:v1 prefix", () => {
    const encrypted = encryptSecret("sk-test-secret-9876", HEX_KEY);
    expect(encrypted.startsWith("enc:v1:")).toBe(true);
    expect(encrypted).not.toContain("sk-test-secret-9876");
    expect(decryptSecret(encrypted, HEX_KEY)).toBe("sk-test-secret-9876");
  });

  test("decryptSecret rejects tampered ciphertext", () => {
    const encrypted = encryptSecret("sk-original-1234", HEX_KEY);
    const tampered = `${encrypted.slice(0, -2)}AA`;
    expect(() => decryptSecret(tampered, HEX_KEY)).toThrow();
  });

  test("parseEncryptionKey throws when SIFT_ENCRYPTION_KEY is missing", () => {
    expect(() => parseEncryptionKey("")).toThrow(/SIFT_ENCRYPTION_KEY/);
    expect(() => encryptSecret("sk-test", undefined)).toThrow(/SIFT_ENCRYPTION_KEY/);
  });

  test("maskSecret hides middle of secret", () => {
    expect(maskSecret("sk-abcdef1234")).toBe("sk-...1234");
    expect(maskSecret("")).toBe("");
  });

  test("resolveCredentials prefers DB encrypted value and falls back to env", () => {
    const settings = {
      id: "s1",
      ...createDefaultSettings("UTC"),
      typesafe_api_key_enc: encryptSecret("ts-db-key-1111", HEX_KEY),
    };
    const resolved = resolveCredentials(settings, {
      SIFT_ENCRYPTION_KEY: HEX_KEY,
      TYPESAFE_API_KEY: "ts-env-key-2222",
      LLM_API_KEY: "sk-env-llm-9999",
    });

    expect(resolved.typesafeApiKey).toBe("ts-db-key-1111");
    expect(resolved.typesafeSource).toBe("db");
    expect(resolved.llmApiKey).toBe("sk-env-llm-9999");
    expect(resolved.llmSource).toBe("env");
    // Audit slot falls back to strong slot when omitted
    expect(resolved.llmAuditApiKey).toBe("sk-env-llm-9999");

    const masked = getMaskedCredentialsStatus(settings, {
      SIFT_ENCRYPTION_KEY: HEX_KEY,
      LLM_API_KEY: "sk-env-llm-9999",
    });
    expect(masked.typesafe_api_key.configured).toBe(true);
    expect(masked.typesafe_api_key.source).toBe("db");
    expect(masked.typesafe_api_key.preview).toBe("ts-...1111");
    expect(JSON.stringify(masked)).not.toContain("ts-db-key-1111");
    expect(JSON.stringify(masked)).not.toContain("enc:v1:");
  });

  test("resolveCredentials falls back to env when stored ciphertext cannot be decrypted", () => {
    const settings = {
      id: "s1",
      ...createDefaultSettings("UTC"),
      typesafe_api_key_enc: "not-valid-ciphertext",
    };
    const resolved = resolveCredentials(settings, {
      SIFT_ENCRYPTION_KEY: HEX_KEY,
      TYPESAFE_API_KEY: "  ts-env-fallback  ",
    });
    expect(resolved.typesafeApiKey).toBe("ts-env-fallback");
    expect(resolved.typesafeSource).toBe("env");
  });
});
