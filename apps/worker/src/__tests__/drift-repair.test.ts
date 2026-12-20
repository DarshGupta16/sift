import { describe, expect, test } from "bun:test";
import { DEFAULT_PARSER_MAPPINGS, MemoryRepository } from "@sift/core";
import { attemptDriftRepair } from "../drift-repair";

const samplePayload = {
  data: {
    feed: {
      items: [
        {
          node: {
            rest_id: "123456",
            body: { text: "Deterministic validation works." },
            author: { screen_name: "sift_tester" },
          },
        },
      ],
    },
  },
};

const validPatchedMapping = {
  entries_path: "data.feed.items.*",
  tweet_path: "node",
  id_path: "rest_id",
  text_path: "body.text",
  author_handle_path: "author.screen_name",
};

const invalidMapping = {
  entries_path: "data.missing.*",
  tweet_path: "node",
  id_path: "rest_id",
  text_path: "body.text",
  author_handle_path: "author.screen_name",
};

describe("attemptDriftRepair", () => {
  test("promotes patched mapping when validation passes within 2 attempts", async () => {
    const repo = new MemoryRepository();
    const session = await repo.createSession({
      window_label: "manual",
      status: "running",
      feed_mode: "for_you",
      post_cap: 10,
      started_at: new Date().toISOString(),
      ended_at: null,
      posts_harvested: 0,
      posts_scored: 0,
      schema_drift_events: 0,
      error_message: "",
      drift_alert: false,
    });

    let calls = 0;
    const outcome = await attemptDriftRepair({
      endpoint: "HomeTimeline",
      payload: samplePayload,
      currentMapping: DEFAULT_PARSER_MAPPINGS.HomeTimeline,
      sessionId: session.id,
      repo,
      llmRepairFn: async () => {
        calls += 1;
        return calls === 1 ? invalidMapping : validPatchedMapping;
      },
    });

    expect(outcome.repaired).toBe(true);
    expect(outcome.attemptsUsed).toBe(2);
    expect(outcome.useDomFallback).toBe(false);
    expect(calls).toBe(2);

    const active = await repo.getActiveParserMapping("HomeTimeline");
    expect(active?.repair_source).toBe("llm_auto");
    expect(active?.mapping_json.entries_path).toBe("data.feed.items.*");
  });

  test("stops at strictly 2 attempts and sets drift_alert on repeated failure", async () => {
    const repo = new MemoryRepository();
    const session = await repo.createSession({
      window_label: "manual",
      status: "running",
      feed_mode: "for_you",
      post_cap: 10,
      started_at: new Date().toISOString(),
      ended_at: null,
      posts_harvested: 0,
      posts_scored: 0,
      schema_drift_events: 0,
      error_message: "",
      drift_alert: false,
    });

    let calls = 0;
    const outcome = await attemptDriftRepair({
      endpoint: "HomeTimeline",
      payload: samplePayload,
      currentMapping: DEFAULT_PARSER_MAPPINGS.HomeTimeline,
      sessionId: session.id,
      repo,
      llmRepairFn: async () => {
        calls += 1;
        return invalidMapping;
      },
    });

    expect(outcome.repaired).toBe(false);
    expect(outcome.attemptsUsed).toBe(2);
    expect(outcome.useDomFallback).toBe(true);
    expect(calls).toBe(2);

    const updated = await repo.getSession(session.id);
    expect(updated?.drift_alert).toBe(true);
    expect(updated?.schema_drift_events).toBe(1);
  });
});
