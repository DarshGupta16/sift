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

function tryDecrypt(enc: string, key: string | undefined, label: string): string {
  if (!enc) return "";
  try {
    return decryptSecret(enc, key);
  } catch (err) {
    console.warn(
      `[sift/core] Failed to decrypt stored secret [${label}]:`,
      err instanceof Error ? err.message : String(err),
    );
    return "";
  }
}

function pickSecret(
  encryptedDbValue: string,
  envValue: string | undefined,
  encryptionKey: string | undefined,
  label: string,
): { value: string; source: CredentialSource } {
  if (encryptedDbValue) {
    const decrypted = tryDecrypt(encryptedDbValue, encryptionKey, label);
    if (decrypted) return { value: decrypted, source: "db" };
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

function resolveCredentialInputs(settings: SettingsRecord, env: CredentialEnv) {
  const encryptionKey = env.SIFT_ENCRYPTION_KEY;
  const typesafe = pickSecret(
    settings.typesafe_api_key_enc,
    env.TYPESAFE_API_KEY,
    encryptionKey,
    "TYPESAFE_API_KEY",
  );
  const llm = pickSecret(settings.llm_api_key_enc, env.LLM_API_KEY, encryptionKey, "LLM_API_KEY");
  const auditOverride = pickSecret(
    settings.llm_audit_api_key_enc,
    env.LLM_AUDIT_API_KEY,
    encryptionKey,
    "LLM_AUDIT_API_KEY",
  );
  return {
    typesafe,
    llm,
    auditOverride,
    typesafeBaseUrl: (env.TYPESAFE_BASE_URL || DEFAULT_TYPESAFE_BASE_URL).replace(/\/+$/, ""),
    llmBaseUrl: (settings.llm_base_url || env.LLM_BASE_URL || DEFAULT_LLM_BASE_URL).replace(
      /\/+$/,
      "",
    ),
    explicitAuditBaseUrl: (settings.llm_audit_base_url || env.LLM_AUDIT_BASE_URL || "").replace(
      /\/+$/,
      "",
    ),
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
 * @arch-archetype service
 * @arch-summary Resolves live Jev and dual-slot LLM credentials from encrypted PocketBase settings with .env fallback. Falls back the audit LLM slot to the strong slot when omitted.
 * @arch-assumes SettingsRecord holds AES-256-GCM ciphertexts encrypted with SIFT_ENCRYPTION_KEY.
 */
export function resolveCredentials(
  settings: SettingsRecord,
  env: CredentialEnv = process.env as CredentialEnv,
): ResolvedCredentials {
  const inputs = resolveCredentialInputs(settings, env);
  const hasAuditOverride = inputs.auditOverride.value.length > 0;
  return {
    typesafeApiKey: inputs.typesafe.value,
    typesafeBaseUrl: inputs.typesafeBaseUrl,
    typesafeSource: inputs.typesafe.source,
    llmBaseUrl: inputs.llmBaseUrl,
    llmApiKey: inputs.llm.value,
    llmSource: inputs.llm.source,
    llmAuditBaseUrl: inputs.explicitAuditBaseUrl || inputs.llmBaseUrl,
    llmAuditApiKey: hasAuditOverride ? inputs.auditOverride.value : inputs.llm.value,
    llmAuditSource: hasAuditOverride ? inputs.auditOverride.source : inputs.llm.source,
    jevModel: inputs.jevModel,
    llmAuditModel: inputs.llmAuditModel,
    llmStrongModel: inputs.llmStrongModel,
    llmAuditReasoningEffort: inputs.llmAuditReasoningEffort,
    llmStrongReasoningEffort: inputs.llmStrongReasoningEffort,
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
  const inputs = resolveCredentialInputs(settings, env);

  return {
    typesafe_api_key: toMaskedSecret(inputs.typesafe.value, inputs.typesafe.source),
    llm_api_key: toMaskedSecret(inputs.llm.value, inputs.llm.source),
    llm_audit_api_key: toMaskedSecret(inputs.auditOverride.value, inputs.auditOverride.source),
    typesafe_base_url: inputs.typesafeBaseUrl,
    llm_base_url: inputs.llmBaseUrl,
    llm_audit_base_url: inputs.explicitAuditBaseUrl,
    jev_model: inputs.jevModel,
    llm_audit_model: inputs.llmAuditModel,
    llm_strong_model: inputs.llmStrongModel,
    llm_audit_reasoning_effort: inputs.llmAuditReasoningEffort,
    llm_strong_reasoning_effort: inputs.llmStrongReasoningEffort,
  };
}
