import { json } from "@sveltejs/kit";
import { getRepo } from "$lib/server/repo";
import { workerClient } from "$lib/server/worker-client";
import type { RequestHandler } from "./$types";

export const POST: RequestHandler = async () => {
  try {
    const result = await workerClient.verifyAuth();
    if (result.authenticated) {
      const repo = await getRepo();
      await repo.updateSettings({ x_auth_status: "authenticated" });
    }
    return json(result);
  } catch (err) {
    return json(
      {
        ok: false,
        authenticated: false,
        error: err instanceof Error ? err.message : "Verify failed",
      },
      { status: 502 },
    );
  }
};
