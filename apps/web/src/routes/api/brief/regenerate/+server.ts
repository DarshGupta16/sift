import {
  evaluateWatchlistMatches,
  llmBriefOutputSchema,
  normalizeMainFocus,
  PROMPTS,
  selectBriefCandidates,
} from "@sift/core";
import { json } from "@sveltejs/kit";
import { getTodayDateString } from "$lib/format";
import { createLlmClient } from "$lib/server/llm";
import { getRepo } from "$lib/server/repo";
import type { RequestHandler } from "./$types";

export const POST: RequestHandler = async () => {
  try {
    const repo = await getRepo();
    const settings = await repo.getSettings();
    const briefDate = getTodayDateString(settings.timezone);

    const [posts, rules] = await Promise.all([
      repo.listPosts({ limit: 150 }),
      repo.listWatchlistRules(true),
    ]);

    if (posts.length === 0) {
      return json(
        { error: "No harvested posts available yet to synthesize a brief." },
        { status: 400 },
      );
    }

    const candidates = selectBriefCandidates(posts, rules, 40);
    const validIds = new Set(candidates.map((p) => p.id));
    const llm = await createLlmClient(repo);
    const userPrompt = PROMPTS.briefSynthesis.buildUser(
      briefDate,
      candidates.map((p) => ({
        post_id: p.id,
        author_handle: p.author_handle,
        relevance: p.relevance,
        is_breaking_news: p.is_breaking_news,
        watchlist_slugs: evaluateWatchlistMatches(p, rules).map((m) => m.slug),
        text: p.text,
      })),
    );

    const output = await llm.callStructured({
      slot: "strong",
      operation: "llm_digest_synthesis",
      system: PROMPTS.briefSynthesis.system,
      user: userPrompt,
      schema: llmBriefOutputSchema,
      temperature: 0.3,
    });

    const brief = await repo.upsertBrief({
      brief_date: briefDate,
      session_id: posts[0]?.session_id ?? null,
      main_focus: normalizeMainFocus(output.main_focus, validIds, 4),
      daily_summary_md: output.daily_summary_md,
      watchlist_highlights: (output.watchlist_highlights ?? []).filter((w) =>
        validIds.has(w.post_id),
      ),
      corpus_count: posts.length,
    });

    return json({ ok: true, brief });
  } catch (err) {
    return json(
      { error: err instanceof Error ? err.message : "Brief regeneration failed." },
      { status: 500 },
    );
  }
};
