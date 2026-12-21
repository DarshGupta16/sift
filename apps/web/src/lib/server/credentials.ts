import {
  type CredentialEnv,
  getMaskedCredentialsStatus,
  type MaskedCredentialsStatus,
  type ResolvedCredentials,
  resolveCredentials,
  type SettingsRecord,
} from "@sift/core";

export function resolveCurrentCredentials(settings: SettingsRecord): ResolvedCredentials {
  return resolveCredentials(settings, process.env as CredentialEnv);
}

export function getMaskedCredentials(settings: SettingsRecord): MaskedCredentialsStatus {
  return getMaskedCredentialsStatus(settings, process.env as CredentialEnv);
}

export function hasEncryptionKey(): boolean {
  return Boolean(process.env.SIFT_ENCRYPTION_KEY?.trim());
}

export function sanitizeSettingsResponse(settings: SettingsRecord) {
  const {
    typesafe_api_key_enc: _t,
    llm_api_key_enc: _l,
    llm_audit_api_key_enc: _a,
    ...safe
  } = settings;
  return {
    ...safe,
    credentials: getMaskedCredentials(settings),
  };
}
