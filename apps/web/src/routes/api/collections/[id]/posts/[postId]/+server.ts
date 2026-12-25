import { json } from "@sveltejs/kit";
import { getRepo } from "$lib/server/repo";
import type { RequestHandler } from "./$types";

export const PUT: RequestHandler = async ({ params }) => {
  const repo = await getRepo();
  const [collection, post] = await Promise.all([
    repo.getCollection(params.id),
    repo.getPost(params.postId),
  ]);
  if (!collection) {
    return json({ error: "Collection not found" }, { status: 404 });
  }
  if (!post) {
    return json({ error: "Post not found" }, { status: 404 });
  }
  const item = await repo.addPostToCollection(params.id, params.postId);
  return json({ ok: true, item });
};

export const DELETE: RequestHandler = async ({ params }) => {
  const repo = await getRepo();
  await repo.removePostFromCollection(params.id, params.postId);
  return json({ ok: true });
};
