import type { KinematicsConfig } from "@sift/core";
import type { Page } from "playwright";
import { computeDwellMs, countWords, sleepMs, smoothWheelScroll } from "../kinematics";

export interface ParagraphRect {
  text: string;
  wordCount: number;
  top: number;
  bottom: number;
}

export interface ViewportTweet {
  externalId: string;
  authorHandle: string;
  top: number;
  bottom: number;
  textTop: number;
  textBottom: number;
  height: number;
  viewportHeight: number;
  hasShowMore: boolean;
  paragraphs: ParagraphRect[];
}

const UPPER_READING_BAND_RATIO = 0.6;
const COMFORTABLE_TOP_RATIO = 0.28;
const TARGET_TOP_RATIO = 0.18;
const MAX_BRING_INTO_VIEW_RATIO = 0.65;

/**
 * Queries visible tweet articles in the current viewport along with their
 * bounding boxes and per-paragraph vertical geometry.
 */
export async function getVisibleTweetsInViewport(page: Page): Promise<ViewportTweet[]> {
  return page.evaluate(() => {
    const vh = window.innerHeight;
    const articles = Array.from(document.querySelectorAll('article[data-testid="tweet"]'));
    const visible: ViewportTweet[] = [];

    for (const article of articles) {
      const rect = article.getBoundingClientRect();
      if (rect.bottom <= 40 || rect.top >= vh - 40) continue;

      const linkEl = article.querySelector('a[href*="/status/"]');
      const href = linkEl?.getAttribute("href") ?? "";
      const statusMatch = href.match(/^\/([^/]+)\/status\/(\d+)/);
      const authorHandle = statusMatch?.[1] ?? "";
      const externalId = statusMatch?.[2] ?? "";
      if (!externalId || !authorHandle) continue;

      const textEl = article.querySelector('[data-testid="tweetText"]');
      const textRect = textEl?.getBoundingClientRect() ?? rect;
      const hasShowMore = Boolean(
        article.querySelector('[data-testid="tweet-text-show-more-link"]'),
      );

      const paragraphs: ParagraphRect[] = [];
      if (textEl) {
        const rawText = textEl.textContent?.trim() ?? "";
        const lines = rawText
          .split(/\n+/)
          .map((s) => s.trim())
          .filter((s) => s.length > 0);
        const totalWords = Math.max(
          1,
          lines.reduce((sum, l) => sum + l.split(/\s+/).length, 0),
        );
        const totalHeight = Math.max(1, textRect.height);

        let cursorTop = textRect.top;
        for (const line of lines) {
          const wc = line.split(/\s+/).length;
          const segHeight = Math.max(18, (wc / totalWords) * totalHeight);
          paragraphs.push({
            text: line,
            wordCount: wc,
            top: Math.round(cursorTop),
            bottom: Math.round(cursorTop + segHeight),
          });
          cursorTop += segHeight;
        }
      }

      visible.push({
        externalId,
        authorHandle,
        top: Math.round(rect.top),
        bottom: Math.round(rect.bottom),
        textTop: Math.round(textRect.top),
        textBottom: Math.round(textRect.bottom),
        height: Math.round(rect.height),
        viewportHeight: vh,
        hasShowMore,
        paragraphs,
      });
    }

    return visible.sort((a, b) => a.top - b.top);
  });
}

/**
 * Finds the current viewport geometry for a specific tweet ID.
 */
export async function findTweetInViewport(
  page: Page,
  externalId: string,
): Promise<ViewportTweet | null> {
  const visible = await getVisibleTweetsInViewport(page);
  return visible.find((t) => t.externalId === externalId) ?? null;
}

/**
 * Smoothly scrolls a tweet into the upper/middle viewport band (~18%–28% from top)
 * if it currently sits too low. Returns the refreshed tweet geometry.
 */
export async function bringTweetIntoView(
  page: Page,
  tweet: ViewportTweet,
  signal?: AbortSignal,
): Promise<ViewportTweet> {
  const comfortableTop = Math.round(tweet.viewportHeight * COMFORTABLE_TOP_RATIO);
  if (tweet.top <= comfortableTop + 60) {
    return tweet;
  }

  const bringIntoViewPx = Math.min(
    tweet.top - Math.round(tweet.viewportHeight * TARGET_TOP_RATIO),
    Math.round(tweet.viewportHeight * MAX_BRING_INTO_VIEW_RATIO),
  );
  if (bringIntoViewPx <= 40) {
    return tweet;
  }

  const ok = await smoothWheelScroll(page, bringIntoViewPx, signal);
  if (!ok) return tweet;

  await sleepMs(350 + Math.round(Math.random() * 250), signal);
  return (await findTweetInViewport(page, tweet.externalId)) ?? tweet;
}

const MAX_SINGLE_PARA_SCROLL_ITERS = 30;
const MAX_STALLED_SCROLLS = 2;

/**
 * Paragraph-aware reading loop. Keeps the currently read paragraph(s) inside
 * the upper 60% of the viewport, issuing controlled jittered micro-scrolls only
 * when the next paragraph drops below the 60% band.
 */
export async function readTweetInViewport(
  page: Page,
  externalId: string,
  text: string,
  config: KinematicsConfig,
  signal?: AbortSignal,
  waitIfPaused?: () => Promise<boolean>,
): Promise<boolean> {
  if (signal?.aborted) return false;
  if (waitIfPaused && !(await waitIfPaused())) return false;

  const initial = await findTweetInViewport(page, externalId);
  const totalWordCount = countWords(text);

  if (!initial || initial.paragraphs.length <= 1) {
    const dwellMs = computeDwellMs(totalWordCount, config);
    if (!initial || initial.textBottom <= initial.viewportHeight - 40) {
      return sleepMs(dwellMs, signal);
    }

    let remaining = dwellMs;
    let current = initial;
    let scrollIters = 0;
    let stalledScrolls = 0;
    while (!signal?.aborted && (remaining > 0 || current.textBottom > current.viewportHeight - 40)) {
      if (waitIfPaused && !(await waitIfPaused())) return false;
      const pauseMs = Math.max(
        1100,
        Math.min(remaining > 0 ? remaining : 1600, 1800 + Math.round(Math.random() * 1400)),
      );
      const ok = await sleepMs(pauseMs, signal);
      if (!ok) return false;
      remaining = Math.max(0, remaining - pauseMs);

      const bandLimit = Math.round(current.viewportHeight * UPPER_READING_BAND_RATIO);
      if (current.textBottom <= bandLimit && remaining <= 400) break;

      const overflowPx = Math.max(0, current.textBottom - bandLimit);
      if (overflowPx <= 20) {
        if (remaining <= 0) break;
        continue;
      }

      if (scrollIters >= MAX_SINGLE_PARA_SCROLL_ITERS || stalledScrolls >= MAX_STALLED_SCROLLS) {
        if (remaining <= 0) break;
        continue;
      }

      const prevTextBottom = current.textBottom;
      const jitter = 0.9 + Math.random() * 0.2;
      const step = Math.min(280, Math.max(90, Math.round(Math.min(overflowPx, 220) * jitter)));
      const scrollOk = await smoothWheelScroll(page, step, signal);
      if (!scrollOk) return false;
      scrollIters += 1;

      const updated = await findTweetInViewport(page, externalId);
      if (!updated) break;
      if (updated.textBottom >= prevTextBottom - 2) {
        stalledScrolls += 1;
      } else {
        stalledScrolls = 0;
      }
      current = updated;
    }
    return true;
  }

  let current = initial;
  const paragraphCount = current.paragraphs.length;
  const totalDwellMs = computeDwellMs(totalWordCount, config);
  const sumParaWords = Math.max(
    1,
    initial.paragraphs.reduce((sum, p) => sum + Math.max(1, p.wordCount), 0),
  );

  for (let i = 0; i < paragraphCount; i++) {
    if (signal?.aborted) return false;
    if (waitIfPaused && !(await waitIfPaused())) return false;

    const para = current.paragraphs[i] ?? initial.paragraphs[i];
    if (!para) continue;

    const bandLimit = Math.round(current.viewportHeight * UPPER_READING_BAND_RATIO);
    if (para.bottom > bandLimit && para.top > Math.round(current.viewportHeight * TARGET_TOP_RATIO)) {
      const desiredScroll = Math.max(
        60,
        para.top - Math.round(current.viewportHeight * (TARGET_TOP_RATIO + Math.random() * 0.08)),
      );
      const jitter = 0.9 + Math.random() * 0.2;
      const step = Math.min(300, Math.max(70, Math.round(desiredScroll * jitter)));
      const scrollOk = await smoothWheelScroll(page, step, signal);
      if (!scrollOk) return false;

      const updated = await findTweetInViewport(page, externalId);
      if (updated) current = updated;
    }

    const paraDwellMs = Math.max(
      250,
      Math.round(totalDwellMs * (Math.max(1, para.wordCount) / sumParaWords)),
    );
    const ok = await sleepMs(paraDwellMs, signal);
    if (!ok) return false;
  }

  return true;
}
