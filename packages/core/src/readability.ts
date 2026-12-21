import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { Readability } from "@mozilla/readability";
import { JSDOM } from "jsdom";
import { isXDomain } from "./parser";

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
  maxRedirects?: number;
  resolveHost?: (hostname: string) => Promise<string[]>;
}

const DEFAULT_TIMEOUT_MS = 10_000;
const DEFAULT_MAX_BYTES = 2 * 1024 * 1024;
const DEFAULT_MAX_REDIRECTS = 5;

const BLOCKED_HOSTNAMES = new Set(["localhost", "app", "worker", "pocketbase", "metadata"]);

function isPrivateIpv4(ip: string): boolean {
  const parts = ip.split(".").map(Number);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true; // link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  return a >= 224; // multicast / reserved
}

function isPrivateIpv6(ip: string): boolean {
  const lower = ip.toLowerCase();
  if (lower === "::" || lower === "::1") return true;
  // IPv4-mapped IPv6 address (e.g., ::ffff:127.0.0.1)
  if (lower.startsWith("::ffff:")) {
    const v4 = lower.slice(7);
    if (isIP(v4) === 4) return isPrivateIpv4(v4);
    return true;
  }
  const firstHextet = Number.parseInt(lower.split(":")[0] || "0", 16);
  if (Number.isNaN(firstHextet)) return true;
  if ((firstHextet & 0xfe00) === 0xfc00) return true; // fc00::/7 unique local
  if ((firstHextet & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
  if ((firstHextet & 0xff00) === 0xff00) return true; // ff00::/8 multicast
  return false;
}

function isBlockedIp(ip: string): boolean {
  const family = isIP(ip);
  if (family === 4) return isPrivateIpv4(ip);
  if (family === 6) return isPrivateIpv6(ip);
  return true;
}

async function defaultResolveHost(hostname: string): Promise<string[]> {
  const records = await lookup(hostname, { all: true });
  return records.map((r) => r.address);
}

async function validateArticleUrl(
  rawUrl: string,
  resolveHost: (hostname: string) => Promise<string[]>,
): Promise<URL | null> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
  if (isXDomain(parsed.toString())) return null;

  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!hostname) return null;
  if (
    BLOCKED_HOSTNAMES.has(hostname) ||
    hostname.endsWith(".local") ||
    hostname.endsWith(".internal") ||
    hostname.endsWith(".localhost")
  ) {
    return null;
  }

  // Block bare service names (e.g., Docker DNS names without a dot) unless it's an IP literal.
  const ipFamily = isIP(hostname);
  if (ipFamily > 0) {
    return isBlockedIp(hostname) ? null : parsed;
  }
  if (!hostname.includes(".")) return null;

  try {
    const addresses = await resolveHost(hostname);
    if (addresses.length === 0) return null;
    if (addresses.some((addr) => isBlockedIp(addr))) return null;
  } catch {
    return null;
  }

  return parsed;
}

async function readBodyWithinLimit(response: Response, maxBytes: number): Promise<string | null> {
  if (!response.body) {
    const text = await response.text();
    return Buffer.byteLength(text, "utf8") <= maxBytes ? text : null;
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => undefined);
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  return Buffer.concat(
    chunks.map((c) => Buffer.from(c.buffer, c.byteOffset, c.byteLength)),
  ).toString("utf8");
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
 * with SSRF validation, manual redirect re-validation, timeout, streaming size cap,
 * HTML content-type check, and X/Twitter domain skip.
 */
export async function fetchAndExtractArticle(
  url: string,
  options: FetchArticleOptions = {},
): Promise<ExtractedArticle | null> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
  const maxRedirects = options.maxRedirects ?? DEFAULT_MAX_REDIRECTS;
  const resolveHost = options.resolveHost ?? defaultResolveHost;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    let currentUrl = await validateArticleUrl(url, resolveHost);
    if (!currentUrl) return null;

    let response: Response | null = null;
    for (let hop = 0; hop <= maxRedirects; hop++) {
      response = await fetchImpl(currentUrl.toString(), {
        method: "GET",
        redirect: "manual",
        signal: controller.signal,
        headers: {
          Accept: "text/html,application/xhtml+xml",
          "User-Agent": "SiftReader/1.0 (+self-hosted)",
        },
      });

      if (response.status >= 300 && response.status < 400) {
        await response.body?.cancel().catch(() => undefined);
        const location = response.headers.get("location");
        if (!location || hop === maxRedirects) return null;
        const resolved = new URL(location, currentUrl).toString();
        currentUrl = await validateArticleUrl(resolved, resolveHost);
        if (!currentUrl) return null;
        continue;
      }

      break;
    }

    if (!response || !response.ok) return null;
    if (response.url && !(await validateArticleUrl(response.url, resolveHost))) return null;

    const contentType = response.headers.get("content-type")?.toLowerCase() ?? "";
    if (!contentType.includes("text/html") && !contentType.includes("application/xhtml+xml")) {
      return null;
    }

    const contentLength = Number(response.headers.get("content-length") ?? "0");
    if (contentLength > maxBytes) return null;

    const html = await readBodyWithinLimit(response, maxBytes);
    if (html === null) return null;

    return extractArticleFromHtml(html, response.url || currentUrl.toString());
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
