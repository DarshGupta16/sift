import { describe, expect, test } from "bun:test";
import {
  getLocalDateString,
  getUtcRangeForLocalDate,
  isValidCalendarDate,
  normalizeMainFocus,
} from "../brief";

describe("brief date helpers", () => {
  test("validates real calendar dates and rejects impossible dates", () => {
    for (const date of ["2026-02-31", "2026-04-31", "2025-02-29", "2026-99-99"]) {
      expect(isValidCalendarDate(date)).toBe(false);
      expect(() => getUtcRangeForLocalDate(date, "UTC")).toThrow(
        `Invalid briefDate "${date}": expected a valid YYYY-MM-DD calendar date.`,
      );
    }
    expect(isValidCalendarDate("2024-02-29")).toBe(true);
    expect(() => getUtcRangeForLocalDate("2024-02-29", "UTC")).not.toThrow();
  });

  test("getLocalDateString formats date in IANA timezone and falls back on invalid timezone", () => {
    const instant = new Date("2026-12-20T20:00:00.000Z");
    expect(getLocalDateString(instant, "Asia/Kolkata")).toBe("2026-12-21");
    expect(getLocalDateString(instant, "UTC")).toBe("2026-12-20");
    expect(getLocalDateString(instant, "Invalid/Zone")).toBe("2026-12-20");
  });

  test("getUtcRangeForLocalDate computes exact local calendar day UTC bounds", () => {
    const range = getUtcRangeForLocalDate("2026-12-20", "Asia/Kolkata");
    expect(range.sinceIso).toBe("2026-12-19T18:30:00.000Z");
    expect(range.untilIso).toBe("2026-12-20T18:30:00.000Z");
  });
});

describe("brief main focus normalization", () => {
  test("drops unknown post_ids, deduplicates, and caps at 4", () => {
    const valid = new Set(["p1", "p2", "p3", "p4", "p5"]);
    const raw = [
      { post_id: "ghost", category: "News", reason: "Does not exist" },
      { post_id: "p1", category: "Deep Dive", reason: "First" },
      { post_id: "p1", category: "Duplicate", reason: "Should be dropped" },
      { post_id: "p2", category: "Watchlist", reason: "Second" },
      { post_id: "p3", category: "Breaking", reason: "Third" },
      { post_id: "p4", category: "News", reason: "Fourth" },
      { post_id: "p5", category: "Overflow", reason: "Fifth should be capped" },
    ];

    const normalized = normalizeMainFocus(raw, valid);
    expect(normalized).toHaveLength(4);
    expect(normalized.map((i) => i.post_id)).toEqual(["p1", "p2", "p3", "p4"]);
  });
});
