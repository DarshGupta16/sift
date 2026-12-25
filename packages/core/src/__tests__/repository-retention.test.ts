import { describe, expect, test } from "bun:test";
import { MemoryRepository } from "../memory-repository";
import type { PostRecord } from "../types";

function makePost(overrides: Partial<Omit<PostRecord, "id">>): Omit<PostRecord, "id"> {
  return {
    source: "x",
    external_id: "ext_1",
    url: "https://x.com/u/status/1",
    author_handle: "u",
    author_name: "U",
    posted_at: "2026-11-01T00:00:00.000Z",
    harvested_at: "2026-11-01T00:00:00.000Z",
    session_id: null,
    text: "Sample post",
    is_thread: false,
    thread_post_count: 1,
    is_promoted: false,
    quoted_text: null,
    external_urls: [],
    article_text: null,
    article_status: "none",
    score_status: "scored",
    jev_model: "jev-latest",
    relevance: 0.5,
    substance_score: 1,
    substance_confidence: 0.8,
    substance_probs: { "0": 0.1, "1": 0.8, "2": 0.1 },
    is_thread_prob: 0.1,
    is_breaking_news: 0.1,
    is_actionable_upcoming: 0.1,
    watchlist_matches: [],
    pinned: false,
    feedback: "none",
    user_note: null,
    feedback_audited: false,
    ...overrides,
  };
}

describe("MemoryRepository invariants", () => {
  test("upsert preserves user state and scored fields when incoming record is unscored", async () => {
    const repo = new MemoryRepository();
    const original = await repo.upsertPost(
      makePost({
        pinned: true,
        feedback: "down",
        user_note: "keep this",
        feedback_audited: true,
        score_status: "scored",
        jev_model: "jev-preserved",
        relevance: 0.91,
        substance_score: 2,
        substance_confidence: 0.95,
        substance_probs: { "0": 0.01, "1": 0.04, "2": 0.95 },
        is_thread_prob: 0.8,
        is_breaking_news: 0.9,
        is_actionable_upcoming: 0.7,
        watchlist_matches: [{ rule_id: "rule_1", slug: "keep", prob: 0.9 }],
      }),
    );
    const updated = await repo.upsertPost(
      makePost({
        pinned: false,
        feedback: "none",
        user_note: null,
        feedback_audited: false,
        harvested_at: "2026-11-02T00:00:00.000Z",
        score_status: "unscored",
        jev_model: "",
        relevance: 0,
        substance_score: 0,
        substance_confidence: 0,
        substance_probs: { "0": 0, "1": 0, "2": 0 },
        is_thread_prob: 0,
        is_breaking_news: 0,
        is_actionable_upcoming: 0,
        watchlist_matches: [],
      }),
    );
    expect(updated.id).toBe(original.id);
    expect(updated.pinned).toBe(true);
    expect(updated.feedback).toBe("down");
    expect(updated.user_note).toBe("keep this");
    expect(updated.feedback_audited).toBe(true);
    expect(updated.harvested_at).toBe(original.harvested_at);
    expect(updated.score_status).toBe("scored");
    expect(updated.jev_model).toBe("jev-preserved");
    expect(updated.relevance).toBe(0.91);
    expect(updated.substance_score).toBe(2);
    expect(updated.substance_confidence).toBe(0.95);
    expect(updated.substance_probs).toEqual({ "0": 0.01, "1": 0.04, "2": 0.95 });
    expect(updated.is_thread_prob).toBe(0.8);
    expect(updated.is_breaking_news).toBe(0.9);
    expect(updated.is_actionable_upcoming).toBe(0.7);
    expect(updated.watchlist_matches).toEqual([
      { rule_id: "rule_1", slug: "keep", prob: 0.9 },
    ]);
  });

  test("listPosts excludes posts at until_iso", async () => {
    const repo = new MemoryRepository();
    await repo.upsertPost(makePost({ external_id: "before", harvested_at: "2026-11-01T00:00:00.000Z" }));
    await repo.upsertPost(makePost({ external_id: "boundary", harvested_at: "2026-11-02T00:00:00.000Z" }));
    const posts = await repo.listPosts({ until_iso: "2026-11-02T00:00:00.000Z" });
    expect(posts.map((post) => post.external_id)).toEqual(["before"]);
  });

  test("searchPosts finds older posts across content and author fields without the feed limit", async () => {
    const repo = new MemoryRepository();
    for (let index = 0; index < 205; index += 1) {
      await repo.upsertPost(
        makePost({
          external_id: `post_${index}`,
          text: `Ordinary post ${index}`,
          harvested_at: new Date(Date.UTC(2026, 10, 1, 0, index)).toISOString(),
        }),
      );
    }
    const olderMatch = await repo.upsertPost(
      makePost({
        external_id: "older_match",
        text: "A long note about ocean currents",
        author_name: "Researcher",
        harvested_at: "2026-10-01T00:00:00.000Z",
      }),
    );
    const authorMatch = await repo.upsertPost(
      makePost({
        external_id: "author_match",
        text: "Unrelated post text",
        author_name: "Oceanographer",
        harvested_at: "2026-10-02T00:00:00.000Z",
      }),
    );

    const matches = await repo.searchPosts("OCEAN");
    expect(matches.map((post) => post.id)).toEqual([authorMatch.id, olderMatch.id]);
    expect(await repo.searchPosts("   ")).toEqual([]);
  });

  test("enforces single-browser lock on running sessions", async () => {
    const repo = new MemoryRepository();
    await repo.createSession({
      window_label: "morning",
      status: "running",
      feed_mode: "for_you",
      post_cap: 50,
      started_at: new Date().toISOString(),
      ended_at: null,
      posts_harvested: 0,
      posts_scored: 0,
      schema_drift_events: 0,
      error_message: "",
      drift_alert: false,
    });

    await expect(
      repo.createSession({
        window_label: "manual",
        status: "running",
        feed_mode: "for_you",
        post_cap: 20,
        started_at: new Date().toISOString(),
        ended_at: null,
        posts_harvested: 0,
        posts_scored: 0,
        schema_drift_events: 0,
        error_message: "",
        drift_alert: false,
      }),
    ).rejects.toThrow(/Single-browser lock/);

    const reconciled = await repo.reconcileStaleRunningSessions();
    expect(reconciled).toBe(1);
    expect(await repo.getRunningSession()).toBeNull();
  });

  test("enforces Retention Invariant #7 and never prunes usage_logs", async () => {
    const repo = new MemoryRepository();
    const oldDate = "2026-11-01T00:00:00.000Z";
    const nowDate = "2026-12-20T00:00:00.000Z";

    const deletable = await repo.upsertPost(makePost({ external_id: "1", harvested_at: oldDate }));
    const pinned = await repo.upsertPost(
      makePost({ external_id: "2", harvested_at: oldDate, pinned: true }),
    );
    const unauditedDown = await repo.upsertPost(
      makePost({
        external_id: "3",
        harvested_at: oldDate,
        feedback: "down",
        feedback_audited: false,
      }),
    );
    const auditedDown = await repo.upsertPost(
      makePost({
        external_id: "4",
        harvested_at: oldDate,
        feedback: "down",
        feedback_audited: true,
      }),
    );
    const unauditedNote = await repo.upsertPost(
      makePost({
        external_id: "5",
        harvested_at: oldDate,
        user_note: "Too noisy",
        feedback_audited: false,
      }),
    );

    await repo.markSeen("x", "old_seen", oldDate);
    await repo.markSeen("x", "fresh_seen", nowDate);
    await repo.recordUsage({
      session_id: null,
      provider: "typesafe",
      model: "jev-latest",
      operation: "jev_post_score",
      input_tokens: 100,
      output_tokens: 0,
      estimated_cost_usd: 0.0000042,
    });

    const result = await repo.pruneExpiredData(nowDate, 14, 30);
    expect(result.posts_deleted).toBe(2);
    expect(result.seen_items_deleted).toBe(1);

    expect(await repo.getPost(deletable.id)).toBeNull();
    expect(await repo.getPost(auditedDown.id)).toBeNull();
    expect(await repo.getPost(pinned.id)).not.toBeNull();
    expect(await repo.getPost(unauditedDown.id)).not.toBeNull();
    expect(await repo.getPost(unauditedNote.id)).not.toBeNull();
    expect(await repo.hasSeen("x", "old_seen")).toBe(false);
    expect(await repo.hasSeen("x", "fresh_seen")).toBe(true);
    expect(await repo.listUsageLogs()).toHaveLength(1);
  });

  test("enforces lock on updateSession, slug uniqueness, trimmed feedback, and nowIso check", async () => {
    const repo = new MemoryRepository();
    const s1 = await repo.createSession({
      window_label: "morning",
      status: "running",
      feed_mode: "for_you",
      post_cap: 20,
      started_at: "2026-12-20T01:00:00.000Z",
      ended_at: null,
      posts_harvested: 0,
      posts_scored: 0,
      schema_drift_events: 0,
      error_message: "",
      drift_alert: false,
    });
    const s2 = await repo.createSession({
      window_label: "manual",
      status: "failed",
      feed_mode: "for_you",
      post_cap: 20,
      started_at: "2026-12-20T02:00:00.000Z",
      ended_at: "2026-12-20T02:01:00.000Z",
      posts_harvested: 0,
      posts_scored: 0,
      schema_drift_events: 0,
      error_message: "boom",
      drift_alert: false,
    });

    await expect(repo.updateSession(s2.id, { status: "running" })).rejects.toThrow(
      /Single-browser lock/,
    );
    await repo.updateSession(s1.id, { status: "completed" });

    await repo.upsertPost(makePost({ external_id: "ws_note", user_note: "   " }));
    const realNote = await repo.upsertPost(
      makePost({ external_id: "real_note", user_note: "keep" }),
    );
    const unaudited = await repo.listUnauditedFeedbackPosts();
    expect(unaudited.map((p) => p.id)).toEqual([realNote.id]);

    const r1 = await repo.createWatchlistRule({
      slug: "alpha",
      user_intent: "Alpha",
      jev_instructions: "Find alpha.",
      criteria_true: "true",
      criteria_false: "false",
      threshold: 0.7,
      require_upcoming: false,
      enabled: true,
    });
    const r2 = await repo.createWatchlistRule({
      slug: "beta",
      user_intent: "Beta",
      jev_instructions: "Find beta.",
      criteria_true: "true",
      criteria_false: "false",
      threshold: 0.7,
      require_upcoming: false,
      enabled: true,
    });
    await expect(repo.updateWatchlistRule(r2.id, { slug: r1.slug })).rejects.toThrow(/Duplicate/);
    await expect(repo.pruneExpiredData("not-a-date", 14, 30)).rejects.toThrow(/Invalid nowIso/);
  });

  test("collections protect saved posts from TTL pruning and keep saved_note independent", async () => {
    const repo = new MemoryRepository();
    const oldDate = "2026-11-01T00:00:00.000Z";
    const nowDate = "2026-12-20T00:00:00.000Z";

    const saved = await repo.upsertPost(
      makePost({
        external_id: "saved_1",
        harvested_at: oldDate,
        pinned: false,
        saved_note: "**Great** architecture note",
        feedback_audited: true,
      }),
    );
    const unsaved = await repo.upsertPost(
      makePost({ external_id: "unsaved_1", harvested_at: oldDate, pinned: false }),
    );
    const colA = await repo.createCollection({
      name: "Architecture",
      description: "System design posts",
      color: "blue",
      icon: "bookmark",
    });
    const colB = await repo.createCollection({
      name: "To Read",
      description: "",
      color: "amber",
      icon: "book",
    });

    await repo.addPostToCollection(colA.id, saved.id);
    await repo.addPostToCollection(colB.id, saved.id);
    // Idempotent duplicate add
    await repo.addPostToCollection(colA.id, saved.id);

    expect((await repo.getCollection(colA.id))?.item_count).toBe(1);
    expect(await repo.getPostCollectionMap([saved.id, unsaved.id])).toEqual({
      [saved.id]: [colA.id, colB.id],
    });

    const result = await repo.pruneExpiredData(nowDate, 14, 30);
    expect(result.posts_deleted).toBe(1);
    expect(await repo.getPost(unsaved.id)).toBeNull();
    expect(await repo.getPost(saved.id)).not.toBeNull();

    // Upsert preserves saved_note
    const reharvested = await repo.upsertPost(
      makePost({ external_id: "saved_1", harvested_at: nowDate, saved_note: null }),
    );
    expect(reharvested.saved_note).toBe("**Great** architecture note");

    // Deleting a collection does not delete the post or its saved_note
    await repo.deleteCollection(colA.id);
    await repo.deleteCollection(colB.id);
    const stillThere = await repo.getPost(saved.id);
    expect(stillThere).not.toBeNull();
    expect(stillThere?.saved_note).toBe("**Great** architecture note");

    // saved_note alone does not make a post appear in unaudited feedback queue
    expect(await repo.listUnauditedFeedbackPosts()).toEqual([]);
  });
});
