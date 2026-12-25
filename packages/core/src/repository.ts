import type PocketBase from "pocketbase";
import {
  COLLECTIONS,
  type PostSource,
  SETTINGS_SINGLETON_KEY,
  type TargetEndpoint,
} from "./constants";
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

function escapeFilterValue(value: string): string {
  return value.replaceAll("\\", "\\\\").replaceAll('"', '\\"');
}

function isNotFoundError(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    "status" in err &&
    (err as { status?: number }).status === 404
  );
}

function isUniqueConstraintError(err: unknown): boolean {
  if (typeof err !== "object" || err === null) return false;
  const status = (err as { status?: number }).status;
  if (status !== 400) return false;
  const message = String((err as { message?: unknown }).message ?? "").toLowerCase();
  const data = JSON.stringify((err as { data?: unknown }).data ?? "").toLowerCase();
  const combined = `${message} ${data}`;
  return (
    combined.includes("unique") ||
    combined.includes("must be unique") ||
    combined.includes("constraint")
  );
}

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
 * @arch-archetype repository
 * @arch-summary Implements SiftRepository over PocketBase SDK as the sole seam for PocketBase filter strings and collection reads/writes, including corpus-wide post search. Enforces single-writer serialization, composite deduplication, and TTL pruning invariants.
 * @arch-assumes PocketBase client authenticated as _superusers and schema verified via ensurePocketBaseSchema.
 */
export class PocketBaseRepository implements SiftRepository {
  constructor(private readonly pb: PocketBase) {}

  async getSettings(): Promise<SettingsRecord> {
    try {
      const record = await this.pb
        .collection(COLLECTIONS.settings)
        .getFirstListItem<SettingsRecord>(
          `singleton_key = "${escapeFilterValue(SETTINGS_SINGLETON_KEY)}"`,
        );
      return record;
    } catch (err) {
      if (!isNotFoundError(err)) throw err;
      try {
        return await this.pb
          .collection(COLLECTIONS.settings)
          .create<SettingsRecord>(createDefaultSettings(process.env.TZ || "UTC"));
      } catch (createErr) {
        if (!isUniqueConstraintError(createErr)) throw createErr;
        return this.pb
          .collection(COLLECTIONS.settings)
          .getFirstListItem<SettingsRecord>(
            `singleton_key = "${escapeFilterValue(SETTINGS_SINGLETON_KEY)}"`,
          );
      }
    }
  }

  async updateSettings(
    patch: Partial<Omit<SettingsRecord, "id" | "singleton_key">>,
  ): Promise<SettingsRecord> {
    const current = await this.getSettings();
    return this.pb.collection(COLLECTIONS.settings).update<SettingsRecord>(current.id, patch);
  }

  async upsertPost(input: Omit<PostRecord, "id"> & { id?: string }): Promise<PostRecord> {
    const existing = await this.getPostByExternalId(input.source, input.external_id);
    const { id: _ignored, ...rest } = input;
    if (existing) {
      return this.pb
        .collection(COLLECTIONS.posts)
        .update<PostRecord>(existing.id, mergeExistingPostForUpsert(existing, rest));
    }
    try {
      return await this.pb.collection(COLLECTIONS.posts).create<PostRecord>(rest);
    } catch (err) {
      if (!isUniqueConstraintError(err)) throw err;
      const retryExisting = await this.getPostByExternalId(input.source, input.external_id);
      if (!retryExisting) throw err;
      return this.pb
        .collection(COLLECTIONS.posts)
        .update<PostRecord>(retryExisting.id, mergeExistingPostForUpsert(retryExisting, rest));
    }
  }

  async getPost(id: string): Promise<PostRecord | null> {
    try {
      return await this.pb.collection(COLLECTIONS.posts).getOne<PostRecord>(id);
    } catch (err) {
      if (isNotFoundError(err)) return null;
      throw err;
    }
  }

  async getPostByExternalId(source: PostSource, externalId: string): Promise<PostRecord | null> {
    try {
      return await this.pb
        .collection(COLLECTIONS.posts)
        .getFirstListItem<PostRecord>(
          `source = "${escapeFilterValue(source)}" && external_id = "${escapeFilterValue(externalId)}"`,
        );
    } catch (err) {
      if (isNotFoundError(err)) return null;
      throw err;
    }
  }

  async updatePost(id: string, patch: Partial<Omit<PostRecord, "id">>): Promise<PostRecord> {
    return this.pb.collection(COLLECTIONS.posts).update<PostRecord>(id, patch);
  }

  async listPosts(filter: PostListFilter = {}): Promise<PostRecord[]> {
    const clauses: string[] = [];
    if (filter.min_relevance !== undefined && Number.isFinite(filter.min_relevance)) {
      clauses.push(`relevance >= ${Number(filter.min_relevance)}`);
    }
    if (filter.session_id) {
      clauses.push(`session_id = "${escapeFilterValue(filter.session_id)}"`);
    }
    if (filter.score_status) {
      clauses.push(`score_status = "${escapeFilterValue(filter.score_status)}"`);
    }
    if (filter.article_status) {
      clauses.push(`article_status = "${escapeFilterValue(filter.article_status)}"`);
    }
    if (filter.since_iso) {
      clauses.push(`harvested_at >= "${escapeFilterValue(filter.since_iso)}"`);
    }
    if (filter.until_iso) {
      clauses.push(`harvested_at < "${escapeFilterValue(filter.until_iso)}"`);
    }
    if (filter.pinned !== undefined) {
      clauses.push(`pinned = ${filter.pinned ? "true" : "false"}`);
    }

    const filterStr = clauses.join(" && ");
    const limit = filter.limit ?? 200;
    const result = await this.pb.collection(COLLECTIONS.posts).getList<PostRecord>(1, limit, {
      filter: filterStr || undefined,
      sort: "-harvested_at",
    });
    return result.items;
  }

  /**
   * @arch-archetype repository
   * @arch-rule Search is case-insensitive substring matching over post text, article text, quotes, authors, notes, and source URLs.
   * @arch-summary Returns every retained post matching a free-text query, newest harvested first.
   * @arch-assumes PocketBase's `~` filter operator performs case-insensitive substring matching.
   */
  async searchPosts(query: string): Promise<PostRecord[]> {
    // @arch-flow-step Normalizes user-entered free text and avoids an unbounded empty-query scan.
    const normalizedQuery = query.trim();
    if (!normalizedQuery) return [];

    // @arch-flow-step Builds a safely quoted OR expression across the human-readable post fields.
    const searchableFields = [
      "text",
      "quoted_text",
      "article_text",
      "author_name",
      "author_handle",
      "user_note",
      "url",
    ];
    const searchFilter = searchableFields
      .map((field) => `${field} ~ "${escapeFilterValue(normalizedQuery)}"`)
      .join(" || ");

    // @arch-flow-step [AWAIT] Fetches all matching pages so older records aren't hidden by the feed's 200-post window.
    return this.pb.collection(COLLECTIONS.posts).getFullList<PostRecord>({
      filter: `(${searchFilter})`,
      sort: "-harvested_at",
    });
  }

  async listUnauditedFeedbackPosts(): Promise<PostRecord[]> {
    const result = await this.pb.collection(COLLECTIONS.posts).getFullList<PostRecord>({
      filter:
        '(feedback = "down" || (user_note != "" && user_note != null)) && feedback_audited = false',
      sort: "harvested_at",
    });
    return result.filter((p) => p.feedback === "down" || Boolean(p.user_note?.trim()));
  }

  async markPostsFeedbackAudited(ids: string[]): Promise<void> {
    for (const id of ids) {
      await this.pb.collection(COLLECTIONS.posts).update(id, { feedback_audited: true });
    }
  }

  async deletePost(id: string): Promise<void> {
    await this.pb.collection(COLLECTIONS.posts).delete(id);
  }

  async hasSeen(source: PostSource, externalId: string): Promise<boolean> {
    try {
      await this.pb
        .collection(COLLECTIONS.seenItems)
        .getFirstListItem(
          `source = "${escapeFilterValue(source)}" && external_id = "${escapeFilterValue(externalId)}"`,
        );
      return true;
    } catch (err) {
      if (isNotFoundError(err)) return false;
      throw err;
    }
  }

  async markSeen(
    source: PostSource,
    externalId: string,
    seenAtIso = new Date().toISOString(),
  ): Promise<SeenItemRecord> {
    try {
      const existing = await this.pb
        .collection(COLLECTIONS.seenItems)
        .getFirstListItem<SeenItemRecord>(
          `source = "${escapeFilterValue(source)}" && external_id = "${escapeFilterValue(externalId)}"`,
        );
      return this.pb
        .collection(COLLECTIONS.seenItems)
        .update<SeenItemRecord>(existing.id, { seen_at: seenAtIso });
    } catch (err) {
      if (!isNotFoundError(err)) throw err;
      try {
        return await this.pb.collection(COLLECTIONS.seenItems).create<SeenItemRecord>({
          source,
          external_id: externalId,
          seen_at: seenAtIso,
        });
      } catch (createErr) {
        if (!isUniqueConstraintError(createErr)) throw createErr;
        const retryExisting = await this.pb
          .collection(COLLECTIONS.seenItems)
          .getFirstListItem<SeenItemRecord>(
            `source = "${escapeFilterValue(source)}" && external_id = "${escapeFilterValue(externalId)}"`,
          );
        return this.pb
          .collection(COLLECTIONS.seenItems)
          .update<SeenItemRecord>(retryExisting.id, { seen_at: seenAtIso });
      }
    }
  }

  async listWatchlistRules(enabledOnly = false): Promise<WatchlistRuleRecord[]> {
    return this.pb.collection(COLLECTIONS.watchlistRules).getFullList<WatchlistRuleRecord>({
      filter: enabledOnly ? "enabled = true" : undefined,
      sort: "slug",
    });
  }

  async getWatchlistRule(id: string): Promise<WatchlistRuleRecord | null> {
    try {
      return await this.pb.collection(COLLECTIONS.watchlistRules).getOne<WatchlistRuleRecord>(id);
    } catch (err) {
      if (isNotFoundError(err)) return null;
      throw err;
    }
  }

  async createWatchlistRule(input: Omit<WatchlistRuleRecord, "id">): Promise<WatchlistRuleRecord> {
    return this.pb.collection(COLLECTIONS.watchlistRules).create<WatchlistRuleRecord>(input);
  }

  async updateWatchlistRule(
    id: string,
    patch: Partial<Omit<WatchlistRuleRecord, "id">>,
  ): Promise<WatchlistRuleRecord> {
    return this.pb.collection(COLLECTIONS.watchlistRules).update<WatchlistRuleRecord>(id, patch);
  }

  async deleteWatchlistRule(id: string): Promise<void> {
    await this.pb.collection(COLLECTIONS.watchlistRules).delete(id);
  }

  async getActiveTasteProfile(): Promise<TasteProfileRecord | null> {
    try {
      return await this.pb
        .collection(COLLECTIONS.tasteProfile)
        .getFirstListItem<TasteProfileRecord>("is_active = true", { sort: "-version" });
    } catch (err) {
      if (isNotFoundError(err)) return null;
      throw err;
    }
  }

  async listTasteProfiles(): Promise<TasteProfileRecord[]> {
    return this.pb
      .collection(COLLECTIONS.tasteProfile)
      .getFullList<TasteProfileRecord>({ sort: "-version" });
  }

  async createTasteProfileVersion(
    input: Omit<TasteProfileRecord, "id" | "version" | "is_active" | "created">,
  ): Promise<TasteProfileRecord> {
    const existing = await this.listTasteProfiles();
    const nextVersion = (existing[0]?.version ?? 0) + 1;
    // Create inactive first so a create failure never leaves 0 active rows.
    const created = await this.pb.collection(COLLECTIONS.tasteProfile).create<TasteProfileRecord>({
      ...input,
      version: nextVersion,
      is_active: false,
    });
    const activated = await this.pb
      .collection(COLLECTIONS.tasteProfile)
      .update<TasteProfileRecord>(created.id, { is_active: true });
    for (const row of existing) {
      if (row.is_active) {
        await this.pb.collection(COLLECTIONS.tasteProfile).update(row.id, { is_active: false });
      }
    }
    return activated;
  }

  async getBriefByDate(briefDate: string): Promise<BriefRecord | null> {
    try {
      return await this.pb
        .collection(COLLECTIONS.briefs)
        .getFirstListItem<BriefRecord>(`brief_date = "${escapeFilterValue(briefDate)}"`);
    } catch (err) {
      if (isNotFoundError(err)) return null;
      throw err;
    }
  }

  async listBriefs(limit = 14): Promise<BriefRecord[]> {
    const result = await this.pb
      .collection(COLLECTIONS.briefs)
      .getList<BriefRecord>(1, limit, { sort: "-brief_date" });
    return result.items;
  }

  async upsertBrief(input: Omit<BriefRecord, "id" | "updated">): Promise<BriefRecord> {
    const existing = await this.getBriefByDate(input.brief_date);
    if (existing) {
      return this.pb.collection(COLLECTIONS.briefs).update<BriefRecord>(existing.id, input);
    }
    try {
      return await this.pb.collection(COLLECTIONS.briefs).create<BriefRecord>(input);
    } catch (err) {
      if (!isUniqueConstraintError(err)) throw err;
      const retryExisting = await this.getBriefByDate(input.brief_date);
      if (!retryExisting) throw err;
      return this.pb.collection(COLLECTIONS.briefs).update<BriefRecord>(retryExisting.id, input);
    }
  }

  async getRunningSession(): Promise<SessionRecord | null> {
    try {
      return await this.pb
        .collection(COLLECTIONS.sessions)
        .getFirstListItem<SessionRecord>('status = "running"', { sort: "-started_at" });
    } catch (err) {
      if (isNotFoundError(err)) return null;
      throw err;
    }
  }

  async getSession(id: string): Promise<SessionRecord | null> {
    try {
      return await this.pb.collection(COLLECTIONS.sessions).getOne<SessionRecord>(id);
    } catch (err) {
      if (isNotFoundError(err)) return null;
      throw err;
    }
  }

  async listSessions(limit = 20): Promise<SessionRecord[]> {
    const result = await this.pb
      .collection(COLLECTIONS.sessions)
      .getList<SessionRecord>(1, limit, { sort: "-started_at" });
    return result.items;
  }

  async createSession(input: Omit<SessionRecord, "id">): Promise<SessionRecord> {
    if (input.status === "running") {
      const running = await this.getRunningSession();
      if (running) {
        throw new Error(`Single-browser lock active: session ${running.id} is already running.`);
      }
    }
    try {
      return await this.pb.collection(COLLECTIONS.sessions).create<SessionRecord>(input);
    } catch (err) {
      if (input.status === "running" && isUniqueConstraintError(err)) {
        const running = await this.getRunningSession();
        throw new Error(
          `Single-browser lock active: session ${running?.id ?? "unknown"} is already running.`,
        );
      }
      throw err;
    }
  }

  async updateSession(
    id: string,
    patch: Partial<Omit<SessionRecord, "id">>,
  ): Promise<SessionRecord> {
    if (patch.status === "running") {
      const running = await this.getRunningSession();
      if (running && running.id !== id) {
        throw new Error(`Single-browser lock active: session ${running.id} is already running.`);
      }
    }
    try {
      return await this.pb.collection(COLLECTIONS.sessions).update<SessionRecord>(id, patch);
    } catch (err) {
      if (patch.status === "running" && isUniqueConstraintError(err)) {
        const running = await this.getRunningSession();
        throw new Error(
          `Single-browser lock active: session ${running?.id ?? "unknown"} is already running.`,
        );
      }
      throw err;
    }
  }

  async reconcileStaleRunningSessions(): Promise<number> {
    const running = await this.pb.collection(COLLECTIONS.sessions).getFullList<SessionRecord>({
      filter: 'status = "running"',
    });
    const endedAt = new Date().toISOString();
    for (const session of running) {
      await this.pb.collection(COLLECTIONS.sessions).update(session.id, {
        status: "failed",
        ended_at: endedAt,
        error_message: session.error_message || "Reconciled stale running session after restart.",
      });
    }
    return running.length;
  }

  async getActiveParserMapping(endpoint: TargetEndpoint): Promise<ParserMappingRecord | null> {
    try {
      return await this.pb
        .collection(COLLECTIONS.parserMappings)
        .getFirstListItem<ParserMappingRecord>(
          `target_endpoint = "${escapeFilterValue(endpoint)}" && is_active = true`,
          { sort: "-version" },
        );
    } catch (err) {
      if (isNotFoundError(err)) return null;
      throw err;
    }
  }

  async listParserMappings(endpoint?: TargetEndpoint): Promise<ParserMappingRecord[]> {
    return this.pb.collection(COLLECTIONS.parserMappings).getFullList<ParserMappingRecord>({
      filter: endpoint ? `target_endpoint = "${escapeFilterValue(endpoint)}"` : undefined,
      sort: "-version",
    });
  }

  async promoteParserMapping(
    input: Omit<ParserMappingRecord, "id" | "version" | "is_active" | "created">,
  ): Promise<ParserMappingRecord> {
    const existing = await this.listParserMappings(input.target_endpoint);
    const nextVersion = (existing[0]?.version ?? 0) + 1;
    // Create inactive first so a create failure never leaves 0 active rows.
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
      if (row.is_active) {
        await this.pb.collection(COLLECTIONS.parserMappings).update(row.id, { is_active: false });
      }
    }
    return activated;
  }

  async recordUsage(input: Omit<UsageLogRecord, "id" | "created">): Promise<UsageLogRecord> {
    return this.pb.collection(COLLECTIONS.usageLogs).create<UsageLogRecord>(input);
  }

  async listUsageLogs(sinceIso?: string): Promise<UsageLogRecord[]> {
    return this.pb.collection(COLLECTIONS.usageLogs).getFullList<UsageLogRecord>({
      filter: sinceIso ? `created >= "${escapeFilterValue(sinceIso)}"` : undefined,
      sort: "created",
    });
  }

  async getActiveAuditRun(): Promise<AuditRunRecord | null> {
    try {
      return await this.pb
        .collection(COLLECTIONS.auditRuns)
        .getFirstListItem<AuditRunRecord>(
          'mode = "batch" && (status = "validating" || status = "in_progress" || status = "finalizing")',
          { sort: "-submitted_at" },
        );
    } catch (err) {
      if (isNotFoundError(err)) return null;
      throw err;
    }
  }

  async listAuditRuns(limit = 30): Promise<AuditRunRecord[]> {
    const result = await this.pb
      .collection(COLLECTIONS.auditRuns)
      .getList<AuditRunRecord>(1, limit, { sort: "-submitted_at,-created" });
    return result.items;
  }

  async createAuditRun(
    input: Omit<AuditRunRecord, "id" | "created" | "updated">,
  ): Promise<AuditRunRecord> {
    return this.pb.collection(COLLECTIONS.auditRuns).create<AuditRunRecord>(input);
  }

  async updateAuditRun(
    id: string,
    patch: Partial<Omit<AuditRunRecord, "id" | "created" | "updated">>,
  ): Promise<AuditRunRecord> {
    return this.pb.collection(COLLECTIONS.auditRuns).update<AuditRunRecord>(id, patch);
  }

  /**
   * Enforces Hard Invariant #7:
   * - Never deletes `pinned == true` posts.
   * - Never deletes posts belonging to at least one collection (`collection_items`).
   * - Never deletes unpinned posts with unaudited actionable feedback
   *   (`feedback == "down"` or non-empty `user_note` while `feedback_audited == false`).
   * - Never prunes `usage_logs`.
   */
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

    const [oldPosts, savedItems] = await Promise.all([
      this.pb.collection(COLLECTIONS.posts).getFullList<PostRecord>({
        filter: `pinned = false && harvested_at != "" && harvested_at < "${escapeFilterValue(postCutoffIso)}"`,
      }),
      this.pb.collection(COLLECTIONS.collectionItems).getFullList<Pick<CollectionItemRecord, "post_id">>({
        fields: "post_id",
      }),
    ]);
    const savedPostIds = new Set(savedItems.map((item) => item.post_id));

    let postsDeleted = 0;
    for (const post of oldPosts) {
      if (savedPostIds.has(post.id)) {
        continue;
      }
      const hasActionableFeedback = post.feedback === "down" || Boolean(post.user_note?.trim());
      if (hasActionableFeedback && !post.feedback_audited) {
        continue;
      }
      await this.pb.collection(COLLECTIONS.posts).delete(post.id);
      postsDeleted += 1;
    }

    const oldSeen = await this.pb.collection(COLLECTIONS.seenItems).getFullList<SeenItemRecord>({
      filter: `seen_at < "${escapeFilterValue(seenCutoffIso)}"`,
    });

    let seenItemsDeleted = 0;
    for (const item of oldSeen) {
      await this.pb.collection(COLLECTIONS.seenItems).delete(item.id);
      seenItemsDeleted += 1;
    }

    return {
      posts_deleted: postsDeleted,
      seen_items_deleted: seenItemsDeleted,
    };
  }

  async listCollections(): Promise<CollectionWithCount[]> {
    const [collections, items] = await Promise.all([
      this.pb.collection(COLLECTIONS.collections).getFullList<CollectionRecord>({
        sort: "name",
      }),
      this.pb
        .collection(COLLECTIONS.collectionItems)
        .getFullList<Pick<CollectionItemRecord, "collection_id">>({
          fields: "collection_id",
        }),
    ]);
    const counts = new Map<string, number>();
    for (const item of items) {
      counts.set(item.collection_id, (counts.get(item.collection_id) ?? 0) + 1);
    }
    return collections.map((col) => ({
      ...col,
      description: col.description ?? "",
      color: col.color || "slate",
      icon: col.icon || "bookmark",
      item_count: counts.get(col.id) ?? 0,
    }));
  }

  async getCollection(id: string): Promise<CollectionWithCount | null> {
    try {
      const [col, items] = await Promise.all([
        this.pb.collection(COLLECTIONS.collections).getOne<CollectionRecord>(id),
        this.pb
          .collection(COLLECTIONS.collectionItems)
          .getFullList<Pick<CollectionItemRecord, "id">>({
            filter: `collection_id = "${escapeFilterValue(id)}"`,
            fields: "id",
          }),
      ]);
      return {
        ...col,
        description: col.description ?? "",
        color: col.color || "slate",
        icon: col.icon || "bookmark",
        item_count: items.length,
      };
    } catch (err) {
      if (isNotFoundError(err)) return null;
      throw err;
    }
  }

  async createCollection(
    input: Pick<CollectionRecord, "name" | "description" | "color" | "icon">,
  ): Promise<CollectionRecord> {
    return this.pb.collection(COLLECTIONS.collections).create<CollectionRecord>({
      name: input.name.trim(),
      description: (input.description ?? "").trim(),
      color: input.color,
      icon: input.icon,
    });
  }

  async updateCollection(
    id: string,
    patch: Partial<
      Pick<CollectionRecord, "name" | "description" | "color" | "icon" | "field_updated_at">
    >,
  ): Promise<CollectionRecord> {
    const clean: Record<string, unknown> = { ...patch };
    if (typeof clean.name === "string") clean.name = clean.name.trim();
    if (typeof clean.description === "string") clean.description = clean.description.trim();
    return this.pb.collection(COLLECTIONS.collections).update<CollectionRecord>(id, clean);
  }

  async deleteCollection(id: string): Promise<void> {
    await this.pb.collection(COLLECTIONS.collections).delete(id);
  }

  async listCollectionPosts(collectionId: string): Promise<PostRecord[]> {
    const items = await this.pb
      .collection(COLLECTIONS.collectionItems)
      .getFullList<CollectionItemRecord & { expand?: { post_id?: PostRecord } }>({
        filter: `collection_id = "${escapeFilterValue(collectionId)}"`,
        sort: "-added_at",
        expand: "post_id",
      });
    const posts: PostRecord[] = [];
    for (const item of items) {
      if (item.expand?.post_id) {
        posts.push(item.expand.post_id);
      }
    }
    return posts;
  }

  async getPostCollectionMap(postIds?: string[]): Promise<Record<string, string[]>> {
    if (postIds && postIds.length === 0) return {};
    const items = await this.pb
      .collection(COLLECTIONS.collectionItems)
      .getFullList<Pick<CollectionItemRecord, "collection_id" | "post_id">>({
        fields: "collection_id,post_id",
      });
    const allowed = postIds ? new Set(postIds) : null;
    const map: Record<string, string[]> = {};
    for (const item of items) {
      if (allowed && !allowed.has(item.post_id)) continue;
      if (!map[item.post_id]) map[item.post_id] = [];
      map[item.post_id].push(item.collection_id);
    }
    return map;
  }

  async addPostToCollection(collectionId: string, postId: string): Promise<CollectionItemRecord> {
    try {
      return await this.pb
        .collection(COLLECTIONS.collectionItems)
        .getFirstListItem<CollectionItemRecord>(
          `collection_id = "${escapeFilterValue(collectionId)}" && post_id = "${escapeFilterValue(postId)}"`,
        );
    } catch (err) {
      if (!isNotFoundError(err)) throw err;
    }
    try {
      return await this.pb.collection(COLLECTIONS.collectionItems).create<CollectionItemRecord>({
        collection_id: collectionId,
        post_id: postId,
        added_at: new Date().toISOString(),
      });
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        return this.pb
          .collection(COLLECTIONS.collectionItems)
          .getFirstListItem<CollectionItemRecord>(
            `collection_id = "${escapeFilterValue(collectionId)}" && post_id = "${escapeFilterValue(postId)}"`,
          );
      }
      throw err;
    }
  }

  async removePostFromCollection(collectionId: string, postId: string): Promise<void> {
    try {
      const existing = await this.pb
        .collection(COLLECTIONS.collectionItems)
        .getFirstListItem<CollectionItemRecord>(
          `collection_id = "${escapeFilterValue(collectionId)}" && post_id = "${escapeFilterValue(postId)}"`,
        );
      await this.pb.collection(COLLECTIONS.collectionItems).delete(existing.id);
    } catch (err) {
      if (isNotFoundError(err)) return;
      throw err;
    }
  }
}
