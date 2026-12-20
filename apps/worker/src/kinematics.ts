import type { KinematicsConfig } from "@sift/core";
import type { Page } from "playwright";

export type RngFn = () => number;

const MIN_RELEVANT_DWELL_MS = 1200;
const MAX_RELEVANT_DWELL_MS = 45000;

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
 * `base_wpm` ± `wpm_jitter_ratio` (default 238 WPM ± 26% per Brysbaert 2019).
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
  return Math.round(Math.min(MAX_RELEVANT_DWELL_MS, Math.max(MIN_RELEVANT_DWELL_MS, rawMs)));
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
 * Scrolls downward by one human-sized wheel step.
 */
export async function humanScrollDown(
  page: Page,
  config: KinematicsConfig,
  signal?: AbortSignal,
): Promise<boolean> {
  if (signal?.aborted) return false;
  const deltaY = scrollStepPx(config);
  await page.mouse.wheel(0, deltaY);
  return sleepMs(microScrollIntervalMs(config), signal);
}

/**
 * Dwells for `totalMs`, performing gentle micro-scrolls during longer reads.
 */
export async function readWithMicroScrolls(
  page: Page,
  totalMs: number,
  config: KinematicsConfig,
  signal?: AbortSignal,
): Promise<boolean> {
  let remaining = totalMs;
  while (remaining > 0) {
    if (signal?.aborted) return false;
    const chunk = Math.min(remaining, microScrollIntervalMs(config));
    const ok = await sleepMs(chunk, signal);
    if (!ok) return false;
    remaining -= chunk;
    if (remaining > 600) {
      await page.mouse.wheel(0, Math.round(scrollStepPx(config) * 0.45));
    }
  }
  return true;
}
