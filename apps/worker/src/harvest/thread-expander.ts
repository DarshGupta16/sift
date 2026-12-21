import type { ParsedTweet } from "@sift/core";
import type { Page } from "playwright";
import { clickPauseMs, sleepMs } from "../kinematics";

/**
 * Clicks "Show more" if visible for the given tweet ID and returns expanded text.
 */
export async function expandShowMoreIfVisible(
  page: Page,
  tweetId: string,
  signal?: AbortSignal,
): Promise<string | null> {
  if (signal?.aborted) return null;
  try {
    const article = page
      .locator(`article[data-testid="tweet"]:has(a[href*="/status/${tweetId}"])`)
      .first();
    const showMore = article.locator('[data-testid="tweet-text-show-more-link"]').first();
    if (await showMore.isVisible({ timeout: 500 }).catch(() => false)) {
      await showMore.click({ timeout: 2000 }).catch(() => undefined);
      await sleepMs(450, signal);
      const expanded = await article
        .locator('[data-testid="tweetText"]')
        .first()
        .textContent()
        .catch(() => null);
      return expanded?.trim() || null;
    }
  } catch (err) {
    console.warn(
      `[thread-expander] expandShowMore failed for ${tweetId}: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
  return null;
}

/**
 * Walks consecutive self-reply tweets on the root status page matching `authorHandle`.
 * Returns concatenated text and post count.
 */
export async function collectSelfThread(
  page: Page,
  tweet: ParsedTweet,
  config: Parameters<typeof clickPauseMs>[0],
  signal?: AbortSignal,
): Promise<{ text: string; count: number }> {
  if (signal?.aborted) {
    return { text: tweet.text, count: 1 };
  }
  await page.goto(tweet.url, { waitUntil: "domcontentloaded", timeout: 25000 });
  await sleepMs(clickPauseMs(config), signal);
  if (signal?.aborted) {
    return { text: tweet.text, count: 1 };
  }

  const items = await page.evaluate((authorHandle: string) => {
    const articles = Array.from(document.querySelectorAll('article[data-testid="tweet"]'));
    const chain: string[] = [];
    for (const article of articles) {
      const link = article.querySelector('a[href*="/status/"]');
      const href = link?.getAttribute("href") ?? "";
      const match = href.match(/^\/([^/]+)\/status\//);
      const handle = match?.[1] ?? "";
      if (handle.toLowerCase() !== authorHandle.toLowerCase()) {
        if (chain.length > 0) break;
        continue;
      }
      const txt = article.querySelector('[data-testid="tweetText"]')?.textContent?.trim() ?? "";
      if (txt) chain.push(txt);
    }
    return chain;
  }, tweet.author_handle);

  if (items.length <= 1) {
    return { text: tweet.text, count: 1 };
  }
  return { text: items.join("\n\n"), count: items.length };
}
