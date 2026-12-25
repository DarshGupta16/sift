import { describe, expect, test } from "bun:test";
import { resolveLwwPatch } from "../lww";

describe("resolveLwwPatch", () => {
  const old = "2024-01-01T00:00:00.000Z";
  const newer = "2024-01-02T00:00:00.000Z";
  test("skips older field timestamps", () => {
    expect(resolveLwwPatch({ x: newer }, { x: 1 }, old, newer).skippedFields).toEqual(["x"]);
  });
  test("applies newer timestamps", () => {
    expect(resolveLwwPatch({ x: old }, { x: 1 }, newer, newer).appliedPatch).toEqual({ x: 1 });
  });
  test("independent fields both survive", () => {
    expect(resolveLwwPatch({ x: newer }, { x: 1, y: 2 }, old, newer).appliedPatch).toEqual({ y: 2 });
  });
  test("missing client timestamp is authoritative server time", () => {
    expect(resolveLwwPatch({}, { x: 1 }, undefined, newer).nextFieldUpdatedAt.x).toBe(newer);
  });
  test("clamps excessive future skew", () => {
    expect(resolveLwwPatch({}, { x: 1 }, "2030-01-01T00:00:00Z", newer).nextFieldUpdatedAt.x).toBe(newer);
  });
});
