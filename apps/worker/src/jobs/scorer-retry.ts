import type { SiftRepository } from "@sift/core";
import { resolveRuntimeClients } from "../credentials";

/**
 * Scores any backlog of `score_status === "unscored"` posts via Jev.
 * Uses a bounded batch per pass so transient outages recover cleanly
 * without re-scraping `x.com`.
 */
export async function runScorerRetryJob(
  repo: SiftRepository,
  batchSize = 20,
): Promise<{ scored: number; failed: number }> {
  const pending = await repo.listPosts({ score_status: "unscored", limit: batchSize });
  if (pending.length === 0) {
    return { scored: 0, failed: 0 };
  }

  const { jev } = await resolveRuntimeClients(repo);
  if (!jev) {
    return { scored: 0, failed: 0 };
  }

  const profile = await repo.getActiveTasteProfile();
  if (!profile) {
    return { scored: 0, failed: 0 };
  }

  const rules = await repo.listWatchlistRules(true);
  let scored = 0;
  let failed = 0;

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
      scored += 1;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.warn(`[scorer-retry] failed for post ${post.id}: ${message}`);
      failed += 1;
      if (message.includes("429") || message.includes("50")) {
        break;
      }
    }
  }

  return { scored, failed };
}
