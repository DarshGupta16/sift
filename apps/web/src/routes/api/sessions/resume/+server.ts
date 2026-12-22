import { json } from "@sveltejs/kit";
import { WorkerHttpError, workerClient } from "$lib/server/worker-client";
import type { RequestHandler } from "./$types";

export const POST: RequestHandler = async () => {
  try {
    const result = await workerClient.resumeSession();
    return json(result);
  } catch (err) {
    const status = err instanceof WorkerHttpError ? err.status : 502;
    return json(
      { ok: false, error: err instanceof Error ? err.message : "Failed to resume session" },
      { status },
    );
  }
};
