import { LlmClient, type SiftRepository } from "@sift/core";
import { resolveCurrentCredentials } from "./credentials";

/**
 * Builds an LlmClient freshly wired to the current decrypted DB/env credentials
 * and active model pricing table.
 */
export async function createLlmClient(repo: SiftRepository): Promise<LlmClient> {
  const settings = await repo.getSettings();
  const credentials = resolveCurrentCredentials(settings);
  return new LlmClient({
    credentials,
    repo,
    pricing: settings.model_pricing,
  });
}
