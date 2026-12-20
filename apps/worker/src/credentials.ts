import {
  JevScorer,
  LlmClient,
  type ResolvedCredentials,
  resolveCredentials,
  type SettingsRecord,
  type SiftRepository,
} from "@sift/core";

export interface RuntimeClients {
  settings: SettingsRecord;
  credentials: ResolvedCredentials;
  jev: JevScorer | null;
  llm: LlmClient | null;
}

/**
 * Dynamically resolves encrypted credentials and builds fresh Jev/LLM clients
 * from PocketBase settings so key rotation in the UI takes effect immediately.
 */
export async function resolveRuntimeClients(repo: SiftRepository): Promise<RuntimeClients> {
  const settings = await repo.getSettings();
  const credentials = resolveCredentials(settings);

  const jev = credentials.typesafeApiKey
    ? new JevScorer({
        apiKey: credentials.typesafeApiKey,
        baseUrl: credentials.typesafeBaseUrl,
        model: credentials.jevModel,
        repo,
        pricing: settings.model_pricing,
      })
    : null;

  const llm =
    credentials.llmApiKey || credentials.llmAuditApiKey
      ? new LlmClient({
          credentials,
          repo,
          pricing: settings.model_pricing,
        })
      : null;

  return { settings, credentials, jev, llm };
}
