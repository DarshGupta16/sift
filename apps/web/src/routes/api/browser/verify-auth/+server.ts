import { json } from "@sveltejs/kit";
import { getRepo } from "$lib/server/repo";
import { WorkerHttpError, workerClient } from "$lib/server/worker-client";
import type { RequestHandler } from "./$types";

export const POST: RequestHandler = async () => {
  try {
    const result = await workerClient.verifyAuth();
    if (result.authenticated) {
      const repo = await getRepo();
      await repo.updateSettings({ x_auth_status: "authenticated" });
    } else if (result.authenticated === false && result.ok !== false) {
      const repo = await getRepo();
      await repo.updateSettings({ x_auth_status: "auth_required" });
    }
    return json(result);
  } catch (err) {
    const status = err instanceof WorkerHttpError ? err.status : 502;
    return json(
      {
        ok: false,
        authenticated: false,
        error: err instanceof Error ? err.message : "Verify failed",
      },
      { status },
    );
  }
};
