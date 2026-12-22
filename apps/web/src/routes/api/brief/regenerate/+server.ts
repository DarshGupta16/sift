import { getLocalDateString, synthesizeDailyBrief } from "@sift/core";
import { json } from "@sveltejs/kit";
import { createLlmClient } from "$lib/server/llm";
import { getRepo } from "$lib/server/repo";
import type { RequestHandler } from "./$types";

let regenerateInFlight = false;

export const POST: RequestHandler = async () => {
  if (regenerateInFlight) {
    return json({ error: "Brief regeneration is already in progress." }, { status: 409 });
  }
  regenerateInFlight = true;
  try {
    const repo = await getRepo();
    const settings = await repo.getSettings();
    const timezone = settings.timezone || "UTC";
    const briefDate = getLocalDateString(new Date(), timezone);
    const llm = await createLlmClient(repo);

    const brief = await synthesizeDailyBrief({
      repo,
      llm,
      briefDate,
      timezone,
      emptyBehavior: "throw",
      temperature: 0.3,
    });

    return json({ ok: true, brief });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Brief regeneration failed.";
    const isEmpty = message.toLowerCase().includes("no harvested posts");
    return json({ error: message }, { status: isEmpty ? 400 : 500 });
  } finally {
    regenerateInFlight = false;
  }
};
