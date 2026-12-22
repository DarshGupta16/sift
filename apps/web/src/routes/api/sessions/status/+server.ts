import { json } from "@sveltejs/kit";
import { workerClient } from "$lib/server/worker-client";
import type { RequestHandler } from "./$types";

export const GET: RequestHandler = async () => {
  const status = await workerClient.getStatus();
  return json(status);
};
