import {
  FEED_MODES,
  kinematicsConfigSchema,
  modelPricingMapSchema,
  scheduleWindowSchema,
} from "@sift/core";
import { json } from "@sveltejs/kit";
import { z } from "zod";
import { sanitizeSettingsResponse } from "$lib/server/credentials";
import { getRepo } from "$lib/server/repo";
import { resolveLwwPatch } from "$lib/server/lww";
import type { RequestHandler } from "./$types";

const settingsPatchSchema = z.object({
  client_updated_at: z.string().datetime().optional(),
  schedule_windows: z.array(scheduleWindowSchema).optional(),
  feed_mode: z.enum(FEED_MODES).optional(),
  session_post_cap: z.number().int().min(1).max(500).optional(),
  session_timeout_min: z.number().int().min(1).max(180).optional(),
  default_relevance_threshold: z.number().min(0.1).max(0.99).optional(),
  curated_feed_limit: z.number().int().min(5).max(200).optional(),
  post_ttl_days: z.number().int().min(1).max(365).optional(),
  seen_ttl_days: z.number().int().min(1).max(365).optional(),
  timezone: z
    .string()
    .trim()
    .min(1)
    .refine(
      (tz) => {
        try {
          Intl.DateTimeFormat(undefined, { timeZone: tz });
          return true;
        } catch {
          return false;
        }
      },
      { message: "Invalid IANA timezone" },
    )
    .optional(),
  kinematics_config: kinematicsConfigSchema.optional(),
  model_pricing: modelPricingMapSchema.optional(),
});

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
  const { client_updated_at, ...data } = parsed.data;
  const current = await repo.getSettings();
  const resolved = resolveLwwPatch(current.field_updated_at, data, client_updated_at);
  const updated = resolved.changed
    ? await repo.updateSettings({ ...resolved.appliedPatch, field_updated_at: resolved.nextFieldUpdatedAt })
    : current;
  return json(sanitizeSettingsResponse(updated));
};
