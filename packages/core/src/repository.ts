import type PocketBase from "pocketbase";
import { COLLECTIONS, type PostSource, type TargetEndpoint } from "./constants";
import type { AuditRunRecord, BriefRecord, CollectionItemRecord, CollectionRecord, CollectionWithCount, ParserMappingRecord, PostListFilter, PostRecord, PruneResult, SeenItemRecord, SessionRecord, SettingsRecord, SiftRepository, TasteProfileRecord, UsageLogRecord, WatchlistRuleRecord } from "./types";
import { getSettings, updateSettings, upsertPost, getPost, getPostByExternalId, updatePost, listPosts, searchPosts, listUnauditedFeedbackPosts, markPostsFeedbackAudited, deletePost, hasSeen, markSeen } from "./repository/posts";
import { listWatchlistRules, getWatchlistRule, createWatchlistRule, updateWatchlistRule, deleteWatchlistRule, getActiveTasteProfile, listTasteProfiles } from "./repository/watchlist-taste";
import { getBriefByDate, listBriefs, upsertBrief, getRunningSession, getSession, listSessions, createSession, updateSession, reconcileStaleRunningSessions } from "./repository/sessions-briefs";
import { getActiveParserMapping, listParserMappings } from "./repository/mappings";
import { recordUsage, listUsageLogs, getActiveAuditRun, listAuditRuns, createAuditRun, updateAuditRun } from "./repository/usage-audits";
import { pruneExpiredData } from "./repository/retention";
import { listCollections, getCollection, createCollection, updateCollection, deleteCollection, listCollectionPosts, getPostCollectionMap, addPostToCollection, removePostFromCollection } from "./repository/collections";

/**
 * @arch-archetype repository
 * @arch-summary Implements SiftRepository over PocketBase SDK as the sole seam for PocketBase filter strings and collection reads/writes, including corpus-wide post search. Enforces single-writer serialization, composite deduplication, and TTL pruning invariants.
 * @arch-assumes PocketBase client authenticated as _superusers and schema verified via ensurePocketBaseSchema.
 */
export class PocketBaseRepository implements SiftRepository {
 private tasteProfilePromotionLock: Promise<void> = Promise.resolve();
 private readonly parserMappingLocks = new Map<TargetEndpoint, Promise<void>>();
 constructor(private readonly pb: PocketBase) {}

async getSettings(): Promise<SettingsRecord> { return getSettings(this.pb); }

async updateSettings(
    patch: Partial<Omit<SettingsRecord, "id" | "singleton_key">>,
  ): Promise<SettingsRecord> { return updateSettings(this.pb, patch); }

async upsertPost(input: Omit<PostRecord, "id"> & { id?: string }): Promise<PostRecord> { return upsertPost(this.pb, input); }

async getPost(id: string): Promise<PostRecord | null> { return getPost(this.pb, id); }

async getPostByExternalId(source: PostSource, externalId: string): Promise<PostRecord | null> { return getPostByExternalId(this.pb, source, externalId); }

async updatePost(id: string, patch: Partial<Omit<PostRecord, "id">>): Promise<PostRecord> { return updatePost(this.pb, id, patch); }

async listPosts(filter: PostListFilter = {}): Promise<PostRecord[]> { return listPosts(this.pb, filter); }

async searchPosts(query: string): Promise<PostRecord[]> { return searchPosts(this.pb, query); }

async listUnauditedFeedbackPosts(): Promise<PostRecord[]> { return listUnauditedFeedbackPosts(this.pb); }

async markPostsFeedbackAudited(ids: string[]): Promise<void> { return markPostsFeedbackAudited(this.pb, ids); }

async deletePost(id: string): Promise<void> { return deletePost(this.pb, id); }

async hasSeen(source: PostSource, externalId: string): Promise<boolean> { return hasSeen(this.pb, source, externalId); }

async markSeen(
    source: PostSource,
    externalId: string,
    seenAtIso = new Date().toISOString(),
  ): Promise<SeenItemRecord> { return markSeen(this.pb, source, externalId, seenAtIso); }

async listWatchlistRules(enabledOnly = false): Promise<WatchlistRuleRecord[]> { return listWatchlistRules(this.pb, enabledOnly); }

async getWatchlistRule(id: string): Promise<WatchlistRuleRecord | null> { return getWatchlistRule(this.pb, id); }

async createWatchlistRule(input: Omit<WatchlistRuleRecord, "id">): Promise<WatchlistRuleRecord> { return createWatchlistRule(this.pb, input); }

async updateWatchlistRule(
    id: string,
    patch: Partial<Omit<WatchlistRuleRecord, "id">>,
  ): Promise<WatchlistRuleRecord> { return updateWatchlistRule(this.pb, id, patch); }

async deleteWatchlistRule(id: string): Promise<void> { return deleteWatchlistRule(this.pb, id); }

async getActiveTasteProfile(): Promise<TasteProfileRecord | null> { return getActiveTasteProfile(this.pb); }

async listTasteProfiles(): Promise<TasteProfileRecord[]> { return listTasteProfiles(this.pb); }

async createTasteProfileVersion(
    input: Omit<TasteProfileRecord, "id" | "version" | "is_active" | "created">,
  ): Promise<TasteProfileRecord> {
    const operation = this.tasteProfilePromotionLock.then(async () => {
      const existing = await this.listTasteProfiles();
      const nextVersion = (existing[0]?.version ?? 0) + 1;
      const created = await this.pb.collection(COLLECTIONS.tasteProfile).create<TasteProfileRecord>({
        ...input,
        version: nextVersion,
        is_active: false,
      });
      const activated = await this.pb
        .collection(COLLECTIONS.tasteProfile)
        .update<TasteProfileRecord>(created.id, { is_active: true });
      for (const row of existing) {
        if (row.id !== created.id && row.is_active) {
          await this.pb.collection(COLLECTIONS.tasteProfile).update(row.id, { is_active: false });
        }
      }
      return activated;
    });
    this.tasteProfilePromotionLock = operation.then(() => undefined, () => undefined);
    return operation;
  }

async getBriefByDate(briefDate: string): Promise<BriefRecord | null> { return getBriefByDate(this.pb, briefDate); }

async listBriefs(limit = 14): Promise<BriefRecord[]> { return listBriefs(this.pb, limit); }

async upsertBrief(input: Omit<BriefRecord, "id" | "updated">): Promise<BriefRecord> { return upsertBrief(this.pb, input); }

async getRunningSession(): Promise<SessionRecord | null> { return getRunningSession(this.pb); }

async getSession(id: string): Promise<SessionRecord | null> { return getSession(this.pb, id); }

async listSessions(limit = 20): Promise<SessionRecord[]> { return listSessions(this.pb, limit); }

async createSession(input: Omit<SessionRecord, "id">): Promise<SessionRecord> { return createSession(this.pb, input); }

async updateSession(
    id: string,
    patch: Partial<Omit<SessionRecord, "id">>,
  ): Promise<SessionRecord> { return updateSession(this.pb, id, patch); }

async reconcileStaleRunningSessions(): Promise<number> { return reconcileStaleRunningSessions(this.pb); }

async getActiveParserMapping(endpoint: TargetEndpoint): Promise<ParserMappingRecord | null> { return getActiveParserMapping(this.pb, endpoint); }

async listParserMappings(endpoint?: TargetEndpoint): Promise<ParserMappingRecord[]> { return listParserMappings(this.pb, endpoint); }

async promoteParserMapping(
    input: Omit<ParserMappingRecord, "id" | "version" | "is_active" | "created">,
  ): Promise<ParserMappingRecord> {
    const previous = this.parserMappingLocks.get(input.target_endpoint) ?? Promise.resolve();
    const operation = previous.then(async () => {
      const existing = await this.listParserMappings(input.target_endpoint);
      const nextVersion = (existing[0]?.version ?? 0) + 1;
      const created = await this.pb
        .collection(COLLECTIONS.parserMappings)
        .create<ParserMappingRecord>({
          ...input,
          version: nextVersion,
          is_active: false,
        });
      const activated = await this.pb
        .collection(COLLECTIONS.parserMappings)
        .update<ParserMappingRecord>(created.id, { is_active: true });
      for (const row of existing) {
        if (row.id !== created.id && row.is_active) {
          await this.pb.collection(COLLECTIONS.parserMappings).update(row.id, { is_active: false });
        }
      }
      return activated;
    });
    this.parserMappingLocks.set(input.target_endpoint, operation.then(() => undefined, () => undefined));
    return operation;
  }

async recordUsage(input: Omit<UsageLogRecord, "id" | "created">): Promise<UsageLogRecord> { return recordUsage(this.pb, input); }

async listUsageLogs(sinceIso?: string): Promise<UsageLogRecord[]> { return listUsageLogs(this.pb, sinceIso); }

async getActiveAuditRun(): Promise<AuditRunRecord | null> { return getActiveAuditRun(this.pb); }

async listAuditRuns(limit = 30): Promise<AuditRunRecord[]> { return listAuditRuns(this.pb, limit); }

async createAuditRun(
    input: Omit<AuditRunRecord, "id" | "created" | "updated">,
  ): Promise<AuditRunRecord> { return createAuditRun(this.pb, input); }

async updateAuditRun(
    id: string,
    patch: Partial<Omit<AuditRunRecord, "id" | "created" | "updated">>,
  ): Promise<AuditRunRecord> { return updateAuditRun(this.pb, id, patch); }

async pruneExpiredData(
    nowIso: string,
    postTtlDays: number,
    seenTtlDays: number,
  ): Promise<PruneResult> { return pruneExpiredData(this.pb, nowIso, postTtlDays, seenTtlDays); }

async listCollections(): Promise<CollectionWithCount[]> { return listCollections(this.pb); }

async getCollection(id: string): Promise<CollectionWithCount | null> { return getCollection(this.pb, id); }

async createCollection(
    input: Pick<CollectionRecord, "name" | "description" | "color" | "icon">,
  ): Promise<CollectionRecord> { return createCollection(this.pb, input); }

async updateCollection(
    id: string,
    patch: Partial<
      Pick<CollectionRecord, "name" | "description" | "color" | "icon" | "field_updated_at">
    >,
  ): Promise<CollectionRecord> { return updateCollection(this.pb, id, patch); }

async deleteCollection(id: string): Promise<void> { return deleteCollection(this.pb, id); }

async listCollectionPosts(collectionId: string): Promise<PostRecord[]> { return listCollectionPosts(this.pb, collectionId); }

async getPostCollectionMap(postIds?: string[]): Promise<Record<string, string[]>> { return getPostCollectionMap(this.pb, postIds); }

async addPostToCollection(collectionId: string, postId: string): Promise<CollectionItemRecord> { return addPostToCollection(this.pb, collectionId, postId); }

async removePostFromCollection(collectionId: string, postId: string): Promise<void> { return removePostFromCollection(this.pb, collectionId, postId); }
}
