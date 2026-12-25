import { error } from "@sveltejs/kit";
import { getRepo } from "$lib/server/repo";
import type { PageServerLoad } from "./$types";

/**
 * @arch-archetype controller
 * @arch-summary SSR loader for an individual /collections/[id] page.
 */
export const load: PageServerLoad = async ({ params }) => {
  // @arch-flow-step [AWAIT] Loads collection metadata, saved posts, and timezone concurrently.
  const repo = await getRepo();
  const [collection, posts, settings] = await Promise.all([
    repo.getCollection(params.id),
    repo.listCollectionPosts(params.id),
    repo.getSettings(),
  ]);

  if (!collection) {
    throw error(404, "Collection not found");
  }

  return {
    collection,
    posts,
    timeZone: settings.timezone,
  };
};
