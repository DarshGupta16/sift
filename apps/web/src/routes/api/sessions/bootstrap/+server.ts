import { json } from "@sveltejs/kit";
import { workerClient } from "$lib/server/worker-client";
import type { RequestHandler } from "./$types";

export const POST: RequestHandler = async () => {
  try {
    const result = await workerClient.runBootstrap();
    return json(result, { status: 202 });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to start bootstrap";
    const status = message.toLowerCase().includes("already running") ? 409 : 502;
    return json({ ok: false, error: message }, { status });
  }
};
