import { getRepo } from "$lib/server/repo";
import { workerClient } from "$lib/server/worker-client";
import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = async () => {
  const repo = await getRepo();
  const [settings, runningSession, recentSessions, workerStatus] = await Promise.all([
    repo.getSettings(),
    repo.getRunningSession(),
    repo.listSessions(8),
    workerClient.getStatus(),
  ]);

  return {
    feedMode: settings.feed_mode,
    postCap: settings.session_post_cap,
    runningSession,
    recentSessions,
    workerStatus,
    timeZone: settings.timezone,
  };
};
