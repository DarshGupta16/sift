import { llmWatchlistCompileOutputSchema, PROMPTS } from "@sift/core";
import { json } from "@sveltejs/kit";
import { z } from "zod";
import { createLlmClient } from "$lib/server/llm";
import { getRepo } from "$lib/server/repo";
import { resolveLwwPatch } from "$lib/server/lww";
import type { RequestHandler } from "./$types";

const patchRuleSchema = z.object({
  client_updated_at: z.string().datetime().optional(),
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

  const { client_updated_at, ...data } = parsed.data;
  const resolved = resolveLwwPatch(existing.field_updated_at, data, client_updated_at);
  if (!resolved.changed) return json(existing);
  const patch: Record<string, unknown> = { ...resolved.appliedPatch, field_updated_at: resolved.nextFieldUpdatedAt };
  if (resolved.appliedFields.includes("user_intent") && typeof resolved.appliedPatch.user_intent === "string") {
    patch.user_intent = resolved.appliedPatch.user_intent.trim();
  }
  if (resolved.appliedFields.includes("user_intent") && typeof patch.user_intent === "string" && patch.user_intent !== existing.user_intent) {
    try {
      const llm = await createLlmClient(repo);
      const compiled = await llm.callStructured({
        slot: "strong",
        operation: "llm_watchlist_compile",
        system: PROMPTS.watchlistCompile.system,
        user: PROMPTS.watchlistCompile.buildUser(String(patch.user_intent)),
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
