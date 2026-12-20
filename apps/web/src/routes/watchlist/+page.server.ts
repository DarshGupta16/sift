import { evaluateWatchlistMatches } from "@sift/core";
import { getRepo } from "$lib/server/repo";
import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = async () => {
  const repo = await getRepo();
  const [settings, rules, posts] = await Promise.all([
    repo.getSettings(),
    repo.listWatchlistRules(false),
    repo.listPosts({ limit: 200 }),
  ]);

  const matchedPosts = posts
    .map((post) => {
      const matches = evaluateWatchlistMatches(post, rules);
      return { post, matches };
    })
    .filter((entry) => entry.matches.length > 0);

  return {
    rules,
    matchedPosts,
    timeZone: settings.timezone,
  };
};
