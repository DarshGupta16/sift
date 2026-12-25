import type { PostSource, TargetEndpoint } from "./constants";
import * as content from "./memory-repository/content";
import * as ops from "./memory-repository/ops";
import { createMemoryStore, type MemoryStore } from "./memory-repository/state";
import type {
  AuditRunRecord, BriefRecord, CollectionItemRecord, CollectionRecord, CollectionWithCount,
  ParserMappingRecord, PostListFilter, PostRecord, PruneResult, SeenItemRecord,
  SessionRecord, SettingsRecord, SiftRepository, TasteProfileRecord, UsageLogRecord,
  WatchlistRuleRecord,
} from "./types";

/**
 * Offline in-memory `SiftRepository` implementing identical lock, versioning,
 * uniqueness, watchlist, usage, and Retention Invariant #7 semantics.
 */
export class MemoryRepository implements SiftRepository {
  private readonly store: MemoryStore;

  constructor(initialTimezone = "UTC") {
    this.store = createMemoryStore(initialTimezone);
  }

  async getSettings(): Promise<SettingsRecord> { return content.getSettings(this.store); }
  async updateSettings(patch: Partial<Omit<SettingsRecord, "id" | "singleton_key">>): Promise<SettingsRecord> { return content.updateSettings(this.store, patch); }
  async upsertPost(input: Omit<PostRecord, "id"> & { id?: string }): Promise<PostRecord> { return content.upsertPost(this.store, input); }
  async getPost(id: string): Promise<PostRecord | null> { return content.getPost(this.store, id); }
  async getPostByExternalId(source: PostSource, externalId: string): Promise<PostRecord | null> { return content.getPostByExternalId(this.store, source, externalId); }
  async updatePost(id: string, patch: Partial<Omit<PostRecord, "id">>): Promise<PostRecord> { return content.updatePost(this.store, id, patch); }
  async listPosts(filter: PostListFilter = {}): Promise<PostRecord[]> { return content.listPosts(this.store, filter); }
  async searchPosts(query: string): Promise<PostRecord[]> { return content.searchPosts(this.store, query); }
  async listUnauditedFeedbackPosts(): Promise<PostRecord[]> { return content.listUnauditedFeedbackPosts(this.store); }
  async markPostsFeedbackAudited(ids: string[]): Promise<void> { return content.markPostsFeedbackAudited(this.store, ids); }
  async deletePost(id: string): Promise<void> { return content.deletePost(this.store, id); }
  async hasSeen(source: PostSource, externalId: string): Promise<boolean> { return content.hasSeen(this.store, source, externalId); }
  async markSeen(source: PostSource, externalId: string, seenAtIso = new Date().toISOString()): Promise<SeenItemRecord> { return content.markSeen(this.store, source, externalId, seenAtIso); }
  async listWatchlistRules(enabledOnly = false): Promise<WatchlistRuleRecord[]> { return ops.listWatchlistRules(this.store, enabledOnly); }
  async getWatchlistRule(id: string): Promise<WatchlistRuleRecord | null> { return ops.getWatchlistRule(this.store, id); }
  async createWatchlistRule(input: Omit<WatchlistRuleRecord, "id">): Promise<WatchlistRuleRecord> { return ops.createWatchlistRule(this.store, input); }
  async updateWatchlistRule(id: string, patch: Partial<Omit<WatchlistRuleRecord, "id">>): Promise<WatchlistRuleRecord> { return ops.updateWatchlistRule(this.store, id, patch); }
  async deleteWatchlistRule(id: string): Promise<void> { return ops.deleteWatchlistRule(this.store, id); }
  async getActiveTasteProfile(): Promise<TasteProfileRecord | null> { return ops.getActiveTasteProfile(this.store); }
  async listTasteProfiles(): Promise<TasteProfileRecord[]> { return ops.listTasteProfiles(this.store); }
  async createTasteProfileVersion(input: Omit<TasteProfileRecord, "id" | "version" | "is_active" | "created">): Promise<TasteProfileRecord> { return ops.createTasteProfileVersion(this.store, input); }
  async getBriefByDate(briefDate: string): Promise<BriefRecord | null> { return ops.getBriefByDate(this.store, briefDate); }
  async listBriefs(limit = 14): Promise<BriefRecord[]> { return ops.listBriefs(this.store, limit); }
  async upsertBrief(input: Omit<BriefRecord, "id" | "updated">): Promise<BriefRecord> { return ops.upsertBrief(this.store, input); }
  async getRunningSession(): Promise<SessionRecord | null> { return ops.getRunningSession(this.store); }
  async getSession(id: string): Promise<SessionRecord | null> { return ops.getSession(this.store, id); }
  async listSessions(limit = 20): Promise<SessionRecord[]> { return ops.listSessions(this.store, limit); }
  async createSession(input: Omit<SessionRecord, "id">): Promise<SessionRecord> { return ops.createSession(this.store, input); }
  async updateSession(id: string, patch: Partial<Omit<SessionRecord, "id">>): Promise<SessionRecord> { return ops.updateSession(this.store, id, patch); }
  async reconcileStaleRunningSessions(): Promise<number> { return ops.reconcileStaleRunningSessions(this.store); }
  async getActiveParserMapping(endpoint: TargetEndpoint): Promise<ParserMappingRecord | null> { return ops.getActiveParserMapping(this.store, endpoint); }
  async listParserMappings(endpoint?: TargetEndpoint): Promise<ParserMappingRecord[]> { return ops.listParserMappings(this.store, endpoint); }
  async promoteParserMapping(input: Omit<ParserMappingRecord, "id" | "version" | "is_active" | "created">): Promise<ParserMappingRecord> { return ops.promoteParserMapping(this.store, input); }
  async recordUsage(input: Omit<UsageLogRecord, "id" | "created">): Promise<UsageLogRecord> { return ops.recordUsage(this.store, input); }
  async listUsageLogs(sinceIso?: string): Promise<UsageLogRecord[]> { return ops.listUsageLogs(this.store, sinceIso); }
  async getActiveAuditRun(): Promise<AuditRunRecord | null> { return ops.getActiveAuditRun(this.store); }
  async listAuditRuns(limit = 30): Promise<AuditRunRecord[]> { return ops.listAuditRuns(this.store, limit); }
  async createAuditRun(input: Omit<AuditRunRecord, "id" | "created" | "updated">): Promise<AuditRunRecord> { return ops.createAuditRun(this.store, input); }
  async updateAuditRun(id: string, patch: Partial<Omit<AuditRunRecord, "id" | "created" | "updated">>): Promise<AuditRunRecord> { return ops.updateAuditRun(this.store, id, patch); }
  async pruneExpiredData(nowIso: string, postTtlDays: number, seenTtlDays: number): Promise<PruneResult> { return content.pruneExpiredData(this.store, nowIso, postTtlDays, seenTtlDays); }
  async listCollections(): Promise<CollectionWithCount[]> { return content.listCollections(this.store); }
  async getCollection(id: string): Promise<CollectionWithCount | null> { return content.getCollection(this.store, id); }
  async createCollection(input: Pick<CollectionRecord, "name" | "description" | "color" | "icon">): Promise<CollectionRecord> { return content.createCollection(this.store, input); }
  async updateCollection(id: string, patch: Partial<Pick<CollectionRecord, "name" | "description" | "color" | "icon" | "field_updated_at">>): Promise<CollectionRecord> { return content.updateCollection(this.store, id, patch); }
  async deleteCollection(id: string): Promise<void> { return content.deleteCollection(this.store, id); }
  async listCollectionPosts(collectionId: string): Promise<PostRecord[]> { return content.listCollectionPosts(this.store, collectionId); }
  async getPostCollectionMap(postIds?: string[]): Promise<Record<string, string[]>> { return content.getPostCollectionMap(this.store, postIds); }
  async addPostToCollection(collectionId: string, postId: string): Promise<CollectionItemRecord> { return content.addPostToCollection(this.store, collectionId, postId); }
  async removePostFromCollection(collectionId: string, postId: string): Promise<void> { return content.removePostFromCollection(this.store, collectionId, postId); }
}
