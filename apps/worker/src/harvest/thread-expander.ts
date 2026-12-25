import { isXDomain, type ParsedTweet } from "@sift/core";
import type { Page } from "playwright";
import { clickPauseMs, sleepMs } from "../kinematics";

/**
 * @arch-archetype worker
 * @arch-summary Clicks "Show more" on truncated tweets when visible and returns the expanded text. Returns null when aborted or when no Show-more link appears.
 * @arch-assumes Tweet article element matches data-testid="tweet" and status link href.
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
    const showMoreVisible = await showMore
      .waitFor({ state: "visible", timeout: 500 })
      .then(() => true)
      .catch(() => false);
    if (showMoreVisible) {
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
 * @arch-archetype worker
 * @arch-summary Navigates to the root status page and walks consecutive self-reply tweets matching authorHandle. Concatenates the thread chain into one text block and returns post count.
 * @arch-assumes Caller enforces single-browser lock and respects abort signal.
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
  if (!isXDomain(tweet.url)) {
    console.warn(`[thread-expander] refusing non-X URL navigation: ${tweet.url}`);
    return { text: tweet.text, count: 1 };
  }
  await page.goto(tweet.url, { waitUntil: "domcontentloaded", timeout: 25000 });
  await sleepMs(clickPauseMs(config), signal);
  if (signal?.aborted) {
    return { text: tweet.text, count: 1 };
  }

  const items = await page.evaluate(({ authorHandle, rootId }: { authorHandle: string; rootId: string }) => {
    const articles = Array.from(document.querySelectorAll('article[data-testid="tweet"]'));
    const chain: string[] = [];
    const rootPath = `/${authorHandle}/status/${rootId}`;
    const rootIndex = articles.findIndex((article) =>
      Array.from(article.querySelectorAll('a[href*="/status/"]')).some((a) => {
        const href = a.getAttribute("href") ?? "";
        return href.toLowerCase() === rootPath.toLowerCase();
      }),
    );
    if (rootIndex < 0) return chain;
    for (let index = rootIndex; index < articles.length; index++) {
      const article = articles[index];
      const link = article.querySelector('a[href*="/status/"]');
      const href = link?.getAttribute("href") ?? "";
      const match = href.match(/^\/([^/]+)\/status\/([^/?]+)/);
      const handle = match?.[1] ?? "";
      if (index > rootIndex) {
        const previousCell = articles[index - 1]?.parentElement?.parentElement;
        const currentCell = article.parentElement?.parentElement;
        const isDividerHeading = (cell: Element | null | undefined): boolean => {
          if (!cell) return false;
          const headingText = Array.from(cell.querySelectorAll('h2, h3, [role="heading"]'))
            .map((el) => el.textContent?.trim().toLowerCase() ?? "")
            .join(" ");
          return /discover more|show probable spam|more replies/.test(headingText);
        };
        if (
          handle.toLowerCase() !== authorHandle.toLowerCase() ||
          isDividerHeading(previousCell) ||
          isDividerHeading(currentCell) ||
          !match?.[2]
        ) break;
      } else if (handle.toLowerCase() !== authorHandle.toLowerCase() || match?.[2] !== rootId) {
        return [];
      }
      const txt = article.querySelector('[data-testid="tweetText"]')?.textContent?.trim() ?? "";
      if (txt) chain.push(txt);
    }
    return chain;
  }, { authorHandle: tweet.author_handle, rootId: tweet.external_id });

  if (items.length <= 1) {
    return { text: tweet.text, count: 1 };
  }
  return { text: items.join("\n\n"), count: items.length };
}
