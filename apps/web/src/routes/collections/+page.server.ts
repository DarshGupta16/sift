import { getRepo } from "$lib/server/repo";
import type { PageServerLoad } from "./$types";

/**
 * @arch-archetype controller
 * @arch-summary SSR loader for the /collections index page.
 */
export const load: PageServerLoad = async () => {
  // @arch-flow-step [AWAIT] Loads collections with counts and display timezone from SiftRepository.
  const repo = await getRepo();
  const [collections, settings] = await Promise.all([
    repo.listCollections(),
    repo.getSettings(),
  ]);
  return {
    collections,
    timeZone: settings.timezone,
  };
};
