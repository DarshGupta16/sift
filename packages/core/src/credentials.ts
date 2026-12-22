import { DEFAULT_JEV_MODEL, DEFAULT_LLM_BASE_URL, DEFAULT_TYPESAFE_BASE_URL } from "./constants";
import { decryptSecret, maskSecret } from "./crypto";
import type {
  CredentialSource,
  MaskedCredentialsStatus,
  MaskedSecret,
  ResolvedCredentials,
  SettingsRecord,
} from "./types";

export interface CredentialEnv {
  SIFT_ENCRYPTION_KEY?: string;
  TYPESAFE_API_KEY?: string;
  TYPESAFE_BASE_URL?: string;
  LLM_BASE_URL?: string;
  LLM_API_KEY?: string;
  LLM_AUDIT_BASE_URL?: string;
  LLM_AUDIT_API_KEY?: string;
  DEFAULT_JEV_MODEL?: string;
  DEFAULT_LLM_AUDIT_MODEL?: string;
  DEFAULT_LLM_STRONG_MODEL?: string;
  DEFAULT_LLM_AUDIT_REASONING_EFFORT?: string;
  DEFAULT_LLM_STRONG_REASONING_EFFORT?: string;
}

function tryDecrypt(enc: string, key: string | undefined): string {
  if (!enc) return "";
  try {
    return decryptSecret(enc, key);
  } catch (err) {
    console.warn(
      "[sift/core] Failed to decrypt stored secret:",
      err instanceof Error ? err.message : String(err),
    );
    return "";
  }
}

function pickSecret(
  encryptedDbValue: string,
  envValue: string | undefined,
  encryptionKey: string | undefined,
): { value: string; source: CredentialSource } {
  if (encryptedDbValue) {
    return {
      value: tryDecrypt(encryptedDbValue, encryptionKey),
      source: "db",
    };
  }
  const trimmedEnv = envValue?.trim() ?? "";
  if (trimmedEnv) {
    return { value: trimmedEnv, source: "env" };
  }
  return { value: "", source: "none" };
}

function toMaskedSecret(value: string, source: CredentialSource): MaskedSecret {
  return {
    configured: value.length > 0,
    source,
    preview: value.length > 0 ? maskSecret(value) : "",
  };
}

/**
 * @arch-archetype service
 * @arch-summary Resolves live Jev and dual-slot LLM credentials from encrypted PocketBase settings with .env fallback. Falls back the audit LLM slot to the strong slot when omitted.
 * @arch-assumes SettingsRecord holds AES-256-GCM ciphertexts encrypted with SIFT_ENCRYPTION_KEY.
 */
export function resolveCredentials(
  settings: SettingsRecord,
  env: CredentialEnv = process.env as CredentialEnv,
): ResolvedCredentials {
  const encryptionKey = env.SIFT_ENCRYPTION_KEY;
  const typesafe = pickSecret(settings.typesafe_api_key_enc, env.TYPESAFE_API_KEY, encryptionKey);
  const llm = pickSecret(settings.llm_api_key_enc, env.LLM_API_KEY, encryptionKey);
  const auditOverride = pickSecret(
    settings.llm_audit_api_key_enc,
    env.LLM_AUDIT_API_KEY,
    encryptionKey,
  );

  const llmBaseUrl = (settings.llm_base_url || env.LLM_BASE_URL || DEFAULT_LLM_BASE_URL).replace(
    /\/+$/,
    "",
  );

  const llmAuditBaseUrl = (
    settings.llm_audit_base_url ||
    env.LLM_AUDIT_BASE_URL ||
    llmBaseUrl
  ).replace(/\/+$/, "");

  const hasAuditOverride = auditOverride.value.length > 0;
  return {
    typesafeApiKey: typesafe.value,
    typesafeBaseUrl: (env.TYPESAFE_BASE_URL || DEFAULT_TYPESAFE_BASE_URL).replace(/\/+$/, ""),
    typesafeSource: typesafe.source,
    llmBaseUrl,
    llmApiKey: llm.value,
    llmSource: llm.source,
    llmAuditBaseUrl,
    llmAuditApiKey: hasAuditOverride ? auditOverride.value : llm.value,
    llmAuditSource: hasAuditOverride ? auditOverride.source : llm.source,
    jevModel: settings.jev_model || env.DEFAULT_JEV_MODEL || DEFAULT_JEV_MODEL,
    llmAuditModel: settings.llm_audit_model || env.DEFAULT_LLM_AUDIT_MODEL || "gpt-4o-mini",
    llmStrongModel: settings.llm_strong_model || env.DEFAULT_LLM_STRONG_MODEL || "gpt-4o",
    llmAuditReasoningEffort:
      settings.llm_audit_reasoning_effort || env.DEFAULT_LLM_AUDIT_REASONING_EFFORT || "",
    llmStrongReasoningEffort:
      settings.llm_strong_reasoning_effort || env.DEFAULT_LLM_STRONG_REASONING_EFFORT || "",
  };
}

/**
 * Returns masked credential status safe for API GET responses.
 * Never exposes raw API keys or ciphertext.
 */
export function getMaskedCredentialsStatus(
  settings: SettingsRecord,
  env: CredentialEnv = process.env as CredentialEnv,
): MaskedCredentialsStatus {
  const encryptionKey = env.SIFT_ENCRYPTION_KEY;
  const typesafe = pickSecret(settings.typesafe_api_key_enc, env.TYPESAFE_API_KEY, encryptionKey);
  const llm = pickSecret(settings.llm_api_key_enc, env.LLM_API_KEY, encryptionKey);
  const auditOverride = pickSecret(
    settings.llm_audit_api_key_enc,
    env.LLM_AUDIT_API_KEY,
    encryptionKey,
  );

  return {
    typesafe_api_key: toMaskedSecret(typesafe.value, typesafe.source),
    llm_api_key: toMaskedSecret(llm.value, llm.source),
    llm_audit_api_key: toMaskedSecret(auditOverride.value, auditOverride.source),
    typesafe_base_url: (env.TYPESAFE_BASE_URL || DEFAULT_TYPESAFE_BASE_URL).replace(/\/+$/, ""),
    llm_base_url: (settings.llm_base_url || env.LLM_BASE_URL || DEFAULT_LLM_BASE_URL).replace(
      /\/+$/,
      "",
    ),
    llm_audit_base_url: (settings.llm_audit_base_url || env.LLM_AUDIT_BASE_URL || "").replace(
      /\/+$/,
      "",
    ),
    jev_model: settings.jev_model || env.DEFAULT_JEV_MODEL || DEFAULT_JEV_MODEL,
    llm_audit_model: settings.llm_audit_model || env.DEFAULT_LLM_AUDIT_MODEL || "gpt-4o-mini",
    llm_strong_model: settings.llm_strong_model || env.DEFAULT_LLM_STRONG_MODEL || "gpt-4o",
    llm_audit_reasoning_effort:
      settings.llm_audit_reasoning_effort || env.DEFAULT_LLM_AUDIT_REASONING_EFFORT || "",
    llm_strong_reasoning_effort:
      settings.llm_strong_reasoning_effort || env.DEFAULT_LLM_STRONG_REASONING_EFFORT || "",
  };
}
