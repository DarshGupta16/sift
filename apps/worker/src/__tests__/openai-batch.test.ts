import { describe, expect, test } from "bun:test";
import { isOpenAiBatchSupported } from "../jobs/openai-batch";

describe("isOpenAiBatchSupported", () => {
  test("accepts the official HTTPS API host", () => {
    expect(isOpenAiBatchSupported("https://api.openai.com/v1")).toBe(true);
  });

  test("rejects lookalike hosts, HTTP, and invalid URLs", () => {
    expect(isOpenAiBatchSupported("https://evil.openai.com/v1")).toBe(false);
    expect(isOpenAiBatchSupported("http://api.openai.com/v1")).toBe(false);
    expect(isOpenAiBatchSupported("not a URL")).toBe(false);
  });
});
