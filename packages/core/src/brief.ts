import { MAX_MAIN_FOCUS } from "./constants";
import type { MainFocusItem, PostRecord, WatchlistRuleRecord } from "./types";
import { evaluateWatchlistMatches } from "./watchlist";

/**
 * Selects high-signal candidate posts for Daily Brief synthesis from the day's corpus.
 */
export function selectBriefCandidates(
  posts: PostRecord[],
  rules: WatchlistRuleRecord[],
  maxCandidates = 40,
): PostRecord[] {
  const scored = posts.map((post) => {
    const matches = evaluateWatchlistMatches(post, rules);
    const watchlistBoost = matches.length > 0 ? 0.35 : 0;
    const breakingBoost = post.is_breaking_news >= 0.7 ? 0.25 : 0;
    const rank = post.relevance + watchlistBoost + breakingBoost;
    return { post, rank };
  });

  return scored
    .sort((a, b) => b.rank - a.rank)
    .slice(0, maxCandidates)
    .map((entry) => entry.post);
}

/**
 * Enforces Main Focus invariants:
 * - every `post_id` must exist in `validPostIds`
 * - deduplicated by `post_id`
 * - capped at `MAX_MAIN_FOCUS` (4)
 */
export function normalizeMainFocus(
  rawItems: MainFocusItem[],
  validPostIds: Set<string>,
  maxItems = MAX_MAIN_FOCUS,
): MainFocusItem[] {
  const seen = new Set<string>();
  const normalized: MainFocusItem[] = [];

  for (const item of rawItems) {
    if (!validPostIds.has(item.post_id)) continue;
    if (seen.has(item.post_id)) continue;
    seen.add(item.post_id);
    normalized.push({
      post_id: item.post_id,
      category: item.category.trim() || "Highlight",
      reason: item.reason.trim(),
    });
    if (normalized.length >= maxItems) break;
  }

  return normalized;
}
