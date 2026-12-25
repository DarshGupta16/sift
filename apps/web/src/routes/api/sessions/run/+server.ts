import { FEED_MODES } from "@sift/core";
import { json } from "@sveltejs/kit";
import { z } from "zod";
import { proxyWorker, workerClient } from "$lib/server/worker-client";
import type { RequestHandler } from "./$types";

const runSchema = z.object({
  feed_mode: z.enum(FEED_MODES).optional(),
  session_post_cap: z.number().int().min(1).max(500).optional(),
});

export const POST: RequestHandler = async ({ request }) => {
  const body = await request.json().catch(() => ({}));
  const parsed = runSchema.safeParse(body);
  if (!parsed.success) {
    return json({ error: "Invalid session run options" }, { status: 400 });
  }
  return proxyWorker(() => workerClient.runSession(parsed.data), "Failed to start session");
};
