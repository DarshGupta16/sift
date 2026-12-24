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

  test("fetchAndExtractArticle returns promptly when DNS resolution stalls", async () => {
    const result = await fetchAndExtractArticle("https://stalled.example.com/article", {
      timeoutMs: 50,
      resolveHost: () => new Promise<string[]>(() => {}),
    });
    expect(result).toBeNull();
  });

  test("fetchAndExtractArticle blocks SSRF URLs, private redirects, and oversized bodies", async () => {
    const publicDns = async () => ["93.184.216.34"];
    const neverFetch = (async () => {
      throw new Error("fetch must not be called for blocked URL");
    }) as unknown as typeof fetch;

    expect(
      await fetchAndExtractArticle("http://127.0.0.1:8090/api/health", { fetchImpl: neverFetch }),
    ).toBeNull();
    expect(
      await fetchAndExtractArticle("http://localhost:3000/settings", { fetchImpl: neverFetch }),
    ).toBeNull();
    expect(
      await fetchAndExtractArticle("http://app:8090/api/health", { fetchImpl: neverFetch }),
    ).toBeNull();
    expect(
      await fetchAndExtractArticle("file:///etc/passwd", { fetchImpl: neverFetch }),
    ).toBeNull();
    expect(
      await fetchAndExtractArticle("https://rebind.example.com/post", {
        fetchImpl: neverFetch,
        resolveHost: async () => ["10.0.0.5"],
      }),
    ).toBeNull();

    // Redirect pointing to link-local metadata must be rejected.
    let calls = 0;
    const redirectResult = await fetchAndExtractArticle("https://public.example.com/start", {
      resolveHost: publicDns,
      fetchImpl: (async () => {
        calls += 1;
        return new Response(null, {
          status: 302,
          headers: { location: "http://169.254.169.254/latest/meta-data/" },
        });
      }) as unknown as typeof fetch,
    });
    expect(redirectResult).toBeNull();
    expect(calls).toBe(1);

    // Chunked streaming response exceeding maxBytes must abort and return null.
    const hugeBody = `<html><body><p>${"a".repeat(2048)}</p></body></html>`;
    const oversizedResult = await fetchAndExtractArticle("https://public.example.com/huge", {
      resolveHost: publicDns,
      maxBytes: 256,
      fetchImpl: (async () =>
        new Response(hugeBody, {
          status: 200,
          headers: { "content-type": "text/html" },
        })) as unknown as typeof fetch,
    });
    expect(oversizedResult).toBeNull();
  });
});
