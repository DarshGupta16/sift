import type { ParsedTweet } from "@sift/core";
import type { Page } from "playwright";

/**
 * @arch-archetype worker
 * @arch-summary Extracts up to 40 visible tweets from the Playwright DOM when GraphQL parsing fails or during sparse bootstrap scrapes. Deduplicates by external_id and returns ParsedTweet records.
 * @arch-assumes Page currently displays X timeline or profile DOM with article[data-testid="tweet"] elements.
 */
export async function extractTweetsFromDom(page: Page): Promise<ParsedTweet[]> {
  const rawItems = await page.evaluate(() => {
    const articles = Array.from(document.querySelectorAll('article[data-testid="tweet"]'));
    return articles.slice(0, 40).map((article) => {
      const textEl = article.querySelector('[data-testid="tweetText"]');
      const text = textEl?.textContent?.trim() ?? "";
      const timeEl = article.querySelector("time");
      const linkEl =
        timeEl?.closest('a[href*="/status/"]') ?? article.querySelector('a[href*="/status/"]');
      const href = linkEl?.getAttribute("href") ?? "";
      const statusMatch = href.match(/^\/([^/]+)\/status\/(\d+)/);
      const authorHandle = statusMatch?.[1] ?? "";
      const externalId = statusMatch?.[2] ?? "";
      const postedAt = timeEl?.getAttribute("datetime") ?? new Date().toISOString();
      const isPromoted = Array.from(article.querySelectorAll("span")).some(
        (span) => span.textContent?.trim() === "Ad",
      );
      return {
        externalId,
        authorHandle,
        text,
        postedAt,
        isPromoted,
      };
    });
  });

  const out: ParsedTweet[] = [];
  const seen = new Set<string>();
  for (const item of rawItems) {
    if (!item.externalId || !item.authorHandle || !item.text) continue;
    if (seen.has(item.externalId)) continue;
    seen.add(item.externalId);
    out.push({
      source: "x",
      external_id: item.externalId,
      url: `https://x.com/${item.authorHandle}/status/${item.externalId}`,
      author_handle: item.authorHandle,
      author_name: item.authorHandle,
      posted_at: item.postedAt,
      text: item.text,
      is_promoted: item.isPromoted,
      quoted_text: null,
      external_urls: [],
      has_self_thread_cue: false,
      conversation_id: null,
      in_reply_to_status_id: null,
    });
  }
  return out;
}
