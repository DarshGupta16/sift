import { getRepo } from "$lib/server/repo";
import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = async () => {
  const repo = await getRepo();
  const [settings, posts] = await Promise.all([repo.getSettings(), repo.listPosts({ limit: 200 })]);

  return {
    posts,
    defaultThreshold: settings.default_relevance_threshold,
    defaultLimit: settings.curated_feed_limit,
    timeZone: settings.timezone,
  };
};
