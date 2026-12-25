import { proxyWorker, workerClient } from "$lib/server/worker-client";
import type { RequestHandler } from "./$types";

export const POST: RequestHandler = () =>
  proxyWorker(() => workerClient.abortSession(), "Failed to abort session");
