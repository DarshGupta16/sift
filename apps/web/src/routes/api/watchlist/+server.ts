import { llmWatchlistCompileOutputSchema, PROMPTS, slugifyRuleIntent } from "@sift/core";
import { json } from "@sveltejs/kit";
import { z } from "zod";
import { createLlmClient } from "$lib/server/llm";
import { getRepo } from "$lib/server/repo";
import type { RequestHandler } from "./$types";

const createRuleSchema = z.object({
  user_intent: z.string().trim().min(4),
  threshold: z.number().min(0.1).max(0.99).default(0.7),
  require_upcoming: z.boolean().default(true),
  enabled: z.boolean().default(true),
});

export const GET: RequestHandler = async () => {
  const repo = await getRepo();
  const rules = await repo.listWatchlistRules(false);
  return json({ rules });
};

export const POST: RequestHandler = async ({ request }) => {
  const body = await request.json().catch(() => null);
  const parsed = createRuleSchema.safeParse(body);
  if (!parsed.success) {
    return json({ error: "Invalid watchlist rule payload" }, { status: 400 });
  }

  try {
    const repo = await getRepo();
    const existing = await repo.listWatchlistRules(false);
    let slug = slugifyRuleIntent(parsed.data.user_intent);
    const taken = new Set(existing.map((r) => r.slug));
    if (taken.has(slug)) {
      slug = `${slug}_${Date.now().toString(36).slice(-4)}`;
    }

    const llm = await createLlmClient(repo);
    const compiled = await llm.callStructured({
      slot: "strong",
      operation: "llm_watchlist_compile",
      system: PROMPTS.watchlistCompile.system,
      user: PROMPTS.watchlistCompile.buildUser(parsed.data.user_intent),
      schema: llmWatchlistCompileOutputSchema,
      temperature: 0.1,
      checkCnlField: (res) => res.jev_instructions,
    });

    const rule = await repo.createWatchlistRule({
      slug,
      user_intent: parsed.data.user_intent.trim(),
      jev_instructions: compiled.jev_instructions,
      criteria_true: compiled.criteria_true,
      criteria_false: compiled.criteria_false,
      threshold: parsed.data.threshold,
      require_upcoming: parsed.data.require_upcoming,
      enabled: parsed.data.enabled,
    });

    return json(rule, { status: 201 });
  } catch (err) {
    return json(
      { error: err instanceof Error ? err.message : "Failed to compile watchlist rule." },
      { status: 500 },
    );
  }
};
