import { z } from "zod";
import {
  COMPILE_MODES,
  FEED_MODES,
  FEEDBACK_VALUES,
  ONBOARDING_STEPS,
  REASONING_EFFORTS,
  SOURCES,
  TARGET_ENDPOINTS,
  USAGE_TIMEFRAMES,
  X_AUTH_STATUSES,
} from "./constants";

export const httpUrlSchema = z
  .string()
  .url()
  .refine(
    (value) => {
      try {
        const protocol = new URL(value).protocol;
        return protocol === "http:" || protocol === "https:";
      } catch {
        return false;
      }
    },
    { message: "URL must use http:// or https://" },
  );

export const optionalHttpUrlSchema = z.union([httpUrlSchema, z.literal("")]);

export const scheduleWindowSchema = z.object({
  id: z.string().min(1).max(64),
  label: z.string().min(1).max(64),
  start_time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Expected HH:MM format"),
  end_time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Expected HH:MM format"),
  jitter_minutes: z.number().int().min(0).max(180),
  enabled: z.boolean(),
});

export const kinematicsConfigSchema = z
  .object({
    base_wpm: z.number().min(80).max(600),
    wpm_jitter_ratio: z.number().min(0).max(0.6),
    low_align_dwell_min_ms: z.number().int().min(100).max(5000),
    low_align_dwell_max_ms: z.number().int().min(100).max(10000),
    promoted_watchlist_max_dwell_ms: z.number().int().min(500).max(15000),
    micro_scroll_step_min_px: z.number().int().min(20).max(600),
    micro_scroll_step_max_px: z.number().int().min(20).max(1000),
    micro_scroll_pause_min_ms: z.number().int().min(100).max(5000),
    micro_scroll_pause_max_ms: z.number().int().min(100).max(10000),
  })
  .refine((c) => c.low_align_dwell_min_ms <= c.low_align_dwell_max_ms, {
    message: "low_align_dwell_min_ms must be <= low_align_dwell_max_ms",
  })
  .refine((c) => c.micro_scroll_step_min_px <= c.micro_scroll_step_max_px, {
    message: "micro_scroll_step_min_px must be <= micro_scroll_step_max_px",
  })
  .refine((c) => c.micro_scroll_pause_min_ms <= c.micro_scroll_pause_max_ms, {
    message: "micro_scroll_pause_min_ms must be <= micro_scroll_pause_max_ms",
  });

export const modelPriceSchema = z.object({
  input_per_1m_usd: z.number().finite().min(0),
  output_per_1m_usd: z.number().finite().min(0),
});

export const modelPricingMapSchema = z.record(z.string().min(1), modelPriceSchema);

const mappingPathSchema = z
  .string()
  .min(1)
  .max(256)
  .refine((p) => p.split(".").length <= 16, "Mapping path exceeds max 16 segments");

export const parserMappingJsonSchema = z.object({
  entries_path: mappingPathSchema,
  tweet_path: mappingPathSchema,
  id_path: mappingPathSchema,
  text_path: mappingPathSchema,
  note_text_path: mappingPathSchema.optional(),
  author_handle_path: mappingPathSchema,
  author_name_path: mappingPathSchema.optional(),
  posted_at_path: mappingPathSchema.optional(),
  is_promoted_path: mappingPathSchema.optional(),
  quoted_text_path: mappingPathSchema.optional(),
  quoted_note_text_path: mappingPathSchema.optional(),
  self_thread_path: mappingPathSchema.optional(),
  external_urls_path: mappingPathSchema.optional(),
  conversation_id_path: mappingPathSchema.optional(),
  in_reply_to_status_id_path: mappingPathSchema.optional(),
});

export const watchlistMatchSchema = z.object({
  rule_id: z.string().min(1),
  slug: z.string().min(1),
  prob: z.number().min(0).max(1),
});

export const mainFocusItemSchema = z.object({
  post_id: z.string().min(1),
  category: z.string().min(1).max(60),
  reason: z.string().min(1).max(240),
});

export const watchlistHighlightSchema = z.object({
  post_id: z.string().min(1),
  title: z.string().min(1).max(160),
  deadline: z.string().nullable(),
  signup_url: httpUrlSchema.nullable(),
});

export const ingestPayloadSchema = z.object({
  source: z.enum(SOURCES).default("x"),
  external_id: z.string().min(1),
  url: httpUrlSchema,
  author_handle: z.string().min(1),
  author_name: z.string().default(""),
  posted_at: z.string().optional(),
  text: z.string().min(1),
  is_thread: z.boolean().default(false),
  thread_post_count: z.number().int().min(1).default(1),
  is_promoted: z.boolean().default(false),
  quoted_text: z.string().nullable().default(null),
  external_urls: z.array(httpUrlSchema).default([]),
  feedback: z.enum(FEEDBACK_VALUES).optional(),
  user_note: z.string().nullable().optional(),
  pinned: z.boolean().optional(),
});

export const reasoningEffortSchema = z.union([z.enum(REASONING_EFFORTS), z.literal("")]);

export const onboardingCredentialsSchema = z.object({
  timezone: z.string().min(1).optional(),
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

export const watchlistCreateSchema = z.object({
  user_intent: z.string().min(3).max(500),
  threshold: z.number().min(0.1).max(0.99).default(0.7),
  require_upcoming: z.boolean().default(false),
  enabled: z.boolean().default(true),
});

export const watchlistPatchSchema = z.object({
  user_intent: z.string().min(3).max(500).optional(),
  jev_instructions: z.string().min(3).max(1000).optional(),
  criteria_true: z.string().min(1).max(500).optional(),
  criteria_false: z.string().min(1).max(500).optional(),
  threshold: z.number().min(0.1).max(0.99).optional(),
  require_upcoming: z.boolean().optional(),
  enabled: z.boolean().optional(),
});

export const postPatchSchema = z.object({
  pinned: z.boolean().optional(),
  feedback: z.enum(FEEDBACK_VALUES).optional(),
  user_note: z.string().max(2000).nullable().optional(),
});

export const settingsPatchSchema = z.object({
  schedule_windows: z.array(scheduleWindowSchema).optional(),
  feed_mode: z.enum(FEED_MODES).optional(),
  session_post_cap: z.number().int().min(5).max(500).optional(),
  session_timeout_min: z.number().int().min(5).max(120).optional(),
  default_relevance_threshold: z.number().min(0).max(1).optional(),
  curated_feed_limit: z.number().int().min(5).max(200).optional(),
  post_ttl_days: z.number().int().min(1).max(365).optional(),
  seen_ttl_days: z.number().int().min(1).max(365).optional(),
  timezone: z.string().min(1).optional(),
  onboarding_completed: z.boolean().optional(),
  onboarding_step: z.enum(ONBOARDING_STEPS).optional(),
  x_auth_status: z.enum(X_AUTH_STATUSES).optional(),
  kinematics_config: kinematicsConfigSchema.optional(),
  jev_model: z.string().min(1).optional(),
  llm_audit_model: z.string().min(1).optional(),
  llm_strong_model: z.string().min(1).optional(),
  llm_audit_reasoning_effort: reasoningEffortSchema.optional(),
  llm_strong_reasoning_effort: reasoningEffortSchema.optional(),
  llm_base_url: httpUrlSchema.optional(),
  llm_audit_base_url: optionalHttpUrlSchema.optional(),
  model_pricing: modelPricingMapSchema.optional(),
});

export const usageTimeframeSchema = z.enum(USAGE_TIMEFRAMES);
export const targetEndpointSchema = z.enum(TARGET_ENDPOINTS);
export const compileModeSchema = z.enum(COMPILE_MODES);

// LLM structured output schemas
export const llmProfileOutputSchema = z.object({
  human_summary: z.string().min(10),
  telegraphic_instructions: z.string().min(10),
  audit_diff_note: z.string().default(""),
});

export const llmAuditGateOutputSchema = z.object({
  should_update: z.boolean(),
  rationale: z.string().min(1),
});

export const llmWatchlistCompileOutputSchema = z.object({
  jev_instructions: z.string().min(5),
  criteria_true: z.string().min(3),
  criteria_false: z.string().min(3),
});

export const llmBriefOutputSchema = z.object({
  main_focus: z.array(mainFocusItemSchema).max(10),
  daily_summary_md: z.string().min(1),
  watchlist_highlights: z.array(watchlistHighlightSchema).default([]),
});

export const llmDriftRepairOutputSchema = z.object({
  mapping_json: parserMappingJsonSchema,
  notes: z.string().default(""),
});
