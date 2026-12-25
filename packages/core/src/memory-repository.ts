import type { PostSource, TargetEndpoint } from "./constants";
import { createDefaultSettings } from "./defaults";
import type {
  AuditRunRecord,
  BriefRecord,
  CollectionItemRecord,
  CollectionRecord,
  CollectionWithCount,
  ParserMappingRecord,
  PostListFilter,
  PostRecord,
  PruneResult,
  SeenItemRecord,
  SessionRecord,
  SettingsRecord,
  SiftRepository,
  TasteProfileRecord,
  UsageLogRecord,
  WatchlistRuleRecord,
} from "./types";

function mergeExistingPostForUpsert(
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

/**
 * Offline in-memory `SiftRepository` implementing identical lock, versioning,
 * uniqueness, watchlist, usage, and Retention Invariant #7 semantics.
 */
export class MemoryRepository implements SiftRepository {
  private idSeq = 1;
  private settings: SettingsRecord;
  private posts = new Map<string, PostRecord>();
  private collections = new Map<string, CollectionRecord>();
  private collectionItems = new Map<string, CollectionItemRecord>();
  private seenItems = new Map<string, SeenItemRecord>();
  private watchlistRules = new Map<string, WatchlistRuleRecord>();
  private tasteProfiles: TasteProfileRecord[] = [];
  private briefs = new Map<string, BriefRecord>();
  private sessions = new Map<string, SessionRecord>();
  private parserMappings: ParserMappingRecord[] = [];
  private usageLogs: UsageLogRecord[] = [];
  private auditRuns: AuditRunRecord[] = [];

  constructor(initialTimezone = "UTC") {
    this.settings = { id: this.nextId("settings"), ...createDefaultSettings(initialTimezone) };
  }

  private nextId(prefix: string): string {
    const id = `${prefix}_${this.idSeq}`;
    this.idSeq += 1;
    return id;
  }

  async getSettings(): Promise<SettingsRecord> {
    return structuredClone(this.settings);
  }

  async updateSettings(
    patch: Partial<Omit<SettingsRecord, "id" | "singleton_key">>,
  ): Promise<SettingsRecord> {
    this.settings = { ...this.settings, ...structuredClone(patch) };
    return structuredClone(this.settings);
  }

  async upsertPost(input: Omit<PostRecord, "id"> & { id?: string }): Promise<PostRecord> {
    const existing = await this.getPostByExternalId(input.source, input.external_id);
    const { id: _ignored, ...rest } = input;
    if (existing) {
      const updated: PostRecord = {
        ...structuredClone(mergeExistingPostForUpsert(existing, rest)),
        id: existing.id,
      };
      this.posts.set(existing.id, updated);
      return structuredClone(updated);
    }
    const id = this.nextId("post");
    const created: PostRecord = { ...structuredClone(rest), id };
    this.posts.set(id, created);
    return structuredClone(created);
  }

  async getPost(id: string): Promise<PostRecord | null> {
    const row = this.posts.get(id);
    return row ? structuredClone(row) : null;
  }

  async getPostByExternalId(source: PostSource, externalId: string): Promise<PostRecord | null> {
    for (const row of this.posts.values()) {
      if (row.source === source && row.external_id === externalId) {
        return structuredClone(row);
      }
    }
    return null;
  }

  async updatePost(id: string, patch: Partial<Omit<PostRecord, "id">>): Promise<PostRecord> {
    const existing = this.posts.get(id);
    if (!existing) throw new Error(`Post not found: ${id}`);
    const updated: PostRecord = { ...existing, ...structuredClone(patch), id };
    this.posts.set(id, updated);
    return structuredClone(updated);
  }

  async listPosts(filter: PostListFilter = {}): Promise<PostRecord[]> {
    let rows = [...this.posts.values()];
    const minRelevance = filter.min_relevance;
    if (minRelevance !== undefined) {
      rows = rows.filter((p) => p.relevance >= minRelevance);
    }
    if (filter.session_id) {
      rows = rows.filter((p) => p.session_id === filter.session_id);
    }
    if (filter.score_status) {
      rows = rows.filter((p) => p.score_status === filter.score_status);
    }
    if (filter.article_status) {
      rows = rows.filter((p) => p.article_status === filter.article_status);
    }
    const sinceIso = filter.since_iso;
    if (sinceIso) {
      rows = rows.filter((p) => p.harvested_at >= sinceIso);
    }
    const untilIso = filter.until_iso;
    if (untilIso) {
       rows = rows.filter((p) => p.harvested_at < untilIso);
    }
    if (filter.pinned !== undefined) {
      rows = rows.filter((p) => p.pinned === filter.pinned);
    }
    rows.sort((a, b) => b.harvested_at.localeCompare(a.harvested_at));
    return rows.slice(0, filter.limit ?? 200).map((r) => structuredClone(r));
  }

  /**
   * @arch-archetype repository
   * @arch-rule Match query text case-insensitively against the same human-readable post fields as PocketBaseRepository.
   * @arch-summary Returns all matching in-memory posts, newest harvested first.
   * @arch-assumes The memory repository mirrors the production search contract for offline tests.
   */
  async searchPosts(query: string): Promise<PostRecord[]> {
    // @arch-flow-step Normalizes the query and short-circuits empty searches.
    const normalizedQuery = query.trim().toLocaleLowerCase();
    if (!normalizedQuery) return [];

    // @arch-flow-step Matches across post content, quoted/article text, author identity, notes, and source URLs.
    return [...this.posts.values()]
      .filter((post) =>
        [
          post.text,
          post.quoted_text,
          post.article_text,
          post.author_name,
          post.author_handle,
          post.user_note,
          post.url,
        ].some((value) => value?.toLocaleLowerCase().includes(normalizedQuery)),
      )
      .sort((a, b) => b.harvested_at.localeCompare(a.harvested_at))
      .map((post) => structuredClone(post));
  }

  async listUnauditedFeedbackPosts(): Promise<PostRecord[]> {
    return [...this.posts.values()]
      .filter((p) => !p.feedback_audited && (p.feedback === "down" || Boolean(p.user_note?.trim())))
      .sort((a, b) => a.harvested_at.localeCompare(b.harvested_at))
      .map((r) => structuredClone(r));
  }

  async markPostsFeedbackAudited(ids: string[]): Promise<void> {
    for (const id of ids) {
      const row = this.posts.get(id);
      if (row) row.feedback_audited = true;
    }
  }

  async deletePost(id: string): Promise<void> {
    this.posts.delete(id);
  }

  async hasSeen(source: PostSource, externalId: string): Promise<boolean> {
    return this.seenItems.has(`${source}:${externalId}`);
  }

  async markSeen(
    source: PostSource,
    externalId: string,
    seenAtIso = new Date().toISOString(),
  ): Promise<SeenItemRecord> {
    const key = `${source}:${externalId}`;
    const existing = this.seenItems.get(key);
    if (existing) {
      existing.seen_at = seenAtIso;
      return structuredClone(existing);
    }
    const created: SeenItemRecord = {
      id: this.nextId("seen"),
      source,
      external_id: externalId,
      seen_at: seenAtIso,
    };
    this.seenItems.set(key, created);
    return structuredClone(created);
  }

  async listWatchlistRules(enabledOnly = false): Promise<WatchlistRuleRecord[]> {
    return [...this.watchlistRules.values()]
      .filter((r) => (enabledOnly ? r.enabled : true))
      .sort((a, b) => a.slug.localeCompare(b.slug))
      .map((r) => structuredClone(r));
  }

  async getWatchlistRule(id: string): Promise<WatchlistRuleRecord | null> {
    const row = this.watchlistRules.get(id);
    return row ? structuredClone(row) : null;
  }

  async createWatchlistRule(input: Omit<WatchlistRuleRecord, "id">): Promise<WatchlistRuleRecord> {
    for (const existing of this.watchlistRules.values()) {
      if (existing.slug === input.slug) {
        throw new Error(`Duplicate watchlist rule slug: ${input.slug}`);
      }
    }
    const created: WatchlistRuleRecord = { ...structuredClone(input), id: this.nextId("watch") };
    this.watchlistRules.set(created.id, created);
    return structuredClone(created);
  }

  async updateWatchlistRule(
    id: string,
    patch: Partial<Omit<WatchlistRuleRecord, "id">>,
  ): Promise<WatchlistRuleRecord> {
    const existing = this.watchlistRules.get(id);
    if (!existing) throw new Error(`Watchlist rule not found: ${id}`);
    if (patch.slug && patch.slug !== existing.slug) {
      for (const row of this.watchlistRules.values()) {
        if (row.id !== id && row.slug === patch.slug) {
          throw new Error(`Duplicate watchlist rule slug: ${patch.slug}`);
        }
      }
    }
    const updated: WatchlistRuleRecord = { ...existing, ...structuredClone(patch), id };
    this.watchlistRules.set(id, updated);
    return structuredClone(updated);
  }

  async deleteWatchlistRule(id: string): Promise<void> {
    this.watchlistRules.delete(id);
  }

  async getActiveTasteProfile(): Promise<TasteProfileRecord | null> {
    const active = this.tasteProfiles
      .filter((p) => p.is_active)
      .sort((a, b) => b.version - a.version)[0];
    return active ? structuredClone(active) : null;
  }

  async listTasteProfiles(): Promise<TasteProfileRecord[]> {
    return [...this.tasteProfiles]
      .sort((a, b) => b.version - a.version)
      .map((p) => structuredClone(p));
  }

  async createTasteProfileVersion(
    input: Omit<TasteProfileRecord, "id" | "version" | "is_active" | "created">,
  ): Promise<TasteProfileRecord> {
    const maxVersion = this.tasteProfiles.reduce((max, p) => Math.max(max, p.version), 0);
    for (const row of this.tasteProfiles) {
      row.is_active = false;
    }
    const created: TasteProfileRecord = {
      ...structuredClone(input),
      id: this.nextId("profile"),
      version: maxVersion + 1,
      is_active: true,
      created: new Date().toISOString(),
    };
    this.tasteProfiles.push(created);
    return structuredClone(created);
  }

  async getBriefByDate(briefDate: string): Promise<BriefRecord | null> {
    const row = this.briefs.get(briefDate);
    return row ? structuredClone(row) : null;
  }

  async listBriefs(limit = 14): Promise<BriefRecord[]> {
    return [...this.briefs.values()]
      .sort((a, b) => b.brief_date.localeCompare(a.brief_date))
      .slice(0, limit)
      .map((b) => structuredClone(b));
  }

  async upsertBrief(input: Omit<BriefRecord, "id" | "updated">): Promise<BriefRecord> {
    const existing = this.briefs.get(input.brief_date);
    const updated: BriefRecord = {
      ...structuredClone(input),
      id: existing?.id ?? this.nextId("brief"),
      updated: new Date().toISOString(),
    };
    this.briefs.set(input.brief_date, updated);
    return structuredClone(updated);
  }

  private findRunningSessionSync(): SessionRecord | undefined {
    return [...this.sessions.values()]
      .filter((s) => s.status === "running")
      .sort((a, b) => b.started_at.localeCompare(a.started_at))[0];
  }

  async getRunningSession(): Promise<SessionRecord | null> {
    const running = this.findRunningSessionSync();
    return running ? structuredClone(running) : null;
  }

  async getSession(id: string): Promise<SessionRecord | null> {
    const row = this.sessions.get(id);
    return row ? structuredClone(row) : null;
  }

  async listSessions(limit = 20): Promise<SessionRecord[]> {
    return [...this.sessions.values()]
      .sort((a, b) => b.started_at.localeCompare(a.started_at))
      .slice(0, limit)
      .map((s) => structuredClone(s));
  }

  async createSession(input: Omit<SessionRecord, "id">): Promise<SessionRecord> {
    if (input.status === "running") {
      const running = this.findRunningSessionSync();
      if (running) {
        throw new Error(`Single-browser lock active: session ${running.id} is already running.`);
      }
    }
    const created: SessionRecord = { ...structuredClone(input), id: this.nextId("session") };
    this.sessions.set(created.id, created);
    return structuredClone(created);
  }

  async updateSession(
    id: string,
    patch: Partial<Omit<SessionRecord, "id">>,
  ): Promise<SessionRecord> {
    const existing = this.sessions.get(id);
    if (!existing) throw new Error(`Session not found: ${id}`);
    if (patch.status === "running") {
      const running = this.findRunningSessionSync();
      if (running && running.id !== id) {
        throw new Error(`Single-browser lock active: session ${running.id} is already running.`);
      }
    }
    const updated: SessionRecord = { ...existing, ...structuredClone(patch), id };
    this.sessions.set(id, updated);
    return structuredClone(updated);
  }

  async reconcileStaleRunningSessions(): Promise<number> {
    let count = 0;
    const endedAt = new Date().toISOString();
    for (const session of this.sessions.values()) {
      if (session.status === "running") {
        session.status = "failed";
        session.ended_at = endedAt;
        session.error_message =
          session.error_message || "Reconciled stale running session after restart.";
        count += 1;
      }
    }
    return count;
  }

  async getActiveParserMapping(endpoint: TargetEndpoint): Promise<ParserMappingRecord | null> {
    const active = this.parserMappings
      .filter((m) => m.target_endpoint === endpoint && m.is_active)
      .sort((a, b) => b.version - a.version)[0];
    return active ? structuredClone(active) : null;
  }

  async listParserMappings(endpoint?: TargetEndpoint): Promise<ParserMappingRecord[]> {
    return this.parserMappings
      .filter((m) => (endpoint ? m.target_endpoint === endpoint : true))
      .sort((a, b) => b.version - a.version)
      .map((m) => structuredClone(m));
  }

  async promoteParserMapping(
    input: Omit<ParserMappingRecord, "id" | "version" | "is_active" | "created">,
  ): Promise<ParserMappingRecord> {
    const sameEndpoint = this.parserMappings.filter(
      (m) => m.target_endpoint === input.target_endpoint,
    );
    const maxVersion = sameEndpoint.reduce((max, m) => Math.max(max, m.version), 0);
    for (const row of sameEndpoint) {
      row.is_active = false;
    }
    const created: ParserMappingRecord = {
      ...structuredClone(input),
      id: this.nextId("mapping"),
      version: maxVersion + 1,
      is_active: true,
      created: new Date().toISOString(),
    };
    this.parserMappings.push(created);
    return structuredClone(created);
  }

  async recordUsage(input: Omit<UsageLogRecord, "id" | "created">): Promise<UsageLogRecord> {
    const created: UsageLogRecord = {
      ...structuredClone(input),
      id: this.nextId("usage"),
      created: new Date().toISOString(),
    };
    this.usageLogs.push(created);
    return structuredClone(created);
  }

  async listUsageLogs(sinceIso?: string): Promise<UsageLogRecord[]> {
    return this.usageLogs
      .filter((l) => (sinceIso ? l.created >= sinceIso : true))
      .sort((a, b) => a.created.localeCompare(b.created))
      .map((l) => structuredClone(l));
  }

  async getActiveAuditRun(): Promise<AuditRunRecord | null> {
    const active = this.auditRuns
      .filter(
        (r) =>
          r.mode === "batch" &&
          (r.status === "validating" || r.status === "in_progress" || r.status === "finalizing"),
      )
      .sort((a, b) => b.submitted_at.localeCompare(a.submitted_at))[0];
    return active ? structuredClone(active) : null;
  }

  async listAuditRuns(limit = 30): Promise<AuditRunRecord[]> {
    return [...this.auditRuns]
      .sort((a, b) => (b.submitted_at || b.created).localeCompare(a.submitted_at || a.created))
      .slice(0, limit)
      .map((r) => structuredClone(r));
  }

  async createAuditRun(
    input: Omit<AuditRunRecord, "id" | "created" | "updated">,
  ): Promise<AuditRunRecord> {
    const now = new Date().toISOString();
    const created: AuditRunRecord = {
      ...structuredClone(input),
      id: this.nextId("audit"),
      created: now,
      updated: now,
    };
    this.auditRuns.push(created);
    return structuredClone(created);
  }

  async updateAuditRun(
    id: string,
    patch: Partial<Omit<AuditRunRecord, "id" | "created" | "updated">>,
  ): Promise<AuditRunRecord> {
    const index = this.auditRuns.findIndex((r) => r.id === id);
    if (index < 0) throw new Error(`Audit run not found: ${id}`);
    const updated: AuditRunRecord = {
      ...this.auditRuns[index],
      ...structuredClone(patch),
      id,
      updated: new Date().toISOString(),
    };
    this.auditRuns[index] = updated;
    return structuredClone(updated);
  }

  async pruneExpiredData(
    nowIso: string,
    postTtlDays: number,
    seenTtlDays: number,
  ): Promise<PruneResult> {
    const nowMs = Date.parse(nowIso);
    if (Number.isNaN(nowMs)) {
      throw new Error(`Invalid nowIso timestamp: ${nowIso}`);
    }
    const safePostTtlDays = Math.max(0, postTtlDays);
    const safeSeenTtlDays = Math.max(0, seenTtlDays);
    const postCutoffIso = new Date(nowMs - safePostTtlDays * 86_400_000).toISOString();
    const seenCutoffIso = new Date(nowMs - safeSeenTtlDays * 86_400_000).toISOString();

    const savedPostIds = new Set(
      [...this.collectionItems.values()].map((item) => item.post_id),
    );
    let postsDeleted = 0;
    for (const [id, post] of [...this.posts.entries()]) {
      if (post.pinned) continue;
      if (savedPostIds.has(id)) continue;
      if (post.harvested_at >= postCutoffIso) continue;
      const hasActionableFeedback = post.feedback === "down" || Boolean(post.user_note?.trim());
      if (hasActionableFeedback && !post.feedback_audited) {
        continue;
      }
      this.posts.delete(id);
      postsDeleted += 1;
    }

    let seenItemsDeleted = 0;
    for (const [key, item] of [...this.seenItems.entries()]) {
      if (item.seen_at < seenCutoffIso) {
        this.seenItems.delete(key);
        seenItemsDeleted += 1;
      }
    }

    return {
      posts_deleted: postsDeleted,
      seen_items_deleted: seenItemsDeleted,
    };
  }

  async listCollections(): Promise<CollectionWithCount[]> {
    const counts = new Map<string, number>();
    for (const item of this.collectionItems.values()) {
      counts.set(item.collection_id, (counts.get(item.collection_id) ?? 0) + 1);
    }
    return [...this.collections.values()]
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((col) => ({ ...structuredClone(col), item_count: counts.get(col.id) ?? 0 }));
  }

  async getCollection(id: string): Promise<CollectionWithCount | null> {
    const col = this.collections.get(id);
    if (!col) return null;
    let itemCount = 0;
    for (const item of this.collectionItems.values()) {
      if (item.collection_id === id) itemCount += 1;
    }
    return { ...structuredClone(col), item_count: itemCount };
  }

  async createCollection(
    input: Pick<CollectionRecord, "name" | "description" | "color" | "icon">,
  ): Promise<CollectionRecord> {
    const now = new Date().toISOString();
    const id = this.nextId("col");
    const created: CollectionRecord = {
      id,
      name: input.name.trim(),
      description: (input.description ?? "").trim(),
      color: input.color,
      icon: input.icon,
      created: now,
      updated: now,
    };
    this.collections.set(id, created);
    return structuredClone(created);
  }

  async updateCollection(
    id: string,
    patch: Partial<
      Pick<CollectionRecord, "name" | "description" | "color" | "icon" | "field_updated_at">
    >,
  ): Promise<CollectionRecord> {
    const existing = this.collections.get(id);
    if (!existing) throw new Error(`Collection not found: ${id}`);
    const updated: CollectionRecord = {
      ...existing,
      ...structuredClone(patch),
      name: typeof patch.name === "string" ? patch.name.trim() : existing.name,
      description:
        typeof patch.description === "string" ? patch.description.trim() : existing.description,
      id,
      updated: new Date().toISOString(),
    };
    this.collections.set(id, updated);
    return structuredClone(updated);
  }

  async deleteCollection(id: string): Promise<void> {
    this.collections.delete(id);
    for (const [key, item] of [...this.collectionItems.entries()]) {
      if (item.collection_id === id) {
        this.collectionItems.delete(key);
      }
    }
  }

  async listCollectionPosts(collectionId: string): Promise<PostRecord[]> {
    const items = [...this.collectionItems.values()]
      .filter((item) => item.collection_id === collectionId)
      .sort((a, b) => b.added_at.localeCompare(a.added_at));
    const posts: PostRecord[] = [];
    for (const item of items) {
      const post = this.posts.get(item.post_id);
      if (post) posts.push(structuredClone(post));
    }
    return posts;
  }

  async getPostCollectionMap(postIds?: string[]): Promise<Record<string, string[]>> {
    if (postIds && postIds.length === 0) return {};
    const allowed = postIds ? new Set(postIds) : null;
    const map: Record<string, string[]> = {};
    for (const item of this.collectionItems.values()) {
      if (allowed && !allowed.has(item.post_id)) continue;
      if (!map[item.post_id]) map[item.post_id] = [];
      map[item.post_id].push(item.collection_id);
    }
    return map;
  }

  async addPostToCollection(collectionId: string, postId: string): Promise<CollectionItemRecord> {
    const key = `${collectionId}:${postId}`;
    const existing = this.collectionItems.get(key);
    if (existing) return structuredClone(existing);
    if (!this.collections.has(collectionId)) {
      throw new Error(`Collection not found: ${collectionId}`);
    }
    if (!this.posts.has(postId)) {
      throw new Error(`Post not found: ${postId}`);
    }
    const created: CollectionItemRecord = {
      id: this.nextId("colitem"),
      collection_id: collectionId,
      post_id: postId,
      added_at: new Date().toISOString(),
    };
    this.collectionItems.set(key, created);
    return structuredClone(created);
  }

  async removePostFromCollection(collectionId: string, postId: string): Promise<void> {
    this.collectionItems.delete(`${collectionId}:${postId}`);
  }
}
