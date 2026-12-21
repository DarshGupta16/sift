import { encryptSecret, httpUrlSchema, optionalHttpUrlSchema, REASONING_EFFORTS } from "@sift/core";
import { json } from "@sveltejs/kit";
import { z } from "zod";
import { getMaskedCredentials, hasEncryptionKey } from "$lib/server/credentials";
import { getRepo } from "$lib/server/repo";
import type { RequestHandler } from "./$types";

const reasoningEffortSchema = z.union([z.enum(REASONING_EFFORTS), z.literal("")]);

const credentialsSchema = z.object({
  typesafe_api_key: z.string().optional(),
  jev_model: z.string().min(1).optional(),
  llm_base_url: httpUrlSchema.optional(),
  llm_api_key: z.string().optional(),
  llm_strong_model: z.string().min(1).optional(),
  llm_audit_model: z.string().min(1).optional(),
  llm_strong_reasoning_effort: reasoningEffortSchema.optional(),
  llm_audit_reasoning_effort: reasoningEffortSchema.optional(),
  llm_audit_base_url: optionalHttpUrlSchema.optional(),
  llm_audit_api_key: z.string().optional(),
});

/**
 * @arch-archetype controller
 * @arch-summary Validates provider URLs, model IDs, and API keys, encrypting non-empty secrets with AES-256-GCM before persisting to PocketBase settings. Returns masked credential previews on success.
 * @arch-assumes SIFT_ENCRYPTION_KEY exists in environment when saving any new secret.
 */
export const POST: RequestHandler = async ({ request }) => {
  // @arch-flow-step [AWAIT] Validates credentials payload with Zod and verifies SIFT_ENCRYPTION_KEY presence before encrypting secrets.
  const body = await request.json().catch(() => null);
  const parsed = credentialsSchema.safeParse(body);
  if (!parsed.success) {
    return json(
      { error: "Invalid credentials payload", details: parsed.error.flatten() },
      { status: 400 },
    );
  }

  const input = parsed.data;
  const hasNewSecret = Boolean(
    input.typesafe_api_key?.trim() || input.llm_api_key?.trim() || input.llm_audit_api_key?.trim(),
  );

  if (hasNewSecret && !hasEncryptionKey()) {
    return json(
      {
        error:
          "SIFT_ENCRYPTION_KEY is not set in .env. Generate a 32-byte key and restart the web server before saving API keys.",
      },
      { status: 400 },
    );
  }

  const encryptionKey = process.env.SIFT_ENCRYPTION_KEY;
  const patch: Record<string, unknown> = {};

  if (input.jev_model) patch.jev_model = input.jev_model.trim();
  if (input.llm_base_url) patch.llm_base_url = input.llm_base_url.replace(/\/+$/, "");
  if (input.llm_strong_model) patch.llm_strong_model = input.llm_strong_model.trim();
  if (input.llm_audit_model) patch.llm_audit_model = input.llm_audit_model.trim();
  if (input.llm_strong_reasoning_effort !== undefined) {
    patch.llm_strong_reasoning_effort = input.llm_strong_reasoning_effort;
  }
  if (input.llm_audit_reasoning_effort !== undefined) {
    patch.llm_audit_reasoning_effort = input.llm_audit_reasoning_effort;
  }
  if (input.llm_audit_base_url !== undefined) {
    patch.llm_audit_base_url = input.llm_audit_base_url.replace(/\/+$/, "");
  }

  if (input.typesafe_api_key?.trim()) {
    patch.typesafe_api_key_enc = encryptSecret(input.typesafe_api_key.trim(), encryptionKey);
  }
  if (input.llm_api_key?.trim()) {
    patch.llm_api_key_enc = encryptSecret(input.llm_api_key.trim(), encryptionKey);
  }
  if (input.llm_audit_api_key?.trim()) {
    patch.llm_audit_api_key_enc = encryptSecret(input.llm_audit_api_key.trim(), encryptionKey);
  }

  const repo = await getRepo();
  const updated = await repo.updateSettings(patch);
  return json({
    ok: true,
    credentials: getMaskedCredentials(updated),
  });
};
