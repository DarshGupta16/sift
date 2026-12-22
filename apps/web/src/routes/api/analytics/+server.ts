import { buildUsageSummary, USAGE_TIMEFRAMES, type UsageTimeframe } from "@sift/core";
import { json } from "@sveltejs/kit";
import { getRepo } from "$lib/server/repo";
import type { RequestHandler } from "./$types";

export const GET: RequestHandler = async ({ url }) => {
  const tfParam = url.searchParams.get("timeframe");
  if (tfParam !== null && !(USAGE_TIMEFRAMES as readonly string[]).includes(tfParam)) {
    return json({ error: "Invalid timeframe query parameter" }, { status: 400 });
  }
  const timeframe: UsageTimeframe = (tfParam as UsageTimeframe | null) ?? "daily";

  const repo = await getRepo();
  const [settings, logs] = await Promise.all([repo.getSettings(), repo.listUsageLogs()]);
  const summary = buildUsageSummary(logs, timeframe, settings.timezone, settings.model_pricing);

  return json(summary);
};
