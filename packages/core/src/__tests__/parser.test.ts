import { describe, expect, test } from "bun:test";
import { DEFAULT_PARSER_MAPPINGS } from "../default-mappings";
import { parseGraphqlPayload, redactPayloadSample, validateMappingAgainstSample } from "../parser";
import homeFixture from "./fixtures/home-timeline.sample.json";
import detailFixture from "./fixtures/tweet-detail.sample.json";

describe("parser", () => {
  test("extracts HomeTimeline note_tweet, promotedMetadata, quotes, and external URLs", () => {
    const result = parseGraphqlPayload(homeFixture, DEFAULT_PARSER_MAPPINGS.HomeTimeline);
    expect(result.tweets).toHaveLength(2);

    const first = result.tweets[0];
    expect(first.external_id).toBe("1001");
    expect(first.text).toBe("Full long-form note tweet with benchmarks and memory layout details.");
    expect(first.quoted_text).toBe("Quoted original benchmark claim.");
    expect(first.has_self_thread_cue).toBe(true);
    expect(first.is_promoted).toBe(false);
    expect(first.external_urls).toEqual(["https://example.com/benchmarks"]);

    const second = result.tweets[1];
    expect(second.external_id).toBe("1002");
    expect(second.is_promoted).toBe(true);
    expect(second.author_handle).toBe("hackathon_org");
    expect(second.external_urls).toEqual(["https://hackathon.example/apply"]);
  });

  test("extracts TweetDetail nested conversation thread entries", () => {
    const result = parseGraphqlPayload(detailFixture, DEFAULT_PARSER_MAPPINGS.TweetDetail);
    expect(result.tweets).toHaveLength(2);
    expect(result.tweets[0].external_id).toBe("2001");
    expect(result.tweets[1].external_id).toBe("2002");
    expect(result.tweets[1].in_reply_to_status_id).toBe("2001");
  });

  test("validateMappingAgainstSample detects drift on broken entries_path", () => {
    const ok = validateMappingAgainstSample(homeFixture, DEFAULT_PARSER_MAPPINGS.HomeTimeline);
    expect(ok.valid).toBe(true);
    expect(ok.extractedCount).toBe(2);

    const broken = validateMappingAgainstSample(homeFixture, {
      ...DEFAULT_PARSER_MAPPINGS.HomeTimeline,
      entries_path: "data.moved_root.entries.*",
    });
    expect(broken.valid).toBe(false);
    expect(broken.errors.length).toBeGreaterThan(0);
  });

  test("redactPayloadSample caps output size and truncates long strings", () => {
    const sample = redactPayloadSample({ data: { long: "x".repeat(500) } }, 2048);
    expect(Buffer.byteLength(sample, "utf8")).toBeLessThanOrEqual(2048);
    expect(sample).not.toContain("x".repeat(100));
  });
});
