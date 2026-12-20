import type { SiftRepository } from "@sift/core";
import { fetchAndExtractArticle } from "@sift/core/readability";

/**
 * Fetches `article_status === "pending"` external URLs via background HTTP +
 * `@mozilla/readability`. Never navigates Playwright off `x.com` (Invariant #4).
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

  for (const post of pending) {
    const firstUrl = post.external_urls[0];
    if (!firstUrl) {
      await repo.updatePost(post.id, { article_status: "none" });
      continue;
    }

    const result = await fetchAndExtractArticle(firstUrl);
    if (result?.text) {
      await repo.updatePost(post.id, {
        article_status: "ok",
        article_text: result.text,
      });
      ok += 1;
    } else {
      await repo.updatePost(post.id, {
        article_status: "failed",
      });
      failed += 1;
    }
  }

  return { ok, failed };
}
