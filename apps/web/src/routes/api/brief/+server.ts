import { json } from "@sveltejs/kit";
import { getTodayDateString } from "$lib/format";
import { getRepo } from "$lib/server/repo";
import type { RequestHandler } from "./$types";

export const GET: RequestHandler = async ({ url }) => {
  const repo = await getRepo();
  const settings = await repo.getSettings();
  const date = url.searchParams.get("date") || getTodayDateString(settings.timezone);
  const brief = await repo.getBriefByDate(date);
  return json({ brief, date });
};
