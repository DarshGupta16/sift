import { ingestPayloadSchema } from "@sift/core";
import { json } from "@sveltejs/kit";
import { getRepo } from "$lib/server/repo";
import type { RequestHandler } from "./$types";

/**
 * @arch-archetype gateway
 * @arch-summary Exposes the typed v2 ingestion seam (/api/ingest) for external sources such as the Chrome Shadowing Extension. Validates payloads with ingestPayloadSchema, upserts posts, and records seen_items tombstones.
 * @arch-assumes PocketBase repository enforces composite (source, external_id) uniqueness.
 */
export const POST: RequestHandler = async ({ request }) => {
  // @arch-flow-step [AWAIT] Parses JSON body and validates against ingestPayloadSchema; returns 400 on failure.
  const body = await request.json().catch(() => null);
  const parsed = ingestPayloadSchema.safeParse(body);
  if (!parsed.success) {
    return json(
      { error: "Invalid ingest payload", details: parsed.error.flatten() },
      { status: 400 },
    );
  }

  // @arch-flow-step [AWAIT] Upserts post record preserving existing scores and marks seen_items tombstone.
  const repo = await getRepo();
  const input = parsed.data;
  const nowIso = new Date().toISOString();

  const existing = await repo.getPostByExternalId(input.source, input.external_id);
  const post = await repo.upsertPost({
    source: input.source,
    external_id: input.external_id,
    url: input.url,
    author_handle: input.author_handle,
    author_name: input.author_name || input.author_handle,
    posted_at: input.posted_at || nowIso,
    harvested_at: existing?.harvested_at ?? nowIso,
    session_id: existing?.session_id ?? null,
    text: input.text,
    is_thread: input.is_thread ?? existing?.is_thread ?? false,
    thread_post_count: input.thread_post_count ?? existing?.thread_post_count ?? 1,
    is_promoted: input.is_promoted ?? existing?.is_promoted ?? false,
    quoted_text: input.quoted_text ?? existing?.quoted_text ?? null,
    external_urls: input.external_urls ?? existing?.external_urls ?? [],
    article_text: existing?.article_text ?? null,
    article_status: existing?.article_status ?? "none",
    score_status: existing?.score_status ?? "unscored",
    jev_model: existing?.jev_model ?? "",
    relevance: existing?.relevance ?? 0,
    substance_score: existing?.substance_score ?? 0,
    substance_confidence: existing?.substance_confidence ?? 0,
    substance_probs: existing?.substance_probs ?? null,
    is_thread_prob: existing?.is_thread_prob ?? 0,
    is_breaking_news: existing?.is_breaking_news ?? 0,
    is_actionable_upcoming: existing?.is_actionable_upcoming ?? 0,
    watchlist_matches: existing?.watchlist_matches ?? [],
    pinned: input.pinned === true ? true : (existing?.pinned ?? input.pinned ?? false),
    feedback:
      input.feedback && input.feedback !== "none"
        ? input.feedback
        : (existing?.feedback ?? input.feedback ?? "none"),
    user_note:
      input.user_note !== undefined && input.user_note !== null && input.user_note !== ""
        ? input.user_note
        : (existing?.user_note ?? input.user_note ?? null),
    feedback_audited: existing?.feedback_audited ?? false,
  });

  await repo.markSeen(input.source, input.external_id, nowIso);

  return json({ ok: true, id: post.id, post }, { status: existing ? 200 : 201 });
};
