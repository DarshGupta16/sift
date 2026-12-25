import { MAX_MAIN_FOCUS } from "./constants";
import type { LlmClient } from "./llm";
import { PROMPTS } from "./prompts";
import { llmBriefOutputSchema } from "./schemas";
import type {
  BriefRecord,
  MainFocusItem,
  PostRecord,
  SiftRepository,
  WatchlistRuleRecord,
} from "./types";
import { evaluateWatchlistMatches } from "./watchlist";

/**
 * Returns `YYYY-MM-DD` for `date` in the given IANA `timezone`.
 * Falls back to the UTC ISO date slice if `timezone` is invalid.
 */
export function getLocalDateString(date: Date, timezone: string): string {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

function getTzOffsetMs(utcDate: Date, timezone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(utcDate);

  const map: Record<string, number> = {};
  for (const part of parts) {
    if (part.type !== "literal") {
      map[part.type] = Number(part.value);
    }
  }

  const asUtc = Date.UTC(
    map.year,
    (map.month || 1) - 1,
    map.day || 1,
    map.hour || 0,
    map.minute || 0,
    map.second || 0,
  );
  return asUtc - utcDate.getTime();
}

function localMidnightToUtcIso(briefDate: string, timezone: string): string {
  const [y, m, d] = briefDate.split("-").map(Number);
  const guessUtc = Date.UTC(y, (m || 1) - 1, d || 1, 0, 0, 0);
  try {
    const firstOffset = getTzOffsetMs(new Date(guessUtc), timezone);
    const refined = guessUtc - firstOffset;
    const secondOffset = getTzOffsetMs(new Date(refined), timezone);
    return new Date(guessUtc - secondOffset).toISOString();
  } catch {
    return new Date(guessUtc).toISOString();
  }
}

export function isValidCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  if (!(m >= 1 && m <= 12 && d >= 1 && d <= 31)) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/**
 * Returns exact UTC ISO bounds `[sinceIso, untilIso)` for a local calendar day
 * `briefDate` (`YYYY-MM-DD`) in `timezone`, handling DST transitions safely.
 */
export function getUtcRangeForLocalDate(
  briefDate: string,
  timezone: string,
): { sinceIso: string; untilIso: string } {
  if (!isValidCalendarDate(briefDate)) {
    throw new Error(
      `Invalid briefDate "${briefDate}": expected a valid YYYY-MM-DD calendar date.`,
    );
  }
  const [y, m, d] = briefDate.split("-").map(Number);
  const nextDayUtc = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + 1));
  const nextBriefDate = nextDayUtc.toISOString().slice(0, 10);
  return {
    sinceIso: localMidnightToUtcIso(briefDate, timezone),
    untilIso: localMidnightToUtcIso(nextBriefDate, timezone),
  };
}

/**
 * @arch-archetype service
 * @arch-summary Ranks the day's post corpus by relevance, Watchlist matches, and breaking-news probability, returning the top candidates for Daily Brief synthesis.
 * @arch-assumes Posts belong to the target brief_date window.
 */
export function selectBriefCandidates(
  posts: PostRecord[],
  rules: WatchlistRuleRecord[],
  maxCandidates = 40,
): PostRecord[] {
  const scored = posts.map((post) => {
    const matches = evaluateWatchlistMatches(post, rules);
    const watchlistBoost = matches.length > 0 ? 0.35 : 0;
    const breakingBoost = post.is_breaking_news >= 0.7 ? 0.25 : 0;
    const rank = post.relevance + watchlistBoost + breakingBoost;
    return { post, rank };
  });

  return scored
    .sort((a, b) => b.rank - a.rank)
    .slice(0, maxCandidates)
    .map((entry) => entry.post);
}

/**
 * @arch-archetype service
 * @arch-summary Deduplicates Main Focus items by post_id, drops unknown IDs, and caps output at MAX_MAIN_FOCUS (4).
 * @arch-assumes validPostIds contains only persisted post IDs from the target date.
 */
export function normalizeMainFocus(
  rawItems: MainFocusItem[],
  validPostIds: Set<string>,
  maxItems = MAX_MAIN_FOCUS,
): MainFocusItem[] {
  const seen = new Set<string>();
  const normalized: MainFocusItem[] = [];

  for (const item of rawItems) {
    if (!validPostIds.has(item.post_id)) continue;
    if (seen.has(item.post_id)) continue;
    seen.add(item.post_id);
    normalized.push({
      post_id: item.post_id,
      category: item.category.trim() || "Highlight",
      reason: item.reason.trim(),
    });
    if (normalized.length >= maxItems) break;
  }

  return normalized;
}

export interface SynthesizeDailyBriefOptions {
  repo: SiftRepository;
  llm: LlmClient;
  briefDate: string;
  timezone: string;
  sessionId?: string | null;
  emptyBehavior?: "upsert" | "throw";
  temperature?: number;
}

/**
 * Synthesizes and persists the Daily Brief for a full local calendar day.
 */
export async function synthesizeDailyBrief(
  opts: SynthesizeDailyBriefOptions,
): Promise<BriefRecord> {
  const { sinceIso, untilIso } = getUtcRangeForLocalDate(opts.briefDate, opts.timezone);
  const allPosts = await opts.repo.listPosts({
    since_iso: sinceIso,
    until_iso: untilIso,
    limit: 500,
  });
  const sinceMs = Date.parse(sinceIso);
  const untilMs = Date.parse(untilIso);
  const posts = allPosts.filter((post) => {
    const ts = Date.parse(post.harvested_at);
    return Number.isFinite(ts) && ts >= sinceMs && ts < untilMs;
  });

  if (posts.length === 0) {
    if (opts.emptyBehavior === "throw") {
      throw new Error("No harvested posts available yet to synthesize a brief.");
    }
    return opts.repo.upsertBrief({
      brief_date: opts.briefDate,
      session_id: opts.sessionId ?? null,
      main_focus: [],
      daily_summary_md: "No posts were harvested for this date yet.",
      watchlist_highlights: [],
      corpus_count: 0,
    });
  }

  const rules = await opts.repo.listWatchlistRules(true);
  const candidates = selectBriefCandidates(posts, rules, 40);
  const validPostIds = new Set(candidates.map((post) => post.id));

  const output = await opts.llm.callStructured({
    slot: "strong",
    operation: "llm_digest_synthesis",
    system: PROMPTS.briefSynthesis.system,
    user: PROMPTS.briefSynthesis.buildUser(
      opts.briefDate,
      candidates.map((post) => ({
        post_id: post.id,
        author_handle: post.author_handle,
        url: post.url,
        relevance: post.relevance,
        is_breaking_news: post.is_breaking_news,
        is_promoted: post.is_promoted,
        watchlist_slugs: evaluateWatchlistMatches(post, rules).map((m) => m.slug),
        text: post.text,
        quoted_text: post.quoted_text,
        article_text: post.article_text ? post.article_text.slice(0, 1200) : undefined,
      })),
      posts.length,
    ),
    schema: llmBriefOutputSchema,
    temperature: opts.temperature ?? 0.3,
    sessionId: opts.sessionId ?? null,
    // High-reasoning brief synthesis routinely runs past 60s over a 40-post corpus.
    timeoutMs: 180_000,
  });

  const mainFocus = normalizeMainFocus(output.main_focus, validPostIds);
  const watchlistHighlights = (output.watchlist_highlights ?? []).filter((item) =>
    validPostIds.has(item.post_id),
  );

  return opts.repo.upsertBrief({
    brief_date: opts.briefDate,
    session_id: opts.sessionId ?? null,
    main_focus: mainFocus,
    daily_summary_md: output.daily_summary_md,
    watchlist_highlights: watchlistHighlights,
    corpus_count: posts.length,
  });
}
