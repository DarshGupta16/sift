import { llmWatchlistCompileOutputSchema, PROMPTS } from "@sift/core";
import { json } from "@sveltejs/kit";
import { z } from "zod";
import { createLlmClient } from "$lib/server/llm";
import { getRepo } from "$lib/server/repo";
import type { RequestHandler } from "./$types";

const patchRuleSchema = z.object({
  user_intent: z.string().trim().min(4).optional(),
  threshold: z.number().min(0.1).max(0.99).optional(),
  require_upcoming: z.boolean().optional(),
  enabled: z.boolean().optional(),
});

export const PATCH: RequestHandler = async ({ params, request }) => {
  const body = await request.json().catch(() => null);
  const parsed = patchRuleSchema.safeParse(body);
  if (!parsed.success) {
    return json({ error: "Invalid rule update" }, { status: 400 });
  }

  const repo = await getRepo();
  const existing = await repo.getWatchlistRule(params.id);
  if (!existing) {
    return json({ error: "Rule not found" }, { status: 404 });
  }

  const patch: Record<string, unknown> = { ...parsed.data };
  if (parsed.data.user_intent) {
    patch.user_intent = parsed.data.user_intent.trim();
  }
  if (parsed.data.user_intent && parsed.data.user_intent.trim() !== existing.user_intent) {
    try {
      const llm = await createLlmClient(repo);
      const compiled = await llm.callStructured({
        slot: "strong",
        operation: "llm_watchlist_compile",
        system: PROMPTS.watchlistCompile.system,
        user: PROMPTS.watchlistCompile.buildUser(parsed.data.user_intent.trim()),
        schema: llmWatchlistCompileOutputSchema,
        temperature: 0.1,
        checkCnlField: (res) => res.jev_instructions,
      });
      patch.jev_instructions = compiled.jev_instructions;
      patch.criteria_true = compiled.criteria_true;
      patch.criteria_false = compiled.criteria_false;
    } catch (err) {
      return json(
        { error: err instanceof Error ? err.message : "Failed to recompile rule." },
        { status: 500 },
      );
    }
  }

  const updated = await repo.updateWatchlistRule(params.id, patch);
  return json(updated);
};

export const DELETE: RequestHandler = async ({ params }) => {
  const repo = await getRepo();
  const existing = await repo.getWatchlistRule(params.id);
  if (!existing) {
    return json({ error: "Rule not found" }, { status: 404 });
  }
  try {
    await repo.deleteWatchlistRule(params.id);
    return json({ ok: true });
  } catch (err) {
    return json(
      { error: err instanceof Error ? err.message : "Failed to delete rule." },
      { status: 500 },
    );
  }
};
