import { resolve } from "node:path";
import * as readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import {
  DEFAULT_KINEMATICS_CONFIG,
  type SiftRepository,
  THREAD_RELEVANCE_FLOOR,
} from "@sift/core";
import type { Page } from "playwright";
import { BrowserManager } from "../src/browser";
import { expandShowMoreIfVisible } from "../src/harvest/thread-expander";
import {
  computeDwellMs,
  countWords,
  lowAlignDwellMs,
  sleepMs,
  smoothWheelScroll,
} from "../src/kinematics";

const PROFILE_DIR = resolve(import.meta.dir, "../.local-test-profile");
const POST_CAP = Number(process.env.POST_CAP ?? "25");
const HIGH_RELEVANCE_WORD_THRESHOLD = 12;

interface ViewportTweet {
  externalId: string;
  authorHandle: string;
  text: string;
  top: number;
  bottom: number;
  textTop: number;
  textBottom: number;
  height: number;
  viewportHeight: number;
  hasShowMore: boolean;
}

function createMockRepo(): SiftRepository {
  return {
    getSettings: async () => ({
      id: "mock-settings",
      feed_mode: "for_you",
      session_post_cap: POST_CAP,
      session_timeout_min: 15,
      x_auth_status: "unknown",
      kinematics: DEFAULT_KINEMATICS_CONFIG,
    }),
    updateSettings: async () => ({}) as never,
    getPostByExternalId: async () => null,
    upsertPost: async (data) => ({ id: data.external_id, ...data }) as never,
    createScore: async (data) =>
      ({ id: `score-${data.post}`, ...data }) as never,
    incrementSessionCounters: async () => {},
    getActiveParserMapping: async () => null,
    upsertParserMapping: async () => ({}) as never,
    createDriftEvent: async () => ({}) as never,
  } as unknown as SiftRepository;
}

function effectiveKinematicsForLength(
  kinematics: typeof DEFAULT_KINEMATICS_CONFIG,
  wordCount: number,
) {
  if (wordCount >= 160) {
    return { ...kinematics, base_wpm: Math.round(kinematics.base_wpm * 0.68) };
  }
  return kinematics;
}

function mockScoreByLength(text: string): {
  relevance: number;
  wordCount: number;
  reason: string;
} {
  const wordCount = countWords(text);
  const isLong = wordCount >= HIGH_RELEVANCE_WORD_THRESHOLD;
  const relevance = isLong ? 0.85 : 0.2;
  return {
    relevance,
    wordCount,
    reason: isLong
      ? `mock: long post (${wordCount} words >= ${HIGH_RELEVANCE_WORD_THRESHOLD})`
      : `mock: short post (${wordCount} words < ${HIGH_RELEVANCE_WORD_THRESHOLD})`,
  };
}

async function getVisibleTweetsInViewport(
  page: Page,
): Promise<ViewportTweet[]> {
  return page.evaluate(() => {
    const vh = window.innerHeight;
    const articles = Array.from(
      document.querySelectorAll('article[data-testid="tweet"]'),
    );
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
      const text = textEl?.textContent?.trim() ?? "";
      const textRect = textEl?.getBoundingClientRect() ?? rect;
      const hasShowMore = Boolean(
        article.querySelector('[data-testid="tweet-text-show-more-link"]'),
      );

      visible.push({
        externalId,
        authorHandle,
        text,
        top: Math.round(rect.top),
        bottom: Math.round(rect.bottom),
        textTop: Math.round(textRect.top),
        textBottom: Math.round(textRect.bottom),
        height: Math.round(rect.height),
        viewportHeight: vh,
        hasShowMore,
      });
    }

    return visible.sort((a, b) => a.top - b.top);
  });
}

async function promptForLogin(browser: BrowserManager): Promise<void> {
  const rl = readline.createInterface({ input, output });
  try {
    console.log(
      "\n[test-doomscroll] Not logged in to X. Opening login window...",
    );
    await browser.openLoginPage();
    await rl.question(
      "[test-doomscroll] Log in to X in the Chromium window, then press ENTER here to continue...",
    );
  } finally {
    rl.close();
  }
}

async function main(): Promise<void> {
  const repo = createMockRepo();
  const browser = new BrowserManager(PROFILE_DIR, repo);
  const kinematics = {
    ...DEFAULT_KINEMATICS_CONFIG,
    base_wpm: 400,
    wpm_jitter_ratio: 0.18,
  };

  const ac = new AbortController();
  process.on("SIGINT", () => {
    console.log("\n[test-doomscroll] Caught SIGINT, stopping...");
    ac.abort();
  });

  try {
    let auth = await browser.verifyAuthenticated();
    while (!auth.authenticated) {
      console.log(`[test-doomscroll] Auth check: ${auth.reason}`);
      await promptForLogin(browser);
      auth = await browser.verifyAuthenticated();
    }

    console.log(
      "[test-doomscroll] Authenticated! Starting viewport-driven doomscroll test (zero API calls)...",
    );
    const page = await browser.ensurePage();

    await page.goto("https://x.com/home", {
      waitUntil: "domcontentloaded",
      timeout: 30000,
    });
    await sleepMs(3000, ac.signal);

    const seenIds = new Set<string>();
    let processed = 0;
    let emptyRounds = 0;

    while (!ac.signal.aborted && processed < POST_CAP) {
      const visible = await getVisibleTweetsInViewport(page);
      const unread = visible.filter((t) => !seenIds.has(t.externalId));

      if (unread.length === 0) {
        emptyRounds += 1;
        console.log(
          `[viewport] 0 unread posts in view (${visible.length} total visible), scrolling down (${emptyRounds}/6)...`,
        );
        await smoothWheelScroll(page, 360, ac.signal);
        await sleepMs(900, ac.signal);
        if (emptyRounds >= 6) break;
        continue;
      }

      emptyRounds = 0;
      console.log(
        `\n[viewport] ${unread.length} unread / ${visible.length} visible posts in view`,
      );

      let tweet = unread[0];
      seenIds.add(tweet.externalId);
      processed += 1;

      let { relevance, wordCount, reason } = mockScoreByLength(tweet.text);

      // Bring post into the upper/middle portion of the viewport before reading
      const comfortableTop = Math.round(tweet.viewportHeight * 0.28);
      if (tweet.top > comfortableTop + 60) {
        const bringIntoViewPx = Math.min(
          tweet.top - Math.round(tweet.viewportHeight * 0.18),
          Math.round(tweet.viewportHeight * 0.65),
        );
        if (bringIntoViewPx > 40) {
          console.log(
            `  [position] scrolling ${bringIntoViewPx}px to bring @${tweet.authorHandle} into upper/mid view`,
          );
          await smoothWheelScroll(page, bringIntoViewPx, ac.signal);
          await sleepMs(350 + Math.round(Math.random() * 250), ac.signal);
          const repositioned = (await getVisibleTweetsInViewport(page)).find(
            (t) => t.externalId === tweet.externalId,
          );
          if (repositioned) tweet = repositioned;
        }
      }

      // Slower, reflective reading speed for longer posts
      const effectiveKinematics = effectiveKinematicsForLength(
        kinematics,
        wordCount,
      );

      let plannedDwellMs =
        relevance >= THREAD_RELEVANCE_FLOOR
          ? computeDwellMs(wordCount, effectiveKinematics)
          : lowAlignDwellMs(kinematics);

      console.log(
        `[${processed}/${POST_CAP}] @${tweet.authorHandle} (${wordCount}w, y=${tweet.top}..${tweet.bottom}, textBottom=${tweet.textBottom}/${tweet.viewportHeight}) -> relevance=${relevance} (${reason}) | plannedDwell=${plannedDwellMs}ms`,
      );
      console.log(`  [text] ${JSON.stringify(tweet.text)}`);

      if (relevance >= THREAD_RELEVANCE_FLOOR && tweet.hasShowMore) {
        const expanded = await expandShowMoreIfVisible(
          page,
          tweet.externalId,
          ac.signal,
        );
        if (expanded) {
          console.log("  [thread] Clicked 'Show more', pausing 1000ms...");
          await sleepMs(1000, ac.signal);
          const refreshed = (await getVisibleTweetsInViewport(page)).find(
            (t) => t.externalId === tweet.externalId,
          );
          if (refreshed) {
            tweet = refreshed;
            ({ relevance, wordCount, reason } = mockScoreByLength(tweet.text));
            const expandedKinematics = effectiveKinematicsForLength(
              kinematics,
              wordCount,
            );
            plannedDwellMs = computeDwellMs(wordCount, expandedKinematics);
            console.log(
              `  [expanded] ${wordCount}w -> updatedDwell=${plannedDwellMs}ms`,
            );
          }
        }
      }

      if (
        relevance >= THREAD_RELEVANCE_FLOOR &&
        tweet.textBottom > tweet.viewportHeight - 40
      ) {
        let remaining = plannedDwellMs;
        let current = tweet;
        while (
          !ac.signal.aborted &&
          (remaining > 0 || current.textBottom > current.viewportHeight - 40)
        ) {
          const pauseMs = Math.max(
            1200,
            Math.min(
              remaining > 0 ? remaining : 1800,
              2000 + Math.round(Math.random() * 1600),
            ),
          );
          console.log(
            `  [read] pausing ${pauseMs}ms on visible text (textBottom=${current.textBottom}/${current.viewportHeight})`,
          );
          await sleepMs(pauseMs, ac.signal);
          remaining = Math.max(0, remaining - pauseMs);

          if (
            current.textBottom <= current.viewportHeight - 40 &&
            remaining <= 400
          )
            break;

          const overflowPx = Math.max(
            0,
            current.textBottom - (current.viewportHeight - 80),
          );
          const step = Math.min(
            300,
            Math.max(150, overflowPx > 0 ? Math.min(overflowPx, 260) : 180),
          );
          console.log(
            `  [scroll] smoothWheelScroll(${step}px) to reveal remaining text`,
          );
          await smoothWheelScroll(page, step, ac.signal);

          const updated = (await getVisibleTweetsInViewport(page)).find(
            (t) => t.externalId === tweet.externalId,
          );
          if (!updated) break;
          current = updated;
        }
      } else {
        console.log(`  [read] pausing ${plannedDwellMs}ms`);
        await sleepMs(plannedDwellMs, ac.signal);
      }

      if (!page.url().includes("/home")) {
        console.log("  [nav] Navigating back to home timeline...");
        await page
          .goBack({ waitUntil: "domcontentloaded", timeout: 15000 })
          .catch(() => undefined);
        await sleepMs(800, ac.signal);
      }
    }

    console.log(`\n[test-doomscroll] Done. Processed ${processed} posts.`);
  } finally {
    await browser.close();
  }
}

void main();
