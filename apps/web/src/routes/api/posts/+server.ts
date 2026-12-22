import { json } from "@sveltejs/kit";
import { getRepo } from "$lib/server/repo";
import type { RequestHandler } from "./$types";

export const GET: RequestHandler = async ({ url }) => {
  const repo = await getRepo();
  const minRelParam = url.searchParams.get("min_relevance");
  const limitParam = url.searchParams.get("limit");
  const pinnedParam = url.searchParams.get("pinned");
  const sessionIdParam = url.searchParams.get("session_id")?.trim() || undefined;

  let minRelevance: number | undefined;
  if (minRelParam !== null) {
    const parsedMin = Number(minRelParam);
    if (!Number.isFinite(parsedMin) || parsedMin < 0 || parsedMin > 1) {
      return json({ error: "Invalid min_relevance query parameter" }, { status: 400 });
    }
    minRelevance = parsedMin;
  }

  let limit = 60;
  if (limitParam !== null) {
    const parsedLimit = Number(limitParam);
    if (!Number.isFinite(parsedLimit) || parsedLimit < 1) {
      return json({ error: "Invalid limit query parameter" }, { status: 400 });
    }
    limit = Math.min(200, Math.trunc(parsedLimit));
  }

  let pinned: boolean | undefined;
  if (pinnedParam !== null) {
    if (pinnedParam !== "true" && pinnedParam !== "false") {
      return json({ error: "Invalid pinned query parameter" }, { status: 400 });
    }
    pinned = pinnedParam === "true";
  }

  const posts = await repo.listPosts({
    min_relevance: minRelevance,
    limit,
    pinned,
    session_id: sessionIdParam,
  });

  return json({ posts });
};
