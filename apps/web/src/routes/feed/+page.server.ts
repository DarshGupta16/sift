import { getRepo } from "$lib/server/repo";
import type { PageServerLoad } from "./$types";

/**
 * @arch-archetype controller
 * @arch-rule Normal feed reads stay capped; explicit text search searches the full retained corpus.
 * @arch-summary Loads feed preferences, the recent feed window, and optional all-post search results.
 * @arch-assumes SiftRepository.searchPosts performs an unbounded search over retained records.
 */
export const load: PageServerLoad = async ({ url }) => {
  // @arch-flow-step Reads and bounds the user-provided search term before repository access.
  const searchQuery = (url.searchParams.get("q") ?? "").trim().slice(0, 200);
  // @arch-flow-step [AWAIT] Resolves the repository seam for feed reads and full-corpus search.
  const repo = await getRepo();
  // @arch-flow-step [AWAIT] Loads the normal 200-post window and all query matches concurrently.
  const [settings, posts, searchResults] = await Promise.all([
    repo.getSettings(),
    repo.listPosts({ limit: 200 }),
    searchQuery ? repo.searchPosts(searchQuery) : Promise.resolve(null),
  ]);

  return {
    posts,
    searchQuery,
    searchResults,
    defaultThreshold: settings.default_relevance_threshold,
    defaultLimit: settings.curated_feed_limit,
    timeZone: settings.timezone,
  };
};
