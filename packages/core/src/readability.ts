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

function expandIpv6(ip: string): number[] | null {
  let addr = ip.toLowerCase();
  // Convert trailing dotted-quad IPv4 suffix (e.g., ::ffff:127.0.0.1) into two hextets.
  const lastColon = addr.lastIndexOf(":");
  if (lastColon >= 0 && addr.slice(lastColon + 1).includes(".")) {
    const v4 = addr.slice(lastColon + 1);
    if (isIP(v4) !== 4) return null;
    const octets = v4.split(".").map(Number);
    const high = ((octets[0] << 8) | octets[1]).toString(16);
    const low = ((octets[2] << 8) | octets[3]).toString(16);
    addr = `${addr.slice(0, lastColon)}:${high}:${low}`;
  }

  const parts = addr.split("::");
  if (parts.length > 2) return null;

  const left = parts[0] ? parts[0].split(":") : [];
  const right = parts.length === 2 && parts[1] ? parts[1].split(":") : [];
  const missing = parts.length === 2 ? 8 - (left.length + right.length) : 0;
  if (missing < 0 || (parts.length === 1 && left.length !== 8)) return null;

  const full = [...left, ...Array<string>(missing).fill("0"), ...right];
  if (full.length !== 8) return null;

  const hextets: number[] = [];
  for (const part of full) {
    const val = Number.parseInt(part, 16);
    if (Number.isNaN(val) || val < 0 || val > 0xffff) return null;
    hextets.push(val);
  }
  return hextets;
}

function hextetsToIpv4(h6: number, h7: number): string {
  return `${(h6 >> 8) & 0xff}.${h6 & 0xff}.${(h7 >> 8) & 0xff}.${h7 & 0xff}`;
}

function isPrivateIpv6(ip: string): boolean {
  const h = expandIpv6(ip);
  if (!h) return true;
  const [h0, h1, h2, h3, h4, h5, h6, h7] = h;
  const allFirst6Zero = h0 === 0 && h1 === 0 && h2 === 0 && h3 === 0 && h4 === 0 && h5 === 0;

  if (allFirst6Zero) return true; // ::/96 (includes ::, ::1, and IPv4-compatible)
  if (h0 === 0 && h1 === 0 && h2 === 0 && h3 === 0 && h4 === 0 && h5 === 0xffff) {
    return isPrivateIpv4(hextetsToIpv4(h6, h7)); // ::ffff:0:0/96
  }
  if (h0 === 0x0064 && h1 === 0xff9b && h2 === 0 && h3 === 0 && h4 === 0 && h5 === 0) {
    return true; // 64:ff9b::/96 NAT64
  }
  if ((h0 & 0xfe00) === 0xfc00) return true; // fc00::/7 unique local
  if ((h0 & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
  if ((h0 & 0xff00) === 0xff00) return true; // ff00::/8 multicast
  if (h0 === 0x2002) return true; // 2002::/16 6to4
  if (h0 === 0x2001 && h1 === 0x0db8) return true; // 2001:db8::/32 documentation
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

async function resolveHostWithTimeout(
  resolveHost: (hostname: string) => Promise<string[]>,
  hostname: string,
  signal: AbortSignal,
): Promise<string[]> {
  if (signal.aborted) return [];
  let onAbort: (() => void) | undefined;
  try {
    return await Promise.race([
      resolveHost(hostname),
      new Promise<string[]>((resolve) => {
        onAbort = () => resolve([]);
        signal.addEventListener("abort", onAbort, { once: true });
      }),
    ]);
  } finally {
    if (onAbort) signal.removeEventListener("abort", onAbort);
  }
}

async function validateArticleUrl(
  rawUrl: string,
  resolveHost: (hostname: string) => Promise<string[]>,
  signal: AbortSignal,
): Promise<URL | null> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
  if (isXDomain(parsed.toString())) return null;

  const hostname = parsed.hostname
    .toLowerCase()
    .replace(/^\[|\]$/g, "")
    .replace(/\.+$/, "");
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
    const addresses = await resolveHostWithTimeout(resolveHost, hostname, signal);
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
    let currentUrl = await validateArticleUrl(url, resolveHost, controller.signal);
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
        currentUrl = await validateArticleUrl(resolved, resolveHost, controller.signal);
        if (!currentUrl) return null;
        continue;
      }

      break;
    }

    if (!response || !response.ok) return null;
    if (
      response.url &&
      !(await validateArticleUrl(response.url, resolveHost, controller.signal))
    )
      return null;

    const contentType = response.headers.get("content-type")?.toLowerCase() ?? "";
    if (!contentType.includes("text/html") && !contentType.includes("application/xhtml+xml")) {
      return null;
    }

    const contentLength = Number(response.headers.get("content-length") ?? "0");
    if (Number.isFinite(contentLength) && contentLength > maxBytes) return null;

    const html = await readBodyWithinLimit(response, maxBytes);
    if (html === null) return null;

    return extractArticleFromHtml(html, response.url || currentUrl.toString());
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
