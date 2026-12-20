import { Readability } from "@mozilla/readability";
import { JSDOM } from "jsdom";

export interface ExtractedArticle {
  title: string;
  text: string;
  excerpt: string;
  byline: string | null;
}

export interface FetchArticleOptions {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  maxBytes?: number;
}

const DEFAULT_TIMEOUT_MS = 10_000;
const DEFAULT_MAX_BYTES = 2 * 1024 * 1024;

function isXDomain(urlStr: string): boolean {
  try {
    const host = new URL(urlStr).hostname.toLowerCase();
    return (
      host === "x.com" ||
      host === "twitter.com" ||
      host.endsWith(".x.com") ||
      host.endsWith(".twitter.com")
    );
  } catch {
    return true;
  }
}

/**
 * Pure HTML-to-article extractor using `jsdom` + `@mozilla/readability`.
 */
export function extractArticleFromHtml(html: string, url: string): ExtractedArticle | null {
  if (!html.trim()) return null;
  const dom = new JSDOM(html, { url });
  try {
    const reader = new Readability(dom.window.document);
    const article = reader.parse();
    if (!article || !article.textContent) return null;
    const text = article.textContent.replace(/\s+/g, " ").trim();
    if (text.length < 40) return null;
    return {
      title: (article.title ?? "").trim(),
      text,
      excerpt: (article.excerpt ?? "").trim(),
      byline: article.byline ? article.byline.trim() : null,
    };
  } finally {
    dom.window.close();
  }
}

/**
 * Fetches an external article URL via background HTTP (never via Playwright)
 * with timeout, 2MB size cap, HTML content-type check, and X/Twitter domain skip.
 */
export async function fetchAndExtractArticle(
  url: string,
  options: FetchArticleOptions = {},
): Promise<ExtractedArticle | null> {
  if (isXDomain(url)) return null;

  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetchImpl(url, {
      method: "GET",
      redirect: "follow",
      signal: controller.signal,
      headers: {
        Accept: "text/html,application/xhtml+xml",
        "User-Agent": "SiftReader/1.0 (+self-hosted)",
      },
    });

    if (!response.ok) return null;
    if (response.url && isXDomain(response.url)) return null;

    const contentType = response.headers.get("content-type")?.toLowerCase() ?? "";
    if (!contentType.includes("text/html") && !contentType.includes("application/xhtml+xml")) {
      return null;
    }

    const contentLength = Number(response.headers.get("content-length") ?? "0");
    if (contentLength > maxBytes) return null;

    const html = await response.text();
    if (Buffer.byteLength(html, "utf8") > maxBytes) return null;

    return extractArticleFromHtml(html, response.url || url);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
