export const COLLECTIONS = {
  posts: "posts",
  collections: "collections",
  collectionItems: "collection_items",
  seenItems: "seen_items",
  watchlistRules: "watchlist_rules",
  tasteProfile: "taste_profile",
  briefs: "briefs",
  sessions: "sessions",
  parserMappings: "parser_mappings",
  usageLogs: "usage_logs",
  auditRuns: "audit_runs",
  settings: "settings",
} as const;

export const COLLECTION_COLORS = [
  "slate",
  "blue",
  "emerald",
  "amber",
  "rose",
  "violet",
  "cyan",
  "orange",
] as const;
export type CollectionColor = (typeof COLLECTION_COLORS)[number];

export const COLLECTION_ICONS = [
  "bookmark",
  "folder",
  "star",
  "sparkles",
  "book",
  "code",
  "bulb",
  "flame",
  "heart",
  "tag",
  "archive",
  "compass",
] as const;
export type CollectionIconName = (typeof COLLECTION_ICONS)[number];

export type CollectionName = (typeof COLLECTIONS)[keyof typeof COLLECTIONS];

export const SOURCES = ["x"] as const;
export type PostSource = (typeof SOURCES)[number];

export const ARTICLE_STATUSES = ["none", "pending", "ok", "failed"] as const;
export type ArticleStatus = (typeof ARTICLE_STATUSES)[number];

export const SCORE_STATUSES = ["unscored", "scored", "failed"] as const;
export type ScoreStatus = (typeof SCORE_STATUSES)[number];

export const FEEDBACK_VALUES = ["none", "up", "down"] as const;
export type FeedbackValue = (typeof FEEDBACK_VALUES)[number];

export const COMPILE_MODES = ["bootstrap", "incremental", "full", "manual"] as const;
export type CompileMode = (typeof COMPILE_MODES)[number];

export const SESSION_STATUSES = [
  "running",
  "completed",
  "auth_required",
  "failed",
  "aborted",
] as const;
export type SessionStatus = (typeof SESSION_STATUSES)[number];

export const FEED_MODES = ["for_you", "both"] as const;
export type FeedMode = (typeof FEED_MODES)[number];

export const TARGET_ENDPOINTS = [
  "HomeTimeline",
  "TweetDetail",
  "Likes",
  "Bookmarks",
  "UserTweets",
] as const;
export type TargetEndpoint = (typeof TARGET_ENDPOINTS)[number];

export const REPAIR_SOURCES = ["seed", "llm_auto", "manual"] as const;
export type RepairSource = (typeof REPAIR_SOURCES)[number];

export const USAGE_OPERATIONS = [
  "jev_post_score",
  "jev_thread_rescore",
  "llm_bootstrap_compile",
  "llm_audit_gate",
  "llm_incremental_patch",
  "llm_full_compile",
  "llm_digest_synthesis",
  "llm_drift_repair",
  "llm_watchlist_compile",
] as const;
export type UsageOperation = (typeof USAGE_OPERATIONS)[number];

export const ONBOARDING_STEPS = ["system", "auth", "profile", "watchlist", "schedule"] as const;
export type OnboardingStep = (typeof ONBOARDING_STEPS)[number];

export const X_AUTH_STATUSES = ["unknown", "authenticated", "auth_required"] as const;
export type XAuthStatus = (typeof X_AUTH_STATUSES)[number];

export const AUDIT_RUN_MODES = ["batch", "direct", "manual_recompile"] as const;
export type AuditRunMode = (typeof AUDIT_RUN_MODES)[number];

export const AUDIT_RUN_STATUSES = [
  "validating",
  "in_progress",
  "finalizing",
  "completed",
  "failed",
  "expired",
  "cancelled",
] as const;
export type AuditRunStatus = (typeof AUDIT_RUN_STATUSES)[number];

export const USAGE_TIMEFRAMES = ["daily", "weekly", "monthly"] as const;
export type UsageTimeframe = (typeof USAGE_TIMEFRAMES)[number];

export const REASONING_EFFORTS = [
  "none",
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
] as const;
export type ReasoningEffort = (typeof REASONING_EFFORTS)[number];

export const THREAD_PROB_TRIGGER = 0.7;
export const THREAD_RELEVANCE_FLOOR = 0.6;
export const UPCOMING_THRESHOLD = 0.6;
export const MAX_MAIN_FOCUS = 4;
export const DEFAULT_WATCHLIST_THRESHOLD = 0.7;
export const DEFAULT_RELEVANCE_THRESHOLD = 0.75;
export const DEFAULT_BASE_WPM = 400;
export const DEFAULT_WPM_JITTER = 0.18;
export const DEFAULT_POST_TTL_DAYS = 14;
export const DEFAULT_SEEN_TTL_DAYS = 30;
export const DEFAULT_SESSION_POST_CAP = 80;
export const DEFAULT_SESSION_TIMEOUT_MIN = 25;
export const DEFAULT_CURATED_FEED_LIMIT = 40;
export const MAX_REDACTED_SAMPLE_BYTES = 24 * 1024;
export const MAX_DRIFT_REPAIR_ATTEMPTS = 2;
export const SETTINGS_SINGLETON_KEY = "default";
export const DEFAULT_JEV_MODEL = "jev-latest";
export const DEFAULT_TYPESAFE_BASE_URL = "https://api.typesafe.ai";
export const DEFAULT_LLM_BASE_URL = "https://api.openai.com/v1";
