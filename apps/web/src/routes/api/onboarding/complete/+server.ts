import { json } from "@sveltejs/kit";
import { z } from "zod";
import { getRepo } from "$lib/server/repo";
import { workerClient } from "$lib/server/worker-client";
import type { RequestHandler } from "./$types";

const completeSchema = z.object({
  run_first_session: z.boolean().optional(),
});

export const POST: RequestHandler = async ({ request }) => {
  const rawText = await request.text();
  let body: unknown = {};
  if (rawText.trim().length > 0) {
    try {
      body = JSON.parse(rawText);
    } catch {
      return json({ error: "Invalid JSON payload." }, { status: 400 });
    }
  }
  const parsed = completeSchema.safeParse(body);
  if (!parsed.success) {
    return json({ error: parsed.error.message }, { status: 400 });
  }
  const runFirst = Boolean(parsed.data.run_first_session);

  const repo = await getRepo();
  const settings = await repo.getSettings();
  if (settings.x_auth_status !== "authenticated") {
    return json(
      { error: "Connect and verify your X account before finishing onboarding." },
      { status: 400 },
    );
  }
  const activeProfile = await repo.getActiveTasteProfile();
  if (!activeProfile) {
    return json(
      { error: "Compile and confirm a taste profile before finishing onboarding." },
      { status: 400 },
    );
  }
  await repo.updateSettings({
    onboarding_completed: true,
    onboarding_step: "schedule",
  });

  let sessionStarted = false;
  let workerError = "";
  if (runFirst) {
    try {
      await workerClient.runSession({});
      sessionStarted = true;
    } catch (err) {
      workerError = err instanceof Error ? err.message : "Failed to start first session.";
    }
  }

  return json({
    ok: true,
    session_started: sessionStarted,
    worker_error: workerError || undefined,
  });
};
