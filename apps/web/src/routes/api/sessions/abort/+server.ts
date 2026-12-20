import { json } from "@sveltejs/kit";
import { workerClient } from "$lib/server/worker-client";
import type { RequestHandler } from "./$types";

export const POST: RequestHandler = async () => {
  try {
    const result = await workerClient.abortSession();
    return json(result);
  } catch (err) {
    return json(
      { ok: false, error: err instanceof Error ? err.message : "Failed to abort session" },
      { status: 502 },
    );
  }
};
