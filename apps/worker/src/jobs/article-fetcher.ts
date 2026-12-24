import { isXDomain, type SiftRepository } from "@sift/core";
import { fetchAndExtractArticle } from "@sift/core/readability";

const MAX_EXTERNAL_URLS_PER_POST = 3;

/**
 * @arch-archetype worker
 * @arch-summary Fetches pending external article URLs via background HTTP and @mozilla/readability without navigating Playwright off x.com. Tries up to 3 non-X URLs per post before marking article_status failed.
 * @arch-assumes Posts with article_status pending have external_urls populated.
 */
export async function runArticleFetcherJob(
  repo: SiftRepository,
  batchSize = 10,
): Promise<{ ok: number; failed: number }> {
  const pending = await repo.listPosts({ article_status: "pending", limit: batchSize });
  if (pending.length === 0) {
    return { ok: 0, failed: 0 };
  }

  let ok = 0;
  let failed = 0;
  const deadlineMs = Date.now() + 60_000;

  for (const post of pending) {
    if (Date.now() >= deadlineMs) break;
    try {
      const candidates = post.external_urls
        .filter((url) => url && !isXDomain(url))
        .slice(0, MAX_EXTERNAL_URLS_PER_POST);

      if (candidates.length === 0) {
        await repo.updatePost(post.id, { article_status: "none" });
        continue;
      }

      let extractedText: string | null = null;
      for (const candidateUrl of candidates) {
        if (Date.now() >= deadlineMs) break;
        const result = await fetchAndExtractArticle(candidateUrl);
        if (result?.text) {
          extractedText = result.text;
          break;
        }
      }

      if (extractedText) {
        await repo.updatePost(post.id, {
          article_status: "ok",
          article_text: extractedText,
        });
        ok += 1;
      } else {
        await repo.updatePost(post.id, {
          article_status: "failed",
        });
        failed += 1;
      }
    } catch (err) {
      console.warn(
        `[article-fetcher] error fetching article for post ${post.id}: ${err instanceof Error ? err.message : String(err)}`,
      );
      await repo.updatePost(post.id, {
        article_status: "failed",
      });
      failed += 1;
    }
  }

  return { ok, failed };
}
