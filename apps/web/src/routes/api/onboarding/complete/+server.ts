import { json } from "@sveltejs/kit";
import { z } from "zod";
import { getRepo } from "$lib/server/repo";
import { workerClient } from "$lib/server/worker-client";
import type { RequestHandler } from "./$types";

const completeSchema = z.object({
  run_first_session: z.boolean().optional(),
});

export const POST: RequestHandler = async ({ request }) => {
  const body = await request.json().catch(() => ({}));
  const parsed = completeSchema.safeParse(body);
  const runFirst = parsed.success ? Boolean(parsed.data.run_first_session) : false;

  const repo = await getRepo();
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
