import { createDefaultSettings } from "../defaults";
import type {
  AuditRunRecord,
  BriefRecord,
  CollectionItemRecord,
  CollectionRecord,
  ParserMappingRecord,
  PostRecord,
  SeenItemRecord,
  SessionRecord,
  SettingsRecord,
  TasteProfileRecord,
  UsageLogRecord,
  WatchlistRuleRecord,
} from "../types";

export interface MemoryStore {
  idSeq: number;
  settings: SettingsRecord;
  posts: Map<string, PostRecord>;
  collections: Map<string, CollectionRecord>;
  collectionItems: Map<string, CollectionItemRecord>;
  seenItems: Map<string, SeenItemRecord>;
  watchlistRules: Map<string, WatchlistRuleRecord>;
  tasteProfiles: TasteProfileRecord[];
  briefs: Map<string, BriefRecord>;
  sessions: Map<string, SessionRecord>;
  parserMappings: ParserMappingRecord[];
  usageLogs: UsageLogRecord[];
  auditRuns: AuditRunRecord[];
}

export function createMemoryStore(initialTimezone = "UTC"): MemoryStore {
  const store: MemoryStore = {
    idSeq: 1,
    settings: undefined as unknown as SettingsRecord,
    posts: new Map(),
    collections: new Map(),
    collectionItems: new Map(),
    seenItems: new Map(),
    watchlistRules: new Map(),
    tasteProfiles: [],
    briefs: new Map(),
    sessions: new Map(),
    parserMappings: [],
    usageLogs: [],
    auditRuns: [],
  };
  store.settings = { id: nextId(store, "settings"), ...createDefaultSettings(initialTimezone) };
  return store;
}

export function nextId(store: MemoryStore, prefix: string): string {
  const id = `${prefix}_${store.idSeq}`;
  store.idSeq += 1;
  return id;
}

export function mergeExistingPostForUpsert(
  existing: PostRecord,
  incoming: Omit<PostRecord, "id">,
): Omit<PostRecord, "id"> {
  const merged = {
    ...incoming,
    pinned: existing.pinned,
    feedback: existing.feedback,
    user_note: existing.user_note,
    saved_note: existing.saved_note ?? null,
    feedback_audited: existing.feedback_audited,
    harvested_at: existing.harvested_at,
  };
  if (existing.score_status === "scored" && incoming.score_status === "unscored") {
    return {
      ...merged,
      score_status: existing.score_status,
      jev_model: existing.jev_model,
      relevance: existing.relevance,
      substance_score: existing.substance_score,
      substance_confidence: existing.substance_confidence,
      substance_probs: existing.substance_probs,
      is_thread_prob: existing.is_thread_prob,
      is_breaking_news: existing.is_breaking_news,
      is_actionable_upcoming: existing.is_actionable_upcoming,
      watchlist_matches: existing.watchlist_matches,
    };
  }
  return merged;
}
