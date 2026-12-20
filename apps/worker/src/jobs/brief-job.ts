import {
  type BriefRecord,
  evaluateWatchlistMatches,
  llmBriefOutputSchema,
  normalizeMainFocus,
  PROMPTS,
  type SiftRepository,
  selectBriefCandidates,
} from "@sift/core";
import { resolveRuntimeClients } from "../credentials";

/**
 * Formats a Date as YYYY-MM-DD in the given IANA timezone.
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

/**
 * Synthesizes and upserts the Daily Brief for the local calendar date over
 * the full post corpus (including below-threshold posts).
 */
export async function runBriefJob(
  repo: SiftRepository,
  sessionId: string | null = null,
  dateOverride?: string,
): Promise<BriefRecord | null> {
  const { settings, llm } = await resolveRuntimeClients(repo);
  if (!llm) {
    console.warn("[brief-job] LLM credentials not configured; skipping brief synthesis.");
    return null;
  }

  const briefDate = dateOverride ?? getLocalDateString(new Date(), settings.timezone);
  const startOfDay = new Date(`${briefDate}T00:00:00.000Z`);
  startOfDay.setUTCDate(startOfDay.getUTCDate() - 1);
  const posts = await repo.listPosts({ since_iso: startOfDay.toISOString(), limit: 250 });

  if (posts.length === 0) {
    return repo.upsertBrief({
      brief_date: briefDate,
      session_id: sessionId,
      main_focus: [],
      daily_summary_md: "No posts harvested yet today.",
      watchlist_highlights: [],
      corpus_count: 0,
    });
  }

  const rules = await repo.listWatchlistRules(true);
  const candidates = selectBriefCandidates(posts, rules, 40);
  const validPostIds = new Set(candidates.map((p) => p.id));

  const llmOutput = await llm.callStructured({
    slot: "strong",
    operation: "llm_digest_synthesis",
    system: PROMPTS.briefSynthesis.system,
    user: PROMPTS.briefSynthesis.buildUser(
      briefDate,
      candidates.map((p) => ({
        post_id: p.id,
        author_handle: p.author_handle,
        relevance: p.relevance,
        is_breaking_news: p.is_breaking_news,
        watchlist_slugs: evaluateWatchlistMatches(p, rules).map((m) => m.slug),
        text: p.text,
      })),
    ),
    schema: llmBriefOutputSchema,
    sessionId,
  });

  const mainFocus = normalizeMainFocus(llmOutput.main_focus, validPostIds);
  const validHighlights = (llmOutput.watchlist_highlights ?? []).filter((h) =>
    validPostIds.has(h.post_id),
  );

  return repo.upsertBrief({
    brief_date: briefDate,
    session_id: sessionId,
    main_focus: mainFocus,
    daily_summary_md: llmOutput.daily_summary_md,
    watchlist_highlights: validHighlights,
    corpus_count: posts.length,
  });
}
