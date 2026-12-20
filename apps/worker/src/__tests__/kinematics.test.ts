import { describe, expect, test } from "bun:test";
import { DEFAULT_KINEMATICS_CONFIG } from "@sift/core";
import { computeDwellMs, countWords, lowAlignDwellMs, promotedWatchDwellMs } from "../kinematics";

describe("kinematics", () => {
  test("countWords handles empty, whitespace, and normal text", () => {
    expect(countWords("")).toBe(0);
    expect(countWords("   \n\t  ")).toBe(0);
    expect(countWords("one two   three\nfour")).toBe(4);
  });

  test("computeDwellMs stays within 238 WPM ± 26% bounds", () => {
    const words = 100;
    const minWpm =
      DEFAULT_KINEMATICS_CONFIG.base_wpm * (1 - DEFAULT_KINEMATICS_CONFIG.wpm_jitter_ratio);
    const maxWpm =
      DEFAULT_KINEMATICS_CONFIG.base_wpm * (1 + DEFAULT_KINEMATICS_CONFIG.wpm_jitter_ratio);
    const fast = computeDwellMs(words, DEFAULT_KINEMATICS_CONFIG, () => 1);
    const slow = computeDwellMs(words, DEFAULT_KINEMATICS_CONFIG, () => 0);

    expect(fast).toBe(Math.round((words / maxWpm) * 60_000));
    expect(slow).toBe(Math.round((words / minWpm) * 60_000));
    expect(fast).toBeLessThan(slow);
  });

  test("computeDwellMs clamps very short and very long posts", () => {
    expect(computeDwellMs(1, DEFAULT_KINEMATICS_CONFIG, () => 0.5)).toBe(1200);
    expect(computeDwellMs(5000, DEFAULT_KINEMATICS_CONFIG, () => 0.5)).toBe(45000);
  });

  test("lowAlignDwellMs stays within 300–700 ms", () => {
    expect(lowAlignDwellMs(DEFAULT_KINEMATICS_CONFIG, () => 0)).toBe(300);
    expect(lowAlignDwellMs(DEFAULT_KINEMATICS_CONFIG, () => 1)).toBe(700);
  });

  test("promotedWatchDwellMs never exceeds 7000 ms", () => {
    expect(promotedWatchDwellMs(DEFAULT_KINEMATICS_CONFIG, () => 1)).toBeLessThanOrEqual(7000);
  });
});
