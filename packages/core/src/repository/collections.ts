import type PocketBase from "pocketbase";
import { COLLECTIONS } from "../constants";
import type { CollectionRecord, CollectionItemRecord, CollectionWithCount, PostRecord } from "../types";
import { escapeFilterValue, isNotFoundError, isUniqueConstraintError } from "./helpers";

export async function listCollections(pb: PocketBase, ): Promise<CollectionWithCount[]> {
    const [collections, items] = await Promise.all([
      pb.collection(COLLECTIONS.collections).getFullList<CollectionRecord>({
        sort: "name",
      }),
      pb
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

export async function getCollection(pb: PocketBase, id: string): Promise<CollectionWithCount | null> {
    try {
      const [col, items] = await Promise.all([
        pb.collection(COLLECTIONS.collections).getOne<CollectionRecord>(id),
        pb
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

export async function createCollection(pb: PocketBase, 
    input: Pick<CollectionRecord, "name" | "description" | "color" | "icon">,
  ): Promise<CollectionRecord> {
    return pb.collection(COLLECTIONS.collections).create<CollectionRecord>({
      name: input.name.trim(),
      description: (input.description ?? "").trim(),
      color: input.color,
      icon: input.icon,
    });
  }

export async function updateCollection(pb: PocketBase, 
    id: string,
    patch: Partial<
      Pick<CollectionRecord, "name" | "description" | "color" | "icon" | "field_updated_at">
    >,
  ): Promise<CollectionRecord> {
    const clean: Record<string, unknown> = { ...patch };
    if (typeof clean.name === "string") clean.name = clean.name.trim();
    if (typeof clean.description === "string") clean.description = clean.description.trim();
    return pb.collection(COLLECTIONS.collections).update<CollectionRecord>(id, clean);
  }

export async function deleteCollection(pb: PocketBase, id: string): Promise<void> {
    await pb.collection(COLLECTIONS.collections).delete(id);
  }

export async function listCollectionPosts(pb: PocketBase, collectionId: string): Promise<PostRecord[]> {
    const items = await pb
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

export async function getPostCollectionMap(pb: PocketBase, postIds?: string[]): Promise<Record<string, string[]>> {
    if (postIds && postIds.length === 0) return {};
    const items = await pb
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

export async function addPostToCollection(pb: PocketBase, collectionId: string, postId: string): Promise<CollectionItemRecord> {
    try {
      return await pb
        .collection(COLLECTIONS.collectionItems)
        .getFirstListItem<CollectionItemRecord>(
          `collection_id = "${escapeFilterValue(collectionId)}" && post_id = "${escapeFilterValue(postId)}"`,
        );
    } catch (err) {
      if (!isNotFoundError(err)) throw err;
    }
    try {
      return await pb.collection(COLLECTIONS.collectionItems).create<CollectionItemRecord>({
        collection_id: collectionId,
        post_id: postId,
        added_at: new Date().toISOString(),
      });
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        return pb
          .collection(COLLECTIONS.collectionItems)
          .getFirstListItem<CollectionItemRecord>(
            `collection_id = "${escapeFilterValue(collectionId)}" && post_id = "${escapeFilterValue(postId)}"`,
          );
      }
      throw err;
    }
  }

export async function removePostFromCollection(pb: PocketBase, collectionId: string, postId: string): Promise<void> {
    try {
      const existing = await pb
        .collection(COLLECTIONS.collectionItems)
        .getFirstListItem<CollectionItemRecord>(
          `collection_id = "${escapeFilterValue(collectionId)}" && post_id = "${escapeFilterValue(postId)}"`,
        );
      await pb.collection(COLLECTIONS.collectionItems).delete(existing.id);
    } catch (err) {
      if (isNotFoundError(err)) return;
      throw err;
    }
  }

