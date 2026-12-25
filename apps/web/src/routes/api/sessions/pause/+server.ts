import { proxyWorker, workerClient } from "$lib/server/worker-client";
import type { RequestHandler } from "./$types";

export const POST: RequestHandler = () =>
  proxyWorker(() => workerClient.pauseSession(), "Failed to pause session");
