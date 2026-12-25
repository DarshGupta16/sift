import { COLLECTION_COLORS, COLLECTION_ICONS } from "@sift/core";
import { json } from "@sveltejs/kit";
import { z } from "zod";
import { resolveLwwPatch } from "$lib/server/lww";
import { getRepo } from "$lib/server/repo";
import type { RequestHandler } from "./$types";

const patchCollectionSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  description: z.string().trim().max(1000).optional(),
  color: z.enum(COLLECTION_COLORS).optional(),
  icon: z.enum(COLLECTION_ICONS).optional(),
  client_updated_at: z.string().datetime().optional(),
});

export const GET: RequestHandler = async ({ params }) => {
  const repo = await getRepo();
  const collection = await repo.getCollection(params.id);
  if (!collection) {
    return json({ error: "Collection not found" }, { status: 404 });
  }
  const posts = await repo.listCollectionPosts(params.id);
  return json({ collection, posts });
};

export const PATCH: RequestHandler = async ({ params, request }) => {
  const body = await request.json().catch(() => null);
  const parsed = patchCollectionSchema.safeParse(body);
  if (!parsed.success) {
    return json({ error: "Invalid collection update" }, { status: 400 });
  }
  const repo = await getRepo();
  const existing = await repo.getCollection(params.id);
  if (!existing) {
    return json({ error: "Collection not found" }, { status: 404 });
  }
  const { client_updated_at, ...data } = parsed.data;
  const resolved = resolveLwwPatch(existing.field_updated_at, data, client_updated_at);
  if (!resolved.changed) {
    return json(existing);
  }
  const updated = await repo.updateCollection(params.id, {
    ...resolved.appliedPatch,
    field_updated_at: resolved.nextFieldUpdatedAt,
  });
  return json({ ...updated, item_count: existing.item_count });
};

export const DELETE: RequestHandler = async ({ params }) => {
  const repo = await getRepo();
  const existing = await repo.getCollection(params.id);
  if (!existing) {
    return json({ error: "Collection not found" }, { status: 404 });
  }
  await repo.deleteCollection(params.id);
  return json({ ok: true });
};
