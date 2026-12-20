import {
  DEFAULT_BASE_WPM,
  DEFAULT_CURATED_FEED_LIMIT,
  DEFAULT_JEV_MODEL,
  DEFAULT_LLM_BASE_URL,
  DEFAULT_POST_TTL_DAYS,
  DEFAULT_RELEVANCE_THRESHOLD,
  DEFAULT_SEEN_TTL_DAYS,
  DEFAULT_SESSION_POST_CAP,
  DEFAULT_SESSION_TIMEOUT_MIN,
  DEFAULT_WPM_JITTER,
  SETTINGS_SINGLETON_KEY,
} from "./constants";
import type { KinematicsConfig, ModelPricingMap, ScheduleWindow, SettingsRecord } from "./types";

export const DEFAULT_SCHEDULE_WINDOWS: ScheduleWindow[] = [
  {
    id: "morning",
    label: "Morning",
    start_time: "07:30",
    end_time: "09:00",
    jitter_minutes: 25,
    enabled: true,
  },
  {
    id: "midday",
    label: "Midday",
    start_time: "12:30",
    end_time: "14:00",
    jitter_minutes: 25,
    enabled: true,
  },
  {
    id: "late_night",
    label: "Late Night",
    start_time: "21:30",
    end_time: "23:00",
    jitter_minutes: 30,
    enabled: true,
  },
];

export const DEFAULT_KINEMATICS_CONFIG: KinematicsConfig = {
  base_wpm: DEFAULT_BASE_WPM,
  wpm_jitter_ratio: DEFAULT_WPM_JITTER,
  low_align_dwell_min_ms: 300,
  low_align_dwell_max_ms: 700,
  promoted_watchlist_max_dwell_ms: 7000,
  micro_scroll_step_min_px: 120,
  micro_scroll_step_max_px: 260,
  micro_scroll_pause_min_ms: 400,
  micro_scroll_pause_max_ms: 1100,
};

export const DEFAULT_MODEL_PRICING: ModelPricingMap = {
  "jev-latest": { input_per_1m_usd: 0.042, output_per_1m_usd: 0 },
  "gpt-4o-mini": { input_per_1m_usd: 0.15, output_per_1m_usd: 0.6 },
  "gpt-4o": { input_per_1m_usd: 2.5, output_per_1m_usd: 10.0 },
};

export function createDefaultSettings(timezone = "UTC"): Omit<SettingsRecord, "id"> {
  return {
    singleton_key: SETTINGS_SINGLETON_KEY,
    schedule_windows: structuredClone(DEFAULT_SCHEDULE_WINDOWS),
    window_run_history: {},
    feed_mode: "for_you",
    session_post_cap: DEFAULT_SESSION_POST_CAP,
    session_timeout_min: DEFAULT_SESSION_TIMEOUT_MIN,
    default_relevance_threshold: DEFAULT_RELEVANCE_THRESHOLD,
    curated_feed_limit: DEFAULT_CURATED_FEED_LIMIT,
    post_ttl_days: DEFAULT_POST_TTL_DAYS,
    seen_ttl_days: DEFAULT_SEEN_TTL_DAYS,
    timezone,
    onboarding_completed: false,
    onboarding_step: "system",
    x_auth_status: "unknown",
    last_bootstrap_at: null,
    kinematics_config: structuredClone(DEFAULT_KINEMATICS_CONFIG),
    jev_model: DEFAULT_JEV_MODEL,
    llm_audit_model: "gpt-4o-mini",
    llm_strong_model: "gpt-4o",
    llm_audit_reasoning_effort: "",
    llm_strong_reasoning_effort: "",
    llm_base_url: DEFAULT_LLM_BASE_URL,
    llm_audit_base_url: "",
    typesafe_api_key_enc: "",
    llm_api_key_enc: "",
    llm_audit_api_key_enc: "",
    model_pricing: structuredClone(DEFAULT_MODEL_PRICING),
  };
}
