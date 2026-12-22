import { llmProfileOutputSchema, PROMPTS } from "@sift/core";
import { json } from "@sveltejs/kit";
import { z } from "zod";
import { createLlmClient } from "$lib/server/llm";
import { getRepo } from "$lib/server/repo";
import type { RequestHandler } from "./$types";

const manualSchema = z.object({
  description: z
    .string()
    .trim()
    .min(10, "Please write at least a short sentence describing your interests."),
});

export const POST: RequestHandler = async ({ request }) => {
  const body = await request.json().catch(() => null);
  const parsed = manualSchema.safeParse(body);
  if (!parsed.success) {
    return json(
      { error: parsed.error.issues[0]?.message || "Invalid description" },
      { status: 400 },
    );
  }

  try {
    const repo = await getRepo();
    const llm = await createLlmClient(repo);
    const compiled = await llm.callStructured({
      slot: "strong",
      operation: "llm_bootstrap_compile",
      system: PROMPTS.bootstrapCompile.system,
      user: PROMPTS.bootstrapCompile.buildUser([parsed.data.description.trim()]),
      schema: llmProfileOutputSchema,
      temperature: 0.2,
      checkCnlField: (res) => res.telegraphic_instructions,
    });

    const profile = await repo.createTasteProfileVersion({
      human_summary: compiled.human_summary,
      telegraphic_instructions: compiled.telegraphic_instructions,
      compile_mode: "bootstrap",
      audit_diff_note: compiled.audit_diff_note || "Compiled from manual description",
    });

    await repo.updateSettings({ last_bootstrap_at: new Date().toISOString() });
    return json({ ok: true, profile });
  } catch (err) {
    return json(
      { error: err instanceof Error ? err.message : "Failed to compile taste profile." },
      { status: 500 },
    );
  }
};
