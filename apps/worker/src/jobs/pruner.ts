import type { PruneResult, SiftRepository } from "@sift/core";

/**
 * @arch-archetype worker
 * @arch-summary Prunes expired seen_items and eligible posts via SiftRepository while preserving pinned posts, unaudited feedback, and usage_logs.
 * @arch-assumes Repository enforces TTL retention invariants.
 */
export async function runPrunerJob(repo: SiftRepository): Promise<PruneResult> {
  const settings = await repo.getSettings();
  const result = await repo.pruneExpiredData(
    new Date().toISOString(),
    settings.post_ttl_days,
    settings.seen_ttl_days,
  );
  if (result.posts_deleted > 0 || result.seen_items_deleted > 0) {
    console.log(
      `[pruner] deleted ${result.posts_deleted} posts and ${result.seen_items_deleted} seen items`,
    );
  }
  return result;
}
