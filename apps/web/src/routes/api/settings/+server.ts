import {
  FEED_MODES,
  kinematicsConfigSchema,
  modelPricingMapSchema,
  scheduleWindowSchema,
} from "@sift/core";
import { json } from "@sveltejs/kit";
import { z } from "zod";
import { getMaskedCredentials } from "$lib/server/credentials";
import { getRepo } from "$lib/server/repo";
import type { RequestHandler } from "./$types";

const settingsPatchSchema = z.object({
  schedule_windows: z.array(scheduleWindowSchema).optional(),
  feed_mode: z.enum(FEED_MODES).optional(),
  session_post_cap: z.number().int().min(1).max(500).optional(),
  session_timeout_min: z.number().int().min(1).max(180).optional(),
  default_relevance_threshold: z.number().min(0.1).max(0.99).optional(),
  curated_feed_limit: z.number().int().min(5).max(200).optional(),
  post_ttl_days: z.number().int().min(1).max(365).optional(),
  seen_ttl_days: z.number().int().min(1).max(365).optional(),
  timezone: z.string().min(1).optional(),
  kinematics_config: kinematicsConfigSchema.optional(),
  model_pricing: modelPricingMapSchema.optional(),
});

function sanitizeSettingsResponse(
  settings: Awaited<ReturnType<Awaited<ReturnType<typeof getRepo>>["getSettings"]>>,
) {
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

export const GET: RequestHandler = async () => {
  const repo = await getRepo();
  const settings = await repo.getSettings();
  return json(sanitizeSettingsResponse(settings));
};

export const PATCH: RequestHandler = async ({ request }) => {
  const body = await request.json().catch(() => null);
  const parsed = settingsPatchSchema.safeParse(body);
  if (!parsed.success) {
    return json(
      { error: "Invalid settings patch", details: parsed.error.flatten() },
      { status: 400 },
    );
  }
  const repo = await getRepo();
  const updated = await repo.updateSettings(parsed.data);
  return json(sanitizeSettingsResponse(updated));
};
