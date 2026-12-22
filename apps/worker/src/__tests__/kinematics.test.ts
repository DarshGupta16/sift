import { describe, expect, test } from "bun:test";
import { DEFAULT_KINEMATICS_CONFIG } from "@sift/core";
import {
  computeDwellMs,
  countParagraphs,
  countWords,
  effectiveKinematicsForPost,
  lowAlignDwellMs,
  promotedWatchDwellMs,
} from "../kinematics";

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

  test("computeDwellMs floors very short posts and has no upper cap", () => {
    expect(computeDwellMs(1, DEFAULT_KINEMATICS_CONFIG, () => 0.5)).toBe(1200);
    expect(computeDwellMs(5000, DEFAULT_KINEMATICS_CONFIG, () => 0.5)).toBe(
      Math.round((5000 / DEFAULT_KINEMATICS_CONFIG.base_wpm) * 60_000),
    );
  });

  test("countParagraphs counts non-empty paragraphs split on newlines", () => {
    expect(countParagraphs("")).toBe(0);
    expect(countParagraphs("single line")).toBe(1);
    expect(countParagraphs("para one\n\npara two\n  \npara three")).toBe(3);
  });

  test("effectiveKinematicsForPost scales WPM by relevance and multi-paragraph word count", () => {
    const shortText = "word ".repeat(20).trim();
    const longSinglePara = "word ".repeat(260).trim();
    const longMultiPara = `${"word ".repeat(120).trim()}\n\n${"word ".repeat(130).trim()}`;

    expect(effectiveKinematicsForPost(DEFAULT_KINEMATICS_CONFIG, 0.5, shortText).base_wpm).toBe(400);
    expect(effectiveKinematicsForPost(DEFAULT_KINEMATICS_CONFIG, 0.7, shortText).base_wpm).toBe(360);
    expect(
      effectiveKinematicsForPost(DEFAULT_KINEMATICS_CONFIG, 0.92, longSinglePara).base_wpm,
    ).toBe(360);
    expect(
      effectiveKinematicsForPost(DEFAULT_KINEMATICS_CONFIG, 0.92, longMultiPara).base_wpm,
    ).toBe(320);
  });

  test("lowAlignDwellMs stays within 300–700 ms", () => {
    expect(lowAlignDwellMs(DEFAULT_KINEMATICS_CONFIG, () => 0)).toBe(300);
    expect(lowAlignDwellMs(DEFAULT_KINEMATICS_CONFIG, () => 1)).toBe(700);
  });

  test("promotedWatchDwellMs never exceeds 7000 ms", () => {
    expect(promotedWatchDwellMs(DEFAULT_KINEMATICS_CONFIG, () => 1)).toBeLessThanOrEqual(7000);
  });
});
