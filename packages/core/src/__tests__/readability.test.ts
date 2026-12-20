import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { extractArticleFromHtml, fetchAndExtractArticle } from "../readability";

const sampleHtml = readFileSync(resolve(import.meta.dir, "fixtures/article.sample.html"), "utf8");

describe("readability", () => {
  test("extracts main article body and title from HTML fixture", () => {
    const article = extractArticleFromHtml(sampleHtml, "https://example.com/wal-mode");
    expect(article).not.toBeNull();
    expect(article?.title).toContain("SQLite WAL Mode");
    expect(article?.text).toContain("Write-Ahead Logging allows concurrent readers");
  });

  test("fetchAndExtractArticle skips x.com URLs and handles non-HTML responses", async () => {
    const xResult = await fetchAndExtractArticle("https://x.com/user/status/1");
    expect(xResult).toBeNull();

    const jsonResult = await fetchAndExtractArticle("https://example.com/data.json", {
      fetchImpl: (async () =>
        new Response('{"ok":true}', {
          status: 200,
          headers: { "content-type": "application/json" },
        })) as unknown as typeof fetch,
    });
    expect(jsonResult).toBeNull();

    const okResult = await fetchAndExtractArticle("https://example.com/wal", {
      fetchImpl: (async () =>
        new Response(sampleHtml, {
          status: 200,
          headers: { "content-type": "text/html; charset=utf-8" },
        })) as unknown as typeof fetch,
    });
    expect(okResult?.text).toContain("Checkpoints periodically merge WAL frames");
  });
});
