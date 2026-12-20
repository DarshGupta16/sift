import { json } from "@sveltejs/kit";
import { checkPocketBaseHealth } from "$lib/server/repo";
import { workerClient } from "$lib/server/worker-client";
import type { RequestHandler } from "./$types";

export const GET: RequestHandler = async () => {
  const [pb, worker] = await Promise.all([checkPocketBaseHealth(), workerClient.getStatus()]);
  const ok = pb.ok && worker.ok;
  return json(
    {
      ok,
      pocketbase: pb,
      worker,
      timestamp: new Date().toISOString(),
    },
    { status: ok ? 200 : 200 },
  );
};
