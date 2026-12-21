import { json } from "@sveltejs/kit";
import { getRepo } from "$lib/server/repo";
import type { RequestHandler } from "./$types";

export const GET: RequestHandler = async ({ url }) => {
  const repo = await getRepo();
  const minRelParam = url.searchParams.get("min_relevance");
  const limitParam = url.searchParams.get("limit");
  const pinnedParam = url.searchParams.get("pinned");

  let minRelevance: number | undefined;
  if (minRelParam !== null) {
    const parsedMin = Number(minRelParam);
    if (!Number.isFinite(parsedMin)) {
      return json({ error: "Invalid min_relevance query parameter" }, { status: 400 });
    }
    minRelevance = parsedMin;
  }

  let limit = 60;
  if (limitParam !== null) {
    const parsedLimit = Number(limitParam);
    if (!Number.isFinite(parsedLimit)) {
      return json({ error: "Invalid limit query parameter" }, { status: 400 });
    }
    limit = Math.min(200, Math.max(1, Math.trunc(parsedLimit)));
  }

  const posts = await repo.listPosts({
    min_relevance: minRelevance,
    limit,
    pinned: pinnedParam === "true" ? true : pinnedParam === "false" ? false : undefined,
  });

  return json({ posts });
};
