import { json } from "@sveltejs/kit";
import { getTodayDateString } from "$lib/format";
import { getRepo } from "$lib/server/repo";
import type { RequestHandler } from "./$types";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export const GET: RequestHandler = async ({ url }) => {
  const dateParam = url.searchParams.get("date");
  if (dateParam !== null && !DATE_RE.test(dateParam)) {
    return json({ error: "Invalid date parameter; expected YYYY-MM-DD" }, { status: 400 });
  }
  const repo = await getRepo();
  const settings = await repo.getSettings();
  const date = dateParam || getTodayDateString(settings.timezone);
  const brief = await repo.getBriefByDate(date);
  return json({ brief, date });
};
