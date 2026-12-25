export function escapeFilterValue(value: string): string {
  return value.replace(/[\u0000-\u001f\u007f]/g, " ").replaceAll("\\", "\\\\").replaceAll('"', '\\"');
}

export function isNotFoundError(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    "status" in err &&
    (err as { status?: number }).status === 404
  );
}

export function isUniqueConstraintError(err: unknown): boolean {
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

import type { PostRecord } from "../types";

export function mergeExistingPostForUpsert(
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
