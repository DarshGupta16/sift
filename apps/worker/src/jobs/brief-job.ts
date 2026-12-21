import {
  type BriefRecord,
  getLocalDateString,
  type SiftRepository,
  synthesizeDailyBrief,
} from "@sift/core";
import { resolveRuntimeClients } from "../credentials";

export { getLocalDateString };

/**
 * @arch-archetype worker
 * @arch-summary Synthesizes and upserts the Daily Brief for the local calendar date over the full post corpus. Skips synthesis when LLM credentials remain unconfigured.
 * @arch-assumes Settings timezone resolves to a valid IANA zone.
 */
export async function runBriefJob(
  repo: SiftRepository,
  sessionId: string | null = null,
  dateOverride?: string,
): Promise<BriefRecord | null> {
  const { settings, llm } = await resolveRuntimeClients(repo);
  if (!llm) {
    console.warn("[brief-job] LLM credentials not configured; skipping brief synthesis.");
    return null;
  }

  const briefDate = dateOverride ?? getLocalDateString(new Date(), settings.timezone);
  return synthesizeDailyBrief({
    repo,
    llm,
    briefDate,
    timezone: settings.timezone,
    sessionId,
    emptyBehavior: "upsert",
  });
}
