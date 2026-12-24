import { json } from "@sveltejs/kit";
import { isValidCalendarDate } from "@sift/core";
import { getTodayDateString } from "$lib/format";
import { getRepo } from "$lib/server/repo";
import type { RequestHandler } from "./$types";

export const GET: RequestHandler = async ({ url }) => {
  const dateParam = url.searchParams.get("date");
  if (dateParam !== null && !isValidCalendarDate(dateParam)) {
    return json({ error: "Invalid date parameter; expected YYYY-MM-DD" }, { status: 400 });
  }
  const repo = await getRepo();
  const settings = await repo.getSettings();
  const date = dateParam || getTodayDateString(settings.timezone);
  const brief = await repo.getBriefByDate(date);
  return json({ brief, date });
};
