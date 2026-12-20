import { JevScorer, type SiftRepository } from "@sift/core";
import { resolveCurrentCredentials } from "./credentials";

/**
 * Builds a JevScorer freshly wired to the current decrypted DB/env credentials
 * and active model pricing table.
 */
export async function createJevScorer(repo: SiftRepository): Promise<JevScorer> {
  const settings = await repo.getSettings();
  const credentials = resolveCurrentCredentials(settings);
  if (!credentials.typesafeApiKey) {
    throw new Error("TypeSafe Jev API key is not configured.");
  }
  return new JevScorer({
    apiKey: credentials.typesafeApiKey,
    baseUrl: credentials.typesafeBaseUrl,
    model: credentials.jevModel,
    repo,
    pricing: settings.model_pricing,
  });
}
