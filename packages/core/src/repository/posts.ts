import type PocketBase from "pocketbase";
import { COLLECTIONS, SETTINGS_SINGLETON_KEY, type PostSource } from "../constants";
import { createDefaultSettings } from "../defaults";
import type { SettingsRecord, PostRecord, PostListFilter, SeenItemRecord } from "../types";
import { escapeFilterValue, isNotFoundError, isUniqueConstraintError, mergeExistingPostForUpsert } from "./helpers";

export async function getSettings(pb: PocketBase, ): Promise<SettingsRecord> {
    try {
      const record = await pb
        .collection(COLLECTIONS.settings)
        .getFirstListItem<SettingsRecord>(
          `singleton_key = "${escapeFilterValue(SETTINGS_SINGLETON_KEY)}"`,
        );
      return record;
    } catch (err) {
      if (!isNotFoundError(err)) throw err;
      try {
        return await pb
          .collection(COLLECTIONS.settings)
          .create<SettingsRecord>(createDefaultSettings(process.env.TZ || "UTC"));
      } catch (createErr) {
        if (!isUniqueConstraintError(createErr)) throw createErr;
        return pb
          .collection(COLLECTIONS.settings)
          .getFirstListItem<SettingsRecord>(
            `singleton_key = "${escapeFilterValue(SETTINGS_SINGLETON_KEY)}"`,
          );
      }
    }
  }

export async function updateSettings(pb: PocketBase, 
    patch: Partial<Omit<SettingsRecord, "id" | "singleton_key">>,
  ): Promise<SettingsRecord> {
    const current = await getSettings(pb, );
    return pb.collection(COLLECTIONS.settings).update<SettingsRecord>(current.id, patch);
  }

export async function upsertPost(pb: PocketBase, input: Omit<PostRecord, "id"> & { id?: string }): Promise<PostRecord> {
    const existing = await getPostByExternalId(pb, input.source, input.external_id);
    const { id: _ignored, ...rest } = input;
    if (existing) {
      return pb
        .collection(COLLECTIONS.posts)
        .update<PostRecord>(existing.id, mergeExistingPostForUpsert(existing, rest));
    }
    try {
      return await pb.collection(COLLECTIONS.posts).create<PostRecord>(rest);
    } catch (err) {
      if (!isUniqueConstraintError(err)) throw err;
      const retryExisting = await getPostByExternalId(pb, input.source, input.external_id);
      if (!retryExisting) throw err;
      return pb
        .collection(COLLECTIONS.posts)
        .update<PostRecord>(retryExisting.id, mergeExistingPostForUpsert(retryExisting, rest));
    }
  }

export async function getPost(pb: PocketBase, id: string): Promise<PostRecord | null> {
    try {
      return await pb.collection(COLLECTIONS.posts).getOne<PostRecord>(id);
    } catch (err) {
      if (isNotFoundError(err)) return null;
      throw err;
    }
  }

export async function getPostByExternalId(pb: PocketBase, source: PostSource, externalId: string): Promise<PostRecord | null> {
    try {
      return await pb
        .collection(COLLECTIONS.posts)
        .getFirstListItem<PostRecord>(
          `source = "${escapeFilterValue(source)}" && external_id = "${escapeFilterValue(externalId)}"`,
        );
    } catch (err) {
      if (isNotFoundError(err)) return null;
      throw err;
    }
  }

export async function updatePost(pb: PocketBase, id: string, patch: Partial<Omit<PostRecord, "id">>): Promise<PostRecord> {
    return pb.collection(COLLECTIONS.posts).update<PostRecord>(id, patch);
  }

export async function listPosts(pb: PocketBase, filter: PostListFilter = {}): Promise<PostRecord[]> {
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
    const pageSize = Math.min(limit, 500);
    const items: PostRecord[] = [];
    for (let page = 1; items.length < limit; page += 1) {
      const res = await pb.collection(COLLECTIONS.posts).getList<PostRecord>(page, pageSize, {
        filter: filterStr || undefined,
        sort: "-harvested_at",
      });
      items.push(...res.items);
      if (items.length >= limit || page >= res.totalPages || res.items.length === 0) break;
    }
    return items.slice(0, limit);
  }

export async function searchPosts(pb: PocketBase, query: string): Promise<PostRecord[]> {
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
    return pb.collection(COLLECTIONS.posts).getFullList<PostRecord>({
      filter: `(${searchFilter})`,
      sort: "-harvested_at",
    });
  }

export async function listUnauditedFeedbackPosts(pb: PocketBase, ): Promise<PostRecord[]> {
    const result = await pb.collection(COLLECTIONS.posts).getFullList<PostRecord>({
      filter:
        '(feedback = "down" || (user_note != "" && user_note != null)) && feedback_audited = false',
      sort: "harvested_at",
    });
    return result.filter((p) => p.feedback === "down" || Boolean(p.user_note?.trim()));
  }

export async function markPostsFeedbackAudited(pb: PocketBase, ids: string[]): Promise<void> {
    for (const id of ids) {
      await pb.collection(COLLECTIONS.posts).update(id, { feedback_audited: true });
    }
  }

export async function deletePost(pb: PocketBase, id: string): Promise<void> {
    await pb.collection(COLLECTIONS.posts).delete(id);
  }

export async function hasSeen(pb: PocketBase, source: PostSource, externalId: string): Promise<boolean> {
    try {
      await pb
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

export async function markSeen(pb: PocketBase, 
    source: PostSource,
    externalId: string,
    seenAtIso = new Date().toISOString(),
  ): Promise<SeenItemRecord> {
    try {
      const existing = await pb
        .collection(COLLECTIONS.seenItems)
        .getFirstListItem<SeenItemRecord>(
          `source = "${escapeFilterValue(source)}" && external_id = "${escapeFilterValue(externalId)}"`,
        );
      return pb
        .collection(COLLECTIONS.seenItems)
        .update<SeenItemRecord>(existing.id, { seen_at: seenAtIso });
    } catch (err) {
      if (!isNotFoundError(err)) throw err;
      try {
        return await pb.collection(COLLECTIONS.seenItems).create<SeenItemRecord>({
          source,
          external_id: externalId,
          seen_at: seenAtIso,
        });
      } catch (createErr) {
        if (!isUniqueConstraintError(createErr)) throw createErr;
        const retryExisting = await pb
          .collection(COLLECTIONS.seenItems)
          .getFirstListItem<SeenItemRecord>(
            `source = "${escapeFilterValue(source)}" && external_id = "${escapeFilterValue(externalId)}"`,
          );
        return pb
          .collection(COLLECTIONS.seenItems)
          .update<SeenItemRecord>(retryExisting.id, { seen_at: seenAtIso });
      }
    }
  }

