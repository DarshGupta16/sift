import { json } from "@sveltejs/kit";
import { getRepo } from "$lib/server/repo";
import type { RequestHandler } from "./$types";

export const GET: RequestHandler = async ({ url }) => {
  const repo = await getRepo();
  const minRelParam = url.searchParams.get("min_relevance");
  const limitParam = url.searchParams.get("limit");
  const pinnedParam = url.searchParams.get("pinned");

  const posts = await repo.listPosts({
    min_relevance: minRelParam !== null ? Number(minRelParam) : undefined,
    limit: limitParam !== null ? Math.min(200, Math.max(1, Number(limitParam))) : 60,
    pinned: pinnedParam === "true" ? true : pinnedParam === "false" ? false : undefined,
  });

  return json({ posts });
};
