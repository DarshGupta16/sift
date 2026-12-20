import { UPCOMING_THRESHOLD } from "./constants";
import type { PostRecord, WatchlistMatch, WatchlistRuleRecord } from "./types";

/**
 * Generates a stable Jev question slug from a user's Watchlist rule intent.
 */
export function slugifyRuleIntent(intent: string): string {
  const base = intent
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 36);
  return base || "rule";
}

export interface EvaluatedWatchlistMatch extends WatchlistMatch {
  rule: WatchlistRuleRecord;
}

/**
 * Dynamically evaluates which Watchlist rules match a post using live rule settings.
 * Stored probabilities never freeze a `matched` boolean.
 */
export function evaluateWatchlistMatches(
  post: Pick<PostRecord, "watchlist_matches" | "is_actionable_upcoming">,
  rules: WatchlistRuleRecord[],
): EvaluatedWatchlistMatch[] {
  const ruleById = new Map(rules.map((r) => [r.id, r]));
  const ruleBySlug = new Map(rules.map((r) => [r.slug, r]));
  const matched: EvaluatedWatchlistMatch[] = [];

  for (const entry of post.watchlist_matches ?? []) {
    const rule = ruleById.get(entry.rule_id) ?? ruleBySlug.get(entry.slug);
    if (!rule || !rule.enabled) continue;
    if (entry.prob < rule.threshold) continue;
    if (rule.require_upcoming && post.is_actionable_upcoming < UPCOMING_THRESHOLD) continue;
    matched.push({ ...entry, rule });
  }

  return matched.sort((a, b) => b.prob - a.prob);
}
