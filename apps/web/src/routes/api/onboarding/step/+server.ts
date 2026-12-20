import { ONBOARDING_STEPS } from "@sift/core";
import { json } from "@sveltejs/kit";
import { z } from "zod";
import { getRepo } from "$lib/server/repo";
import type { RequestHandler } from "./$types";

const stepSchema = z.object({
  step: z.enum(ONBOARDING_STEPS),
});

export const POST: RequestHandler = async ({ request }) => {
  const body = await request.json().catch(() => null);
  const parsed = stepSchema.safeParse(body);
  if (!parsed.success) {
    return json({ error: "Invalid onboarding step" }, { status: 400 });
  }
  const repo = await getRepo();
  const updated = await repo.updateSettings({ onboarding_step: parsed.data.step });
  return json({ ok: true, onboarding_step: updated.onboarding_step });
};
