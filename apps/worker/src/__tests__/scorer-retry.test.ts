import { describe, expect, test } from "bun:test";
import { isTransientOutageError } from "../jobs/scorer-retry";

describe("scorer-retry outage detection", () => {
  test("does not false-positive on arbitrary '50' substrings", () => {
    expect(isTransientOutageError(new Error("Invalid payload at offset 50"))).toBe(false);
    expect(isTransientOutageError(new Error("Post ID 1250491 failed schema check"))).toBe(false);
    expect(isTransientOutageError(new Error("Port 5001 unreachable"))).toBe(false);
  });

  test("detects HTTP 429 and 5xx errors", () => {
    expect(isTransientOutageError(new Error("Jev returned HTTP 429"))).toBe(true);
    expect(isTransientOutageError(new Error("Upstream 503 Service Unavailable"))).toBe(true);
    expect(isTransientOutageError({ status: 502, message: "Bad gateway" })).toBe(true);
    expect(isTransientOutageError({ status: 429, message: "Too many requests" })).toBe(true);
    expect(isTransientOutageError({ status: 400, message: "Bad request" })).toBe(false);
  });
});
