import { json } from "@sveltejs/kit";
import { z } from "zod";
import { getRepo } from "$lib/server/repo";
import type { RequestHandler } from "./$types";

const saveProfileSchema = z.object({
  human_summary: z.string().trim().min(1),
  telegraphic_instructions: z.string().trim().min(1),
  audit_diff_note: z.string().trim().optional(),
});

export const GET: RequestHandler = async () => {
  const repo = await getRepo();
  const [active, history] = await Promise.all([
    repo.getActiveTasteProfile(),
    repo.listTasteProfiles(),
  ]);
  return json({ active, history });
};

export const POST: RequestHandler = async ({ request }) => {
  const body = await request.json().catch(() => null);
  const parsed = saveProfileSchema.safeParse(body);
  if (!parsed.success) {
    return json({ error: "Both summary and scout instructions are required." }, { status: 400 });
  }
  const repo = await getRepo();
  const created = await repo.createTasteProfileVersion({
    human_summary: parsed.data.human_summary.trim(),
    telegraphic_instructions: parsed.data.telegraphic_instructions.trim(),
    compile_mode: "manual",
    audit_diff_note: parsed.data.audit_diff_note?.trim() || "Manual edit from dashboard",
  });
  return json({ ok: true, profile: created });
};
