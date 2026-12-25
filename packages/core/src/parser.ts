import { MAX_REDACTED_SAMPLE_BYTES } from "./constants";
import type { ParsedTweet, ParserMappingJson } from "./types";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Pure declarative dot-path extractor supporting array wildcard `*`.
 * Example: `data.home.instructions.*.entries.*`
 */
export function extractPathValues(root: unknown, path: string | undefined): unknown[] {
  if (!path) return [];
  const segments = path.split(".").filter(Boolean);
  let current: unknown[] = [root];

  for (const segment of segments) {
    const next: unknown[] = [];
    for (const item of current) {
      if (segment === "*") {
        if (Array.isArray(item)) {
          next.push(...item);
        }
        continue;
      }
      if (isRecord(item) && Object.hasOwn(item, segment)) {
        next.push(item[segment]);
      }
    }
    current = next;
    if (current.length === 0) break;
  }

  return current;
}

function firstString(root: unknown, path: string | undefined): string {
  const values = extractPathValues(root, path);
  for (const v of values) {
    if (typeof v === "string" && v.trim().length > 0) {
      return v.trim();
    }
  }
  return "";
}

function extractStringArray(root: unknown, path: string | undefined): string[] {
  const values = extractPathValues(root, path);
  const out: string[] = [];
  for (const v of values) {
    if (typeof v === "string" && v.trim().length > 0) {
      out.push(v.trim());
    }
  }
  return [...new Set(out)];
}

/**
 * Unwraps X's `TweetWithVisibilityResults` wrapper if present.
 */
function unwrapTweet(raw: unknown): Record<string, unknown> | null {
  if (!isRecord(raw)) return null;
  if (raw.__typename === "TweetWithVisibilityResults" && isRecord(raw.tweet)) {
    return raw.tweet;
  }
  if (isRecord(raw.tweet) && !raw.rest_id) {
    return raw.tweet;
  }
  return raw;
}

function normalizePostedAt(raw: string): string {
  if (!raw) return new Date().toISOString();
  const parsed = Date.parse(raw);
  if (Number.isNaN(parsed)) return new Date().toISOString();
  return new Date(parsed).toISOString();
}

export function isXDomain(urlStr: string): boolean {
  try {
    const host = new URL(urlStr).hostname.toLowerCase();
    return (
      host === "x.com" ||
      host === "twitter.com" ||
      host.endsWith(".x.com") ||
      host.endsWith(".twitter.com")
    );
  } catch {
    return false;
  }
}

export interface ParseResult {
  tweets: ParsedTweet[];
  entryCount: number;
  skippedCount: number;
}

/**
 * @arch-archetype service
 * @arch-summary Parses intercepted X GraphQL JSON payloads using declarative ParserMappingJson path expressions without executing dynamic code. Deduplicates extracted tweets by external_id and strips X-domain URLs from external_urls.
 * @arch-assumes ParserMappingJson paths follow dot/wildcard notation supported by extractPathValues.
 */
export function parseGraphqlPayload(payload: unknown, mapping: ParserMappingJson): ParseResult {
  // @arch-flow-step Extracts top-level timeline entries from payload using mapping.entries_path.
  const entries = extractPathValues(payload, mapping.entries_path);
  const tweets: ParsedTweet[] = [];
  const seenIds = new Set<string>();
  let skippedCount = 0;

  // @arch-flow-step Unwraps each entry (supporting TweetDetail nested items), deduplicates by ID, and maps fields into ParsedTweet.
  for (const entry of entries) {
    const tweetCandidates = extractPathValues(entry, mapping.tweet_path);
    // Also support TweetDetail `content.items.*.item.itemContent.tweet_results.result`
    if (tweetCandidates.length === 0 && isRecord(entry)) {
      const nested = extractPathValues(
        entry,
        `content.items.*.item.${mapping.tweet_path.replace(/^content\./, "")}`,
      );
      tweetCandidates.push(...nested);
    }

    if (tweetCandidates.length === 0) {
      skippedCount += 1;
      continue;
    }

    const isEntryPromoted =
      Boolean(mapping.is_promoted_path) &&
      extractPathValues(entry, `content.itemContent.${mapping.is_promoted_path}`).some(
        (v) => v !== null && v !== undefined && v !== false && v !== "" && v !== 0,
      );

    for (const candidate of tweetCandidates) {
      const tweet = unwrapTweet(candidate);
      if (!tweet) {
        skippedCount += 1;
        continue;
      }

      const id = firstString(tweet, mapping.id_path);
      const authorHandle = firstString(tweet, mapping.author_handle_path);
      const noteText = firstString(tweet, mapping.note_text_path);
      const legacyText = firstString(tweet, mapping.text_path);
      const text = noteText || legacyText;

      if (!id || !authorHandle || !text) {
        skippedCount += 1;
        continue;
      }
      if (seenIds.has(id)) continue;
      seenIds.add(id);

      const isPromoted =
        isEntryPromoted ||
        extractPathValues(tweet, mapping.is_promoted_path).some(
          (v) => v !== null && v !== undefined && v !== false && v !== "" && v !== 0,
        );

      const quotedNoteText = firstString(tweet, mapping.quoted_note_text_path);
      const quotedLegacyText = firstString(tweet, mapping.quoted_text_path);
      const quotedText = quotedNoteText || quotedLegacyText || null;

      const externalUrls = extractStringArray(tweet, mapping.external_urls_path).filter(
        (u) => !isXDomain(u),
      );

      const selfThreadId = firstString(tweet, mapping.self_thread_path);
      const conversationId = firstString(tweet, mapping.conversation_id_path) || null;
      const inReplyTo = firstString(tweet, mapping.in_reply_to_status_id_path) || null;

      tweets.push({
        source: "x",
        external_id: id,
        url: `https://x.com/${authorHandle}/status/${id}`,
        author_handle: authorHandle,
        author_name: firstString(tweet, mapping.author_name_path) || authorHandle,
        posted_at: normalizePostedAt(firstString(tweet, mapping.posted_at_path)),
        text,
        is_promoted: isPromoted,
        quoted_text: quotedText,
        external_urls: externalUrls,
        has_self_thread_cue: Boolean(selfThreadId),
        conversation_id: conversationId,
        in_reply_to_status_id: inReplyTo,
      });
    }
  }

  return {
    tweets,
    entryCount: entries.length,
    skippedCount,
  };
}

export interface MappingValidationResult {
  valid: boolean;
  extractedCount: number;
  entryCount: number;
  errors: string[];
}

/**
 * Deterministic validation gate for declarative parser mappings.
 * Requires at least one valid tweet extracted with id, handle, and text.
 */
export function validateMappingAgainstSample(
  sample: unknown,
  mapping: ParserMappingJson,
): MappingValidationResult {
  const result = parseGraphqlPayload(sample, mapping);
  const errors: string[] = [];

  if (result.entryCount === 0) {
    errors.push(`entries_path "${mapping.entries_path}" matched 0 entries.`);
  }
  if (result.tweets.length === 0) {
    errors.push("Mapping extracted 0 valid tweets (id, author_handle, and text are required).");
  }

  return {
    valid: errors.length === 0,
    extractedCount: result.tweets.length,
    entryCount: result.entryCount,
    errors,
  };
}

const SENSITIVE_KEY_PATTERN = /(?:authorization|cookie|token|secret|password|api_?key|email)/i;
const BEARER_VALUE_PATTERN = /\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi;

function redactNode(value: unknown, depth: number): unknown {
  if (depth > 8) return "[max_depth]";
  if (Array.isArray(value)) {
    return value.slice(0, 3).map((item) => redactNode(item, depth + 1));
  }
  if (isRecord(value)) {
    const out: Record<string, unknown> = Object.create(null);
    const keys = Object.keys(value).slice(0, 40);
    for (const key of keys) {
      out[key] = SENSITIVE_KEY_PATTERN.test(key) ? "[redacted]" : redactNode(value[key], depth + 1);
    }
    return out;
  }
  if (typeof value === "string") {
    const sanitized = value.replace(BEARER_VALUE_PATTERN, "Bearer [redacted]");
    return sanitized.length > 60 ? `${sanitized.slice(0, 60)}...` : sanitized;
  }
  return value;
}

/**
 * Truncates a UTF-8 string cleanly at a byte boundary without splitting multi-byte characters.
 */
function truncateUtf8(str: string, maxBytes: number): string {
  const buf = Buffer.from(str, "utf8");
  if (buf.length <= maxBytes) return str;
  let end = maxBytes;
  // Walk back past UTF-8 continuation bytes (0b10xxxxxx).
  while (end > 0 && (buf[end] & 0xc0) === 0x80) {
    end -= 1;
  }
  return buf.subarray(0, end).toString("utf8");
}

/**
 * Produces a redacted structural JSON sample capped at 24 KB for LLM drift repair.
 */
export function redactPayloadSample(
  payload: unknown,
  maxBytes = MAX_REDACTED_SAMPLE_BYTES,
): string {
  const redacted = redactNode(payload, 0);
  const serialized = JSON.stringify(redacted, null, 2);
  if (Buffer.byteLength(serialized, "utf8") <= maxBytes) {
    return serialized;
  }
  const suffix = "\n/* truncated */";
  const suffixBytes = Buffer.byteLength(suffix, "utf8");
  if (maxBytes < suffixBytes) {
    return truncateUtf8(serialized, maxBytes);
  }
  const budget = maxBytes - suffixBytes;
  return `${truncateUtf8(serialized, budget)}${suffix}`;
}
