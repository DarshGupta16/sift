import type PocketBase from "pocketbase";
import { COLLECTIONS } from "../constants";
import type { PruneResult, PostRecord, CollectionItemRecord, SeenItemRecord } from "../types";
import { escapeFilterValue, isNotFoundError, isUniqueConstraintError } from "./helpers";

/**
 * Enforces Hard Invariant #7:
 * - Never deletes `pinned == true` posts.
 * - Never deletes posts belonging to at least one collection (`collection_items`).
 * - Never deletes unpinned posts with unaudited actionable feedback
 *   (`feedback == "down"` or non-empty `user_note` while `feedback_audited == false`).
 * - Never prunes `usage_logs`.
 */
export async function pruneExpiredData(pb: PocketBase, 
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
      pb.collection(COLLECTIONS.posts).getFullList<PostRecord>({
        filter: `pinned = false && harvested_at != "" && harvested_at < "${escapeFilterValue(postCutoffIso)}"`,
      }),
      pb.collection(COLLECTIONS.collectionItems).getFullList<Pick<CollectionItemRecord, "post_id">>({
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
      await pb.collection(COLLECTIONS.posts).delete(post.id);
      postsDeleted += 1;
    }

    const oldSeen = await pb.collection(COLLECTIONS.seenItems).getFullList<SeenItemRecord>({
      filter: `seen_at < "${escapeFilterValue(seenCutoffIso)}"`,
    });

    let seenItemsDeleted = 0;
    for (const item of oldSeen) {
      await pb.collection(COLLECTIONS.seenItems).delete(item.id);
      seenItemsDeleted += 1;
    }

    return {
      posts_deleted: postsDeleted,
      seen_items_deleted: seenItemsDeleted,
    };
  }

