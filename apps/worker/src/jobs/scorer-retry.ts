import type { SiftRepository } from "@sift/core";
import { resolveRuntimeClients } from "../credentials";

export const MAX_SCORER_RETRIES = 5;
const TRANSIENT_OUTAGE_PATTERN =
  /\b(?:HTTP\s*|status\s*[:=]?\s*)(?:429|5\d{2})\b|\b(?:rate.?limit|too many requests|service unavailable|bad gateway|gateway timeout)\b/i;
const attemptCounts = new Map<string, number>();

export function resetScorerRetryAttempts(): void {
  attemptCounts.clear();
}

export function isTransientOutageError(err: unknown): boolean {
  if (typeof err === "object" && err !== null && "status" in err) {
    const status = (err as { status?: unknown }).status;
    if (typeof status === "number" && (status === 429 || (status >= 500 && status <= 599))) {
      return true;
    }
  }
  const message = err instanceof Error ? err.message : String(err);
  return TRANSIENT_OUTAGE_PATTERN.test(message);
}

/**
 * @arch-archetype worker
 * @arch-summary Re-scores bounded batches of unscored posts via Jev without re-scraping x.com. Halts immediately on 429/5xx transient outages and marks posts failed after MAX_SCORER_RETRIES non-outage errors.
 * @arch-assumes Single worker process owns attemptCounts map; Jev client and active taste profile exist.
 */
export async function runScorerRetryJob(
  repo: SiftRepository,
  batchSize = 20,
  maxAttempts = MAX_SCORER_RETRIES,
): Promise<{ scored: number; failed: number; markedFailed: number }> {
  // @arch-flow-step [AWAIT] Fetches unscored post backlog, Jev client, active taste profile, and enabled Watchlist rules.
  const pending = await repo.listPosts({ score_status: "unscored", limit: batchSize });
  const pendingIds = new Set(pending.map((p) => p.id));
  for (const id of attemptCounts.keys()) {
    if (!pendingIds.has(id)) {
      attemptCounts.delete(id);
    }
  }
  if (pending.length === 0) {
    return { scored: 0, failed: 0, markedFailed: 0 };
  }

  const { jev } = await resolveRuntimeClients(repo);
  if (!jev) {
    return { scored: 0, failed: 0, markedFailed: 0 };
  }

  const profile = await repo.getActiveTasteProfile();
  if (!profile) {
    return { scored: 0, failed: 0, markedFailed: 0 };
  }

  const rules = await repo.listWatchlistRules(true);
  let scored = 0;
  let failed = 0;
  let markedFailed = 0;

  // @arch-flow-step [AWAIT] Scores each pending post via Jev; aborts batch on transient 429/5xx or increments retry counter.
  for (const post of pending) {
    try {
      const result = await jev.scorePost({
        post,
        scoutInstructions: profile.telegraphic_instructions,
        watchlistRules: rules,
        operation: "jev_post_score",
        sessionId: post.session_id,
      });

      await repo.updatePost(post.id, {
        score_status: "scored",
        jev_model: result.jev_model,
        relevance: result.relevance,
        substance_score: result.substance_score,
        substance_confidence: result.substance_confidence,
        substance_probs: result.substance_probs,
        is_thread_prob: result.is_thread_prob,
        is_breaking_news: result.is_breaking_news,
        is_actionable_upcoming: result.is_actionable_upcoming,
        watchlist_matches: result.watchlist_matches,
      });
      attemptCounts.delete(post.id);
      scored += 1;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.warn(`[scorer-retry] failed for post ${post.id}: ${message}`);
      failed += 1;

      if (isTransientOutageError(err)) {
        break;
      }

      const attempts = (attemptCounts.get(post.id) ?? 0) + 1;
      if (attempts >= maxAttempts) {
        await repo.updatePost(post.id, { score_status: "failed" });
        attemptCounts.delete(post.id);
        markedFailed += 1;
      } else {
        attemptCounts.set(post.id, attempts);
      }
    }
  }

  return { scored, failed, markedFailed };
}
