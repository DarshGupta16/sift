import type {
  ArticleStatus,
  AuditRunMode,
  AuditRunStatus,
  CollectionColor,
  CollectionIconName,
  CompileMode,
  FeedbackValue,
  FeedMode,
  OnboardingStep,
  PostSource,
  RepairSource,
  ScoreStatus,
  SessionStatus,
  TargetEndpoint,
  UsageOperation,
  UsageTimeframe,
  XAuthStatus,
} from "./constants";

export interface WatchlistMatch {
  rule_id: string;
  slug: string;
  prob: number;
}

export interface SubstanceProbs {
  "0": number;
  "1": number;
  "2": number;
}

export interface ScheduleWindow {
  id: string;
  label: string;
  start_time: string;
  end_time: string;
  jitter_minutes: number;
  enabled: boolean;
}

export interface KinematicsConfig {
  base_wpm: number;
  wpm_jitter_ratio: number;
  low_align_dwell_min_ms: number;
  low_align_dwell_max_ms: number;
  promoted_watchlist_max_dwell_ms: number;
  micro_scroll_step_min_px: number;
  micro_scroll_step_max_px: number;
  micro_scroll_pause_min_ms: number;
  micro_scroll_pause_max_ms: number;
}

export interface ModelPrice {
  input_per_1m_usd: number;
  output_per_1m_usd: number;
}

export type ModelPricingMap = Record<string, ModelPrice>;

export interface MainFocusItem {
  post_id: string;
  category: string;
  reason: string;
}

export interface WatchlistHighlight {
  post_id: string;
  title: string;
  deadline: string | null;
  signup_url: string | null;
}

export interface ParserMappingJson {
  entries_path: string;
  tweet_path: string;
  id_path: string;
  text_path: string;
  note_text_path?: string;
  author_handle_path: string;
  author_name_path?: string;
  posted_at_path?: string;
  is_promoted_path?: string;
  quoted_text_path?: string;
  quoted_note_text_path?: string;
  self_thread_path?: string;
  external_urls_path?: string;
  conversation_id_path?: string;
  in_reply_to_status_id_path?: string;
}

export interface BaseRecord {
  id: string;
}

export interface PostRecord extends BaseRecord {
  field_updated_at?: Record<string, string>;
  source: PostSource;
  external_id: string;
  url: string;
  author_handle: string;
  author_name: string;
  posted_at: string;
  harvested_at: string;
  session_id: string | null;
  text: string;
  is_thread: boolean;
  thread_post_count: number;
  is_promoted: boolean;
  quoted_text: string | null;
  external_urls: string[];
  article_text: string | null;
  article_status: ArticleStatus;
  score_status: ScoreStatus;
  jev_model: string;
  relevance: number;
  substance_score: number;
  substance_confidence: number;
  substance_probs: SubstanceProbs | null;
  is_thread_prob: number;
  is_breaking_news: number;
  is_actionable_upcoming: number;
  watchlist_matches: WatchlistMatch[];
  pinned: boolean;
  feedback: FeedbackValue;
  user_note: string | null;
  saved_note?: string | null;
  feedback_audited: boolean;
}

export interface CollectionRecord extends BaseRecord {
  field_updated_at?: Record<string, string>;
  name: string;
  description: string;
  color: CollectionColor;
  icon: CollectionIconName;
  created: string;
  updated: string;
}

export interface CollectionWithCount extends CollectionRecord {
  item_count: number;
}

export interface CollectionItemRecord extends BaseRecord {
  collection_id: string;
  post_id: string;
  added_at: string;
}

export interface SeenItemRecord extends BaseRecord {
  source: PostSource;
  external_id: string;
  seen_at: string;
}

export interface WatchlistRuleRecord extends BaseRecord {
  field_updated_at?: Record<string, string>;
  slug: string;
  user_intent: string;
  jev_instructions: string;
  criteria_true: string;
  criteria_false: string;
  threshold: number;
  require_upcoming: boolean;
  enabled: boolean;
}

export interface TasteProfileRecord extends BaseRecord {
  version: number;
  is_active: boolean;
  human_summary: string;
  telegraphic_instructions: string;
  compile_mode: CompileMode;
  audit_diff_note: string;
  created: string;
}

export interface BriefRecord extends BaseRecord {
  brief_date: string;
  session_id: string | null;
  main_focus: MainFocusItem[];
  daily_summary_md: string;
  watchlist_highlights: WatchlistHighlight[];
  corpus_count: number;
  updated: string;
}

export interface SessionRecord extends BaseRecord {
  window_label: string;
  status: SessionStatus;
  feed_mode: FeedMode;
  post_cap: number;
  started_at: string;
  ended_at: string | null;
  posts_harvested: number;
  posts_scored: number;
  schema_drift_events: number;
  error_message: string;
  drift_alert: boolean;
}

export interface ParserMappingRecord extends BaseRecord {
  version: number;
  is_active: boolean;
  target_endpoint: TargetEndpoint;
  mapping_json: ParserMappingJson;
  repair_source: RepairSource;
  validated_sample_count: number;
  created: string;
}

export interface UsageLogRecord extends BaseRecord {
  created: string;
  session_id: string | null;
  provider: string;
  model: string;
  operation: UsageOperation;
  input_tokens: number;
  output_tokens: number;
  estimated_cost_usd: number;
}

export interface AuditFeedbackSnapshot {
  post_id: string;
  author_handle: string;
  url: string;
  feedback: FeedbackValue;
  user_note: string | null;
  text: string;
  harvested_at: string;
}

export interface AuditRunRecord extends BaseRecord {
  mode: AuditRunMode;
  status: AuditRunStatus;
  batch_id: string;
  input_file_id: string;
  output_file_id: string;
  custom_id: string;
  model: string;
  base_url: string;
  post_ids: string[];
  feedback_snapshot: AuditFeedbackSnapshot[];
  request_payload: Record<string, unknown> | null;
  gate_result: { should_update: boolean; rationale: string } | null;
  should_update: boolean;
  rationale: string;
  resulting_profile_version: number | null;
  submitted_at: string;
  last_polled_at: string | null;
  completed_at: string | null;
  estimated_cost_usd: number;
  error_message: string;
  created: string;
  updated: string;
}

export interface SettingsRecord extends BaseRecord {
  field_updated_at?: Record<string, string>;
  singleton_key: string;
  schedule_windows: ScheduleWindow[];
  window_run_history: Record<string, string>;
  feed_mode: FeedMode;
  session_post_cap: number;
  session_timeout_min: number;
  default_relevance_threshold: number;
  curated_feed_limit: number;
  post_ttl_days: number;
  seen_ttl_days: number;
  timezone: string;
  onboarding_completed: boolean;
  onboarding_step: OnboardingStep;
  x_auth_status: XAuthStatus;
  last_bootstrap_at: string | null;
  kinematics_config: KinematicsConfig;
  jev_model: string;
  llm_audit_model: string;
  llm_strong_model: string;
  llm_audit_reasoning_effort: string;
  llm_strong_reasoning_effort: string;
  llm_base_url: string;
  llm_audit_base_url: string;
  typesafe_api_key_enc: string;
  llm_api_key_enc: string;
  llm_audit_api_key_enc: string;
  model_pricing: ModelPricingMap;
}

export type CredentialSource = "db" | "env" | "none";

export interface MaskedSecret {
  configured: boolean;
  source: CredentialSource;
  preview: string;
}

export interface ResolvedCredentials {
  typesafeApiKey: string;
  typesafeBaseUrl: string;
  typesafeSource: CredentialSource;
  llmBaseUrl: string;
  llmApiKey: string;
  llmSource: CredentialSource;
  llmAuditBaseUrl: string;
  llmAuditApiKey: string;
  llmAuditSource: CredentialSource;
  jevModel: string;
  llmAuditModel: string;
  llmStrongModel: string;
  llmAuditReasoningEffort: string;
  llmStrongReasoningEffort: string;
}

export interface MaskedCredentialsStatus {
  typesafe_api_key: MaskedSecret;
  llm_api_key: MaskedSecret;
  llm_audit_api_key: MaskedSecret;
  typesafe_base_url: string;
  llm_base_url: string;
  llm_audit_base_url: string;
  jev_model: string;
  llm_audit_model: string;
  llm_strong_model: string;
  llm_audit_reasoning_effort: string;
  llm_strong_reasoning_effort: string;
}

export interface ParsedTweet {
  source: PostSource;
  external_id: string;
  url: string;
  author_handle: string;
  author_name: string;
  posted_at: string;
  text: string;
  is_promoted: boolean;
  quoted_text: string | null;
  external_urls: string[];
  has_self_thread_cue: boolean;
  conversation_id: string | null;
  in_reply_to_status_id: string | null;
}

export interface JevScoreResult {
  jev_model: string;
  relevance: number;
  substance_score: number;
  substance_confidence: number;
  substance_probs: SubstanceProbs;
  is_thread_prob: number;
  is_breaking_news: number;
  is_actionable_upcoming: number;
  watchlist_matches: WatchlistMatch[];
  input_tokens: number;
  output_tokens: number;
}

export interface UsageTotals {
  input_tokens: number;
  output_tokens: number;
  total_tokens: number;
  estimated_cost_usd: number;
  calls: number;
}

export interface UsageBucket extends UsageTotals {
  bucket: string;
}

export interface UsageBreakdownItem extends UsageTotals {
  key: string;
}

export interface UsageSummary {
  lifetime: UsageTotals;
  timeframe: UsageTimeframe;
  buckets: UsageBucket[];
  by_operation: UsageBreakdownItem[];
  by_model: UsageBreakdownItem[];
  unpriced_models: string[];
}

export interface PostListFilter {
  min_relevance?: number;
  limit?: number;
  session_id?: string;
  score_status?: ScoreStatus;
  article_status?: ArticleStatus;
  since_iso?: string;
  until_iso?: string;
  pinned?: boolean;
}

export interface PruneResult {
  posts_deleted: number;
  seen_items_deleted: number;
}

export interface SiftRepository {
  // Settings
  getSettings(): Promise<SettingsRecord>;
  updateSettings(
    patch: Partial<Omit<SettingsRecord, "id" | "singleton_key">>,
  ): Promise<SettingsRecord>;

  // Posts
  upsertPost(input: Omit<PostRecord, "id"> & { id?: string }): Promise<PostRecord>;
  getPost(id: string): Promise<PostRecord | null>;
  getPostByExternalId(source: PostSource, externalId: string): Promise<PostRecord | null>;
  updatePost(id: string, patch: Partial<Omit<PostRecord, "id">>): Promise<PostRecord>;
  listPosts(filter?: PostListFilter): Promise<PostRecord[]>;
  searchPosts(query: string): Promise<PostRecord[]>;
  listUnauditedFeedbackPosts(): Promise<PostRecord[]>;
  markPostsFeedbackAudited(ids: string[]): Promise<void>;
  deletePost(id: string): Promise<void>;

  // Seen items
  hasSeen(source: PostSource, externalId: string): Promise<boolean>;
  markSeen(source: PostSource, externalId: string, seenAtIso?: string): Promise<SeenItemRecord>;

  // Watchlist rules
  listWatchlistRules(enabledOnly?: boolean): Promise<WatchlistRuleRecord[]>;
  getWatchlistRule(id: string): Promise<WatchlistRuleRecord | null>;
  createWatchlistRule(input: Omit<WatchlistRuleRecord, "id">): Promise<WatchlistRuleRecord>;
  updateWatchlistRule(
    id: string,
    patch: Partial<Omit<WatchlistRuleRecord, "id">>,
  ): Promise<WatchlistRuleRecord>;
  deleteWatchlistRule(id: string): Promise<void>;

  // Taste profile (append-only versioning)
  getActiveTasteProfile(): Promise<TasteProfileRecord | null>;
  listTasteProfiles(): Promise<TasteProfileRecord[]>;
  createTasteProfileVersion(
    input: Omit<TasteProfileRecord, "id" | "version" | "is_active" | "created">,
  ): Promise<TasteProfileRecord>;

  // Briefs
  getBriefByDate(briefDate: string): Promise<BriefRecord | null>;
  listBriefs(limit?: number): Promise<BriefRecord[]>;
  upsertBrief(input: Omit<BriefRecord, "id" | "updated">): Promise<BriefRecord>;

  // Sessions (single-browser lock)
  getRunningSession(): Promise<SessionRecord | null>;
  getSession(id: string): Promise<SessionRecord | null>;
  listSessions(limit?: number): Promise<SessionRecord[]>;
  createSession(input: Omit<SessionRecord, "id">): Promise<SessionRecord>;
  updateSession(id: string, patch: Partial<Omit<SessionRecord, "id">>): Promise<SessionRecord>;
  reconcileStaleRunningSessions(): Promise<number>;

  // Parser mappings (max 1 active per target_endpoint)
  getActiveParserMapping(endpoint: TargetEndpoint): Promise<ParserMappingRecord | null>;
  listParserMappings(endpoint?: TargetEndpoint): Promise<ParserMappingRecord[]>;
  promoteParserMapping(
    input: Omit<ParserMappingRecord, "id" | "version" | "is_active" | "created">,
  ): Promise<ParserMappingRecord>;

  // Usage logs (append-only, never pruned)
  recordUsage(input: Omit<UsageLogRecord, "id" | "created">): Promise<UsageLogRecord>;
  listUsageLogs(sinceIso?: string): Promise<UsageLogRecord[]>;

  // Audit runs (persistent history & OpenAI Batch API tracking)
  getActiveAuditRun(): Promise<AuditRunRecord | null>;
  listAuditRuns(limit?: number): Promise<AuditRunRecord[]>;
  createAuditRun(
    input: Omit<AuditRunRecord, "id" | "created" | "updated">,
  ): Promise<AuditRunRecord>;
  updateAuditRun(
    id: string,
    patch: Partial<Omit<AuditRunRecord, "id" | "created" | "updated">>,
  ): Promise<AuditRunRecord>;

  // Retention (Invariant #7)
  pruneExpiredData(nowIso: string, postTtlDays: number, seenTtlDays: number): Promise<PruneResult>;

  // Collections (many-to-many saved tweet buckets)
  listCollections(): Promise<CollectionWithCount[]>;
  getCollection(id: string): Promise<CollectionWithCount | null>;
  createCollection(
    input: Pick<CollectionRecord, "name" | "description" | "color" | "icon">,
  ): Promise<CollectionRecord>;
  updateCollection(
    id: string,
    patch: Partial<Pick<CollectionRecord, "name" | "description" | "color" | "icon" | "field_updated_at">>,
  ): Promise<CollectionRecord>;
  deleteCollection(id: string): Promise<void>;
  listCollectionPosts(collectionId: string): Promise<PostRecord[]>;
  getPostCollectionMap(postIds?: string[]): Promise<Record<string, string[]>>;
  addPostToCollection(collectionId: string, postId: string): Promise<CollectionItemRecord>;
  removePostFromCollection(collectionId: string, postId: string): Promise<void>;
}
