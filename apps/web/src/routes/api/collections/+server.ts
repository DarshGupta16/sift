import { COLLECTION_COLORS, COLLECTION_ICONS } from "@sift/core";
import { json } from "@sveltejs/kit";
import { z } from "zod";
import { getRepo } from "$lib/server/repo";
import type { RequestHandler } from "./$types";

const createCollectionSchema = z.object({
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().max(1000).optional().default(""),
  color: z.enum(COLLECTION_COLORS).optional().default("blue"),
  icon: z.enum(COLLECTION_ICONS).optional().default("bookmark"),
});

export const GET: RequestHandler = async () => {
  const repo = await getRepo();
  const [collections, postCollectionMap] = await Promise.all([
    repo.listCollections(),
    repo.getPostCollectionMap(),
  ]);
  return json({ collections, postCollectionMap });
};

export const POST: RequestHandler = async ({ request }) => {
  const body = await request.json().catch(() => null);
  const parsed = createCollectionSchema.safeParse(body);
  if (!parsed.success) {
    return json({ error: "Invalid collection payload" }, { status: 400 });
  }
  const repo = await getRepo();
  const created = await repo.createCollection(parsed.data);
  return json({ ...created, item_count: 0 }, { status: 201 });
};
