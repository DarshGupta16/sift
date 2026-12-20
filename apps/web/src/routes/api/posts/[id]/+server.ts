import { FEEDBACK_VALUES } from "@sift/core";
import { json } from "@sveltejs/kit";
import { z } from "zod";
import { getRepo } from "$lib/server/repo";
import type { RequestHandler } from "./$types";

const patchPostSchema = z.object({
  feedback: z.enum(FEEDBACK_VALUES).optional(),
  user_note: z.string().max(1000).nullable().optional(),
  pinned: z.boolean().optional(),
});

export const PATCH: RequestHandler = async ({ params, request }) => {
  const body = await request.json().catch(() => null);
  const parsed = patchPostSchema.safeParse(body);
  if (!parsed.success) {
    return json({ error: "Invalid post update" }, { status: 400 });
  }

  const repo = await getRepo();
  const existing = await repo.getPost(params.id);
  if (!existing) {
    return json({ error: "Post not found" }, { status: 404 });
  }

  const patch: Record<string, unknown> = { ...parsed.data };
  // New actionable feedback resets audited flag so the next incremental audit inspects it.
  if (parsed.data.feedback === "down" || (parsed.data.user_note && parsed.data.user_note.trim())) {
    patch.feedback_audited = false;
  }

  const updated = await repo.updatePost(params.id, patch);
  return json(updated);
};
