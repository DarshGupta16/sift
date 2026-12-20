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
