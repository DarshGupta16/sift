import type { KinematicsConfig } from "@sift/core";
import type { Page } from "playwright";

export type RngFn = () => number;

const MIN_RELEVANT_DWELL_MS = 1200;

export const MULTIPARAGRAPH_MIN_WORDS = 240;
export const HIGH_RELEVANCE_THRESHOLD = 0.9;
export const DECENT_RELEVANCE_THRESHOLD = 0.7;
export const HIGH_RELEVANCE_WPM_RATIO = 0.8;
export const DECENT_RELEVANCE_WPM_RATIO = 0.9;

function randomBetween(min: number, max: number, rng: RngFn): number {
  const low = Math.min(min, max);
  const high = Math.max(min, max);
  return low + (high - low) * rng();
}

/**
 * Counts whitespace-separated words in text.
 */
export function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

/**
 * Computes human-paced reading dwell duration in milliseconds grounded in
 * `base_wpm` ± `wpm_jitter_ratio`. No upper cap; `session_timeout_min` bounds runaway sessions.
 */
export function computeDwellMs(
  wordCount: number,
  config: KinematicsConfig,
  rng: RngFn = Math.random,
): number {
  const words = Math.max(1, wordCount);
  const jitterFactor = 1 + (rng() * 2 - 1) * config.wpm_jitter_ratio;
  const effectiveWpm = Math.max(60, config.base_wpm * jitterFactor);
  const rawMs = (words / effectiveWpm) * 60_000;
  return Math.round(Math.max(MIN_RELEVANT_DWELL_MS, rawMs));
}

/**
 * Counts non-empty paragraphs split on line breaks.
 */
export function countParagraphs(text: string): number {
  return text
    .split(/\n+/)
    .map((p) => p.trim())
    .filter((p) => p.length > 0).length;
}

/**
 * Adjusts reading kinematics based on Jev relevance score and post length/structure.
 * - relevance >= 0.90 && multi-paragraph (>= 2) && >= 240 words -> 0.80x base_wpm
 * - relevance >= 0.70 -> 0.90x base_wpm
 * - otherwise -> 1.0x base_wpm
 */
export function effectiveKinematicsForPost(
  config: KinematicsConfig,
  relevance: number,
  text: string,
): KinematicsConfig {
  const wordCount = countWords(text);
  const paragraphCount = countParagraphs(text);
  if (
    relevance >= HIGH_RELEVANCE_THRESHOLD &&
    paragraphCount >= 2 &&
    wordCount >= MULTIPARAGRAPH_MIN_WORDS
  ) {
    return { ...config, base_wpm: Math.round(config.base_wpm * HIGH_RELEVANCE_WPM_RATIO) };
  }
  if (relevance >= DECENT_RELEVANCE_THRESHOLD) {
    return { ...config, base_wpm: Math.round(config.base_wpm * DECENT_RELEVANCE_WPM_RATIO) };
  }
  return config;
}

/**
 * Brief eye-scan pause for low-alignment posts and non-matching ads (300–700 ms).
 */
export function lowAlignDwellMs(config: KinematicsConfig, rng: RngFn = Math.random): number {
  return Math.round(
    randomBetween(config.low_align_dwell_min_ms, config.low_align_dwell_max_ms, rng),
  );
}

/**
 * Capped dwell for promoted posts that matched a Watchlist rule (up to 7000 ms).
 */
export function promotedWatchDwellMs(config: KinematicsConfig, rng: RngFn = Math.random): number {
  const maxMs = Math.min(7000, config.promoted_watchlist_max_dwell_ms);
  const minMs = Math.min(1800, maxMs);
  return Math.round(randomBetween(minMs, maxMs, rng));
}

export function scrollStepPx(config: KinematicsConfig, rng: RngFn = Math.random): number {
  return Math.round(
    randomBetween(config.micro_scroll_step_min_px, config.micro_scroll_step_max_px, rng),
  );
}

export function microScrollIntervalMs(config: KinematicsConfig, rng: RngFn = Math.random): number {
  return Math.round(
    randomBetween(config.micro_scroll_pause_min_ms, config.micro_scroll_pause_max_ms, rng),
  );
}

export function clickPauseMs(config: KinematicsConfig, rng: RngFn = Math.random): number {
  return Math.round(
    randomBetween(config.low_align_dwell_min_ms, config.low_align_dwell_max_ms + 300, rng),
  );
}

/**
 * Abort-aware sleep helper returning false if aborted before completion.
 */
export async function sleepMs(ms: number, signal?: AbortSignal): Promise<boolean> {
  if (signal?.aborted) return false;
  if (ms <= 0) return true;

  return new Promise<boolean>((resolve) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve(true);
    }, ms);

    const onAbort = () => {
      clearTimeout(timer);
      resolve(false);
    };

    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/**
 * Scrolls `totalDeltaY` pixels using a cubic ease-in-out curve (`3t^2 - 2t^3`)
 * so velocity ramps up and down smoothly with bounded per-frame jitter.
 */
export async function smoothWheelScroll(
  page: Page,
  totalDeltaY: number,
  signal?: AbortSignal,
  rng: RngFn = Math.random,
): Promise<boolean> {
  if (signal?.aborted) return false;
  if (totalDeltaY === 0) return true;

  const steps = Math.max(8, Math.min(28, Math.round(Math.abs(totalDeltaY) / 10)));
  const baseFrameMs = randomBetween(13, 19, rng);
  let emitted = 0;

  for (let i = 1; i <= steps; i++) {
    if (signal?.aborted) return false;

    const t = i / steps;
    const eased = t * t * (3 - 2 * t);
    const target = Math.round(totalDeltaY * eased);
    let stepDelta = target - emitted;

    if (i < steps && stepDelta !== 0) {
      const jitter = 1 + (rng() * 2 - 1) * 0.12;
      stepDelta = Math.round(stepDelta * jitter);
    } else if (i === steps) {
      stepDelta = totalDeltaY - emitted;
    }

    if (stepDelta !== 0) {
      await page.mouse.wheel(0, stepDelta);
      emitted += stepDelta;
    }

    if (i < steps) {
      const frameMs = Math.max(8, Math.round(baseFrameMs * (1 + (rng() * 2 - 1) * 0.15)));
      const ok = await sleepMs(frameMs, signal);
      if (!ok) return false;
    }
  }

  return true;
}

/**
 * Scrolls downward by one human-sized, velocity-curved wheel step.
 */
export async function humanScrollDown(
  page: Page,
  config: KinematicsConfig,
  signal?: AbortSignal,
  rng: RngFn = Math.random,
): Promise<boolean> {
  if (signal?.aborted) return false;
  const deltaY = scrollStepPx(config, rng);
  const ok = await smoothWheelScroll(page, deltaY, signal, rng);
  if (!ok) return false;
  return sleepMs(microScrollIntervalMs(config, rng), signal);
}

/**
 * Dwells for `totalMs`, simulating human paragraph reading:
 * pause to read what is in view, then smoothly scroll to the next section.
 */
export async function readWithMicroScrolls(
  page: Page,
  totalMs: number,
  config: KinematicsConfig,
  signal?: AbortSignal,
  rng: RngFn = Math.random,
): Promise<boolean> {
  let remaining = totalMs;
  while (remaining > 0) {
    if (signal?.aborted) return false;
    const readPauseMs = Math.round(randomBetween(1400, 3200, rng));
    const chunk = Math.min(remaining, readPauseMs);
    const ok = await sleepMs(chunk, signal);
    if (!ok) return false;
    remaining -= chunk;
    if (remaining > 800) {
      const microOk = await smoothWheelScroll(
        page,
        Math.round(scrollStepPx(config, rng) * 0.55),
        signal,
        rng,
      );
      if (!microOk) return false;
    }
  }
  return true;
}
