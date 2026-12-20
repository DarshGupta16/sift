import { describe, expect, test } from "bun:test";
import { DEFAULT_MODEL_PRICING } from "../defaults";
import type { UsageLogRecord } from "../types";
import { buildUsageSummary, estimateCostUsd } from "../usage";

describe("usage analytics", () => {
  test("estimateCostUsd uses pricing map and returns 0 for unpriced models", () => {
    expect(estimateCostUsd("jev-latest", 1_000_000, 0, DEFAULT_MODEL_PRICING)).toBe(0.042);
    expect(estimateCostUsd("custom-local-model", 500_000, 100_000, DEFAULT_MODEL_PRICING)).toBe(0);
  });

  test("buildUsageSummary returns lifetime totals + only requested timeframe + unpriced_models", () => {
    const logs: UsageLogRecord[] = [
      {
        id: "u1",
        created: "2026-12-19T10:00:00.000Z",
        session_id: null,
        provider: "typesafe",
        model: "jev-latest",
        operation: "jev_post_score",
        input_tokens: 1000,
        output_tokens: 0,
        estimated_cost_usd: 0.000042,
      },
      {
        id: "u2",
        created: "2026-12-20T01:00:00.000Z",
        session_id: null,
        provider: "llm",
        model: "custom-model",
        operation: "llm_digest_synthesis",
        input_tokens: 500,
        output_tokens: 200,
        estimated_cost_usd: 0,
      },
    ];

    const summary = buildUsageSummary(logs, "daily", "UTC", DEFAULT_MODEL_PRICING);
    expect(summary.timeframe).toBe("daily");
    expect(summary.lifetime.total_tokens).toBe(1700);
    expect(summary.lifetime.calls).toBe(2);
    expect(summary.buckets.map((b) => b.bucket)).toEqual(["2026-12-19", "2026-12-20"]);
    expect(summary.unpriced_models).toEqual(["custom-model"]);
    expect(summary.by_operation).toHaveLength(2);
    expect(summary.by_model).toHaveLength(2);
  });
});
