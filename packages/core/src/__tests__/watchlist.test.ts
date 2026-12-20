import { describe, expect, test } from "bun:test";
import type { WatchlistRuleRecord } from "../types";
import { evaluateWatchlistMatches, slugifyRuleIntent } from "../watchlist";

describe("watchlist", () => {
  test("slugifyRuleIntent produces stable snake_case slugs", () => {
    expect(slugifyRuleIntent("AI Hackathons in Bengaluru!")).toBe("ai_hackathons_in_bengaluru");
  });

  test("evaluateWatchlistMatches recalculates dynamically with threshold and require_upcoming", () => {
    const rule: WatchlistRuleRecord = {
      id: "w1",
      slug: "hackathons",
      user_intent: "AI hackathons",
      jev_instructions: "Announces AI hackathon",
      criteria_true: "Yes",
      criteria_false: "No",
      threshold: 0.7,
      require_upcoming: true,
      enabled: true,
    };

    const post = {
      watchlist_matches: [{ rule_id: "w1", slug: "hackathons", prob: 0.75 }],
      is_actionable_upcoming: 0.5,
    };

    // Blocked by require_upcoming (0.5 < 0.6)
    expect(evaluateWatchlistMatches(post, [rule])).toHaveLength(0);

    // Passes when require_upcoming is toggled off retroactively
    expect(evaluateWatchlistMatches(post, [{ ...rule, require_upcoming: false }])).toHaveLength(1);

    // Blocked when threshold raised above stored prob
    expect(
      evaluateWatchlistMatches(post, [{ ...rule, require_upcoming: false, threshold: 0.85 }]),
    ).toHaveLength(0);

    // Blocked when disabled
    expect(
      evaluateWatchlistMatches(post, [{ ...rule, require_upcoming: false, enabled: false }]),
    ).toHaveLength(0);
  });
});
