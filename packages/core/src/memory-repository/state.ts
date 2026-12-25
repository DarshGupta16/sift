import { createDefaultSettings } from "../defaults";
export { mergeExistingPostForUpsert } from "../repository/helpers";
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
