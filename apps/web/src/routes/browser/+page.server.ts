import { getRepo } from "$lib/server/repo";
import { workerClient } from "$lib/server/worker-client";
import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = async () => {
  const repo = await getRepo();
  const [settings, runningSession, recentSessions, workerStatus, watchlistRules] =
    await Promise.all([
      repo.getSettings(),
      repo.getRunningSession(),
      repo.listSessions(8),
      workerClient.getStatus(),
      repo.listWatchlistRules(false),
    ]);

  const initialSession = runningSession ?? recentSessions[0] ?? null;
  const initialPosts = initialSession
    ? await repo.listPosts({ session_id: initialSession.id, limit: 150 })
    : [];

  return {
    feedMode: settings.feed_mode,
    postCap: settings.session_post_cap,
    relevanceThreshold: settings.default_relevance_threshold,
    runningSession,
    recentSessions,
    initialSession,
    initialPosts,
    watchlistRules,
    workerStatus,
    timeZone: settings.timezone,
  };
};
