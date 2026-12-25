import type { PostSource } from "../constants";
import { nextId, mergeExistingPostForUpsert, type MemoryStore } from "./state";
import type {
  CollectionItemRecord,
  CollectionRecord,
  CollectionWithCount,
  PostListFilter,
  PostRecord,
  PruneResult,
  SeenItemRecord,
  SettingsRecord,
} from "../types";

export async function getSettings(store: MemoryStore): Promise<SettingsRecord> {
  return structuredClone(store.settings);
}

export async function updateSettings(store: MemoryStore, patch: Partial<Omit<SettingsRecord, "id" | "singleton_key">>): Promise<SettingsRecord> {
  store.settings = { ...store.settings, ...structuredClone(patch) };
  return structuredClone(store.settings);
}

export async function upsertPost(store: MemoryStore, input: Omit<PostRecord, "id"> & { id?: string }): Promise<PostRecord> {
  const existing = await getPostByExternalId(store, input.source, input.external_id);
  const { id: _ignored, ...rest } = input;
  if (existing) {
    const updated: PostRecord = { ...structuredClone(mergeExistingPostForUpsert(existing, rest)), id: existing.id };
    store.posts.set(existing.id, updated);
    return structuredClone(updated);
  }
  const id = nextId(store, "post");
  const created: PostRecord = { ...structuredClone(rest), id };
  store.posts.set(id, created);
  return structuredClone(created);
}

export async function getPost(store: MemoryStore, id: string): Promise<PostRecord | null> {
  const row = store.posts.get(id);
  return row ? structuredClone(row) : null;
}

export async function getPostByExternalId(store: MemoryStore, source: PostSource, externalId: string): Promise<PostRecord | null> {
  for (const row of store.posts.values()) {
    if (row.source === source && row.external_id === externalId) return structuredClone(row);
  }
  return null;
}

export async function updatePost(store: MemoryStore, id: string, patch: Partial<Omit<PostRecord, "id">>): Promise<PostRecord> {
  const existing = store.posts.get(id);
  if (!existing) throw new Error(`Post not found: ${id}`);
  const updated: PostRecord = { ...existing, ...structuredClone(patch), id };
  store.posts.set(id, updated);
  return structuredClone(updated);
}

export async function listPosts(store: MemoryStore, filter: PostListFilter = {}): Promise<PostRecord[]> {
  let rows = [...store.posts.values()];
  const minRelevance = filter.min_relevance;
  if (minRelevance !== undefined && Number.isFinite(minRelevance)) rows = rows.filter((p) => p.relevance >= minRelevance);
  if (filter.session_id) rows = rows.filter((p) => p.session_id === filter.session_id);
  if (filter.score_status) rows = rows.filter((p) => p.score_status === filter.score_status);
  if (filter.article_status) rows = rows.filter((p) => p.article_status === filter.article_status);
  const sinceIso = filter.since_iso;
  if (sinceIso) rows = rows.filter((p) => p.harvested_at >= sinceIso);
  const untilIso = filter.until_iso;
  if (untilIso) rows = rows.filter((p) => p.harvested_at < untilIso);
  if (filter.pinned !== undefined) rows = rows.filter((p) => p.pinned === filter.pinned);
  rows.sort((a, b) => b.harvested_at.localeCompare(a.harvested_at));
  return rows.slice(0, filter.limit ?? 200).map((r) => structuredClone(r));
}

/**
 * @arch-archetype repository
 * @arch-rule Match query text case-insensitively against the same human-readable post fields as PocketBaseRepository.
 * @arch-summary Returns all matching in-memory posts, newest harvested first.
 * @arch-assumes The memory repository mirrors the production search contract for offline tests.
 */
export async function searchPosts(store: MemoryStore, query: string): Promise<PostRecord[]> {
  // @arch-flow-step Normalizes the query and short-circuits empty searches.
  const normalizedQuery = query.trim().toLocaleLowerCase();
  if (!normalizedQuery) return [];
  // @arch-flow-step Matches across post content, quoted/article text, author identity, notes, and source URLs.
  return [...store.posts.values()]
    .filter((post) => [post.text, post.quoted_text, post.article_text, post.author_name, post.author_handle, post.user_note, post.url]
      .some((value) => value?.toLocaleLowerCase().includes(normalizedQuery)))
    .sort((a, b) => b.harvested_at.localeCompare(a.harvested_at))
    .map((post) => structuredClone(post));
}

export async function listUnauditedFeedbackPosts(store: MemoryStore): Promise<PostRecord[]> {
  return [...store.posts.values()].filter((p) => !p.feedback_audited && (p.feedback === "down" || Boolean(p.user_note?.trim())))
    .sort((a, b) => a.harvested_at.localeCompare(b.harvested_at)).map((r) => structuredClone(r));
}
export async function markPostsFeedbackAudited(store: MemoryStore, ids: string[]): Promise<void> {
  for (const id of ids) { const row = store.posts.get(id); if (row) row.feedback_audited = true; }
}
export async function deletePost(store: MemoryStore, id: string): Promise<void> { store.posts.delete(id); }
export async function hasSeen(store: MemoryStore, source: PostSource, externalId: string): Promise<boolean> { return store.seenItems.has(`${source}:${externalId}`); }
export async function markSeen(store: MemoryStore, source: PostSource, externalId: string, seenAtIso = new Date().toISOString()): Promise<SeenItemRecord> {
  const key = `${source}:${externalId}`;
  const existing = store.seenItems.get(key);
  if (existing) { existing.seen_at = seenAtIso; return structuredClone(existing); }
  const created: SeenItemRecord = { id: nextId(store, "seen"), source, external_id: externalId, seen_at: seenAtIso };
  store.seenItems.set(key, created);
  return structuredClone(created);
}

export async function pruneExpiredData(store: MemoryStore, nowIso: string, postTtlDays: number, seenTtlDays: number): Promise<PruneResult> {
  const nowMs = Date.parse(nowIso);
  if (Number.isNaN(nowMs)) throw new Error(`Invalid nowIso timestamp: ${nowIso}`);
  const safePostTtlDays = Math.max(0, postTtlDays);
  const safeSeenTtlDays = Math.max(0, seenTtlDays);
  const postCutoffIso = new Date(nowMs - safePostTtlDays * 86_400_000).toISOString();
  const seenCutoffIso = new Date(nowMs - safeSeenTtlDays * 86_400_000).toISOString();
  const savedPostIds = new Set([...store.collectionItems.values()].map((item) => item.post_id));
  let postsDeleted = 0;
  for (const [id, post] of [...store.posts.entries()]) {
    if (post.pinned || savedPostIds.has(id) || !post.harvested_at || post.harvested_at >= postCutoffIso) continue;
    const hasActionableFeedback = post.feedback === "down" || Boolean(post.user_note?.trim());
    if (hasActionableFeedback && !post.feedback_audited) continue;
    store.posts.delete(id); postsDeleted += 1;
  }
  let seenItemsDeleted = 0;
  for (const [key, item] of [...store.seenItems.entries()]) {
    if (item.seen_at < seenCutoffIso) { store.seenItems.delete(key); seenItemsDeleted += 1; }
  }
  return { posts_deleted: postsDeleted, seen_items_deleted: seenItemsDeleted };
}

export async function listCollections(store: MemoryStore): Promise<CollectionWithCount[]> {
  const counts = new Map<string, number>();
  for (const item of store.collectionItems.values()) counts.set(item.collection_id, (counts.get(item.collection_id) ?? 0) + 1);
  return [...store.collections.values()].sort((a, b) => a.name.localeCompare(b.name))
    .map((col) => ({ ...structuredClone(col), item_count: counts.get(col.id) ?? 0 }));
}
export async function getCollection(store: MemoryStore, id: string): Promise<CollectionWithCount | null> {
  const col = store.collections.get(id);
  if (!col) return null;
  let itemCount = 0;
  for (const item of store.collectionItems.values()) if (item.collection_id === id) itemCount += 1;
  return { ...structuredClone(col), item_count: itemCount };
}
export async function createCollection(store: MemoryStore, input: Pick<CollectionRecord, "name" | "description" | "color" | "icon">): Promise<CollectionRecord> {
  const now = new Date().toISOString(); const id = nextId(store, "col");
  const created: CollectionRecord = { id, name: input.name.trim(), description: (input.description ?? "").trim(), color: input.color, icon: input.icon, created: now, updated: now };
  store.collections.set(id, created); return structuredClone(created);
}
export async function updateCollection(store: MemoryStore, id: string, patch: Partial<Pick<CollectionRecord, "name" | "description" | "color" | "icon" | "field_updated_at">>): Promise<CollectionRecord> {
  const existing = store.collections.get(id);
  if (!existing) throw new Error(`Collection not found: ${id}`);
  const updated: CollectionRecord = { ...existing, ...structuredClone(patch), name: typeof patch.name === "string" ? patch.name.trim() : existing.name, description: typeof patch.description === "string" ? patch.description.trim() : existing.description, id, updated: new Date().toISOString() };
  store.collections.set(id, updated); return structuredClone(updated);
}
export async function deleteCollection(store: MemoryStore, id: string): Promise<void> {
  store.collections.delete(id);
  for (const [key, item] of [...store.collectionItems.entries()]) if (item.collection_id === id) store.collectionItems.delete(key);
}
export async function listCollectionPosts(store: MemoryStore, collectionId: string): Promise<PostRecord[]> {
  const items = [...store.collectionItems.values()].filter((item) => item.collection_id === collectionId).sort((a, b) => b.added_at.localeCompare(a.added_at));
  const posts: PostRecord[] = [];
  for (const item of items) { const post = store.posts.get(item.post_id); if (post) posts.push(structuredClone(post)); }
  return posts;
}
export async function getPostCollectionMap(store: MemoryStore, postIds?: string[]): Promise<Record<string, string[]>> {
  if (postIds && postIds.length === 0) return {};
  const allowed = postIds ? new Set(postIds) : null; const map: Record<string, string[]> = {};
  for (const item of store.collectionItems.values()) {
    if (allowed && !allowed.has(item.post_id)) continue;
    if (!map[item.post_id]) map[item.post_id] = [];
    map[item.post_id].push(item.collection_id);
  }
  return map;
}
export async function addPostToCollection(store: MemoryStore, collectionId: string, postId: string): Promise<CollectionItemRecord> {
  const key = `${collectionId}:${postId}`; const existing = store.collectionItems.get(key);
  if (existing) return structuredClone(existing);
  if (!store.collections.has(collectionId)) throw new Error(`Collection not found: ${collectionId}`);
  if (!store.posts.has(postId)) throw new Error(`Post not found: ${postId}`);
  const created: CollectionItemRecord = { id: nextId(store, "colitem"), collection_id: collectionId, post_id: postId, added_at: new Date().toISOString() };
  store.collectionItems.set(key, created); return structuredClone(created);
}
export async function removePostFromCollection(store: MemoryStore, collectionId: string, postId: string): Promise<void> { store.collectionItems.delete(`${collectionId}:${postId}`); }
