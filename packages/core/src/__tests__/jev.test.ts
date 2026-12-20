import { describe, expect, test } from "bun:test";
import { DEFAULT_MODEL_PRICING } from "../defaults";
import { buildJevTextPayload, JevScorer } from "../jev";
import { MemoryRepository } from "../memory-repository";

describe("jev scorer", () => {
  test("buildJevTextPayload sends strictly text-only fields", () => {
    const payload = buildJevTextPayload({
      author_handle: "alice",
      author_name: "Alice",
      is_promoted: false,
      is_thread: true,
      text: "Deep dive on allocators",
      quoted_text: "Original thread",
      article_text: "Article body",
    });
    expect(Object.keys(payload)).not.toContain("image_url");
    expect(Object.keys(payload)).not.toContain("video_url");
    expect(payload.text).toBe("Deep dive on allocators");
  });

  test("scores 5 fixed questions plus enabled watchlist rules and logs usage", async () => {
    const repo = new MemoryRepository();
    const rule = await repo.createWatchlistRule({
      slug: "ai_hackathons",
      user_intent: "AI hackathons with open registration",
      jev_instructions: "The post announces an open AI hackathon.",
      criteria_true: "Open hackathon registration",
      criteria_false: "Past recap or unrelated post",
      threshold: 0.7,
      require_upcoming: true,
      enabled: true,
    });
    await repo.createWatchlistRule({
      slug: "disabled_rule",
      user_intent: "Should not be queried",
      jev_instructions: "Ignore.",
      criteria_true: "Yes",
      criteria_false: "No",
      threshold: 0.7,
      require_upcoming: false,
      enabled: false,
    });

    let capturedKeys: string[] = [];
    const scorer = new JevScorer({
      apiKey: "test-key",
      model: "jev-latest",
      repo,
      pricing: DEFAULT_MODEL_PRICING,
      transport: async (input) => {
        capturedKeys = Object.keys(input.questions);
        return {
          model: "jev-latest",
          answers: {
            relevance: { type: "noul", noul: 0.88 },
            substance: {
              type: "score",
              score: 1.7,
              confidence: 0.9,
              probabilities: { "0": 0.05, "1": 0.2, "2": 0.75 },
            },
            is_thread: { type: "noul", noul: 0.72 },
            is_breaking_news: { type: "noul", noul: 0.1 },
            is_actionable_upcoming: { type: "noul", noul: 0.85 },
            watch_ai_hackathons: { type: "noul", noul: 0.91 },
          },
          usage: { input_tokens: 1000, output_tokens: 0 },
        };
      },
    });

    const result = await scorer.scorePost({
      post: {
        author_handle: "dev",
        author_name: "Dev",
        is_promoted: true,
        is_thread: false,
        text: "Join the AI hackathon this weekend!",
        quoted_text: null,
        article_text: null,
      },
      scoutInstructions: "The post announces technical events.",
      watchlistRules: [rule],
    });

    expect(capturedKeys).toContain("watch_ai_hackathons");
    expect(capturedKeys).not.toContain("watch_disabled_rule");
    expect(result.relevance).toBe(0.88);
    expect(result.substance_score).toBe(1.7);
    expect(result.watchlist_matches).toEqual([
      { rule_id: rule.id, slug: "ai_hackathons", prob: 0.91 },
    ]);

    const logs = await repo.listUsageLogs();
    expect(logs).toHaveLength(1);
    expect(logs[0].operation).toBe("jev_post_score");
    expect(logs[0].estimated_cost_usd).toBeCloseTo(0.000042, 8);
  });
});
