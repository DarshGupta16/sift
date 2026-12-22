import { type AuditRunRecord, type PostRecord, PROMPTS } from "@sift/core";
import { resolveCurrentCredentials } from "./credentials";
import { getRepo } from "./repo";
import { type WorkerAuditBatchState, workerClient } from "./worker-client";

export interface AuditOverviewPayload {
  timezone: string;
  batch_supported: boolean;
  audit_model: string;
  audit_base_url: string;
  next_nightly_run_iso: string;
  has_active_profile: boolean;
  active_profile_version: number | null;
  worker_reachable: boolean;
  pending_batch: WorkerAuditBatchState | null;
  active_run: AuditRunRecord | null;
  queued_posts: PostRecord[];
  preview_payload: {
    system: string;
    user: string;
    model: string;
    mode: "batch" | "direct";
    completion_window: "24h" | null;
  } | null;
  history: AuditRunRecord[];
}

function isOpenAiBatchUrl(baseUrl: string): boolean {
  try {
    const parsed = new URL(baseUrl);
    return parsed.hostname === "api.openai.com" || parsed.hostname.endsWith(".openai.com");
  } catch {
    return false;
  }
}

/**
 * Computes the next 03:30 local wall-clock instant in `timeZone` as an ISO string.
 * Matches `minuteOfDay >= 210` in `apps/worker/src/scheduler.ts`.
 */
export function computeNextNightlyAuditIso(now: Date, timeZone: string): string {
  try {
    const fmt = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
    const parts = fmt.formatToParts(now);
    const get = (type: string) => Number.parseInt(parts.find((p) => p.type === type)?.value ?? "0", 10);
    const hour = get("hour") % 24;
    const minute = get("minute");
    const minutesNow = hour * 60 + minute;
    const targetMinutes = 3 * 60 + 30;
    const deltaMinutes =
      minutesNow < targetMinutes ? targetMinutes - minutesNow : 1440 - minutesNow + targetMinutes;
    const next = new Date(now.getTime() + deltaMinutes * 60_000);
    next.setSeconds(0, 0);
    return next.toISOString();
  } catch {
    const next = new Date(now);
    next.setUTCHours(3, 30, 0, 0);
    if (next.getTime() <= now.getTime()) {
      next.setUTCDate(next.getUTCDate() + 1);
    }
    return next.toISOString();
  }
}

/**
 * @arch-archetype service
 * @arch-summary Aggregates queued feedback posts, active OpenAI batch state, live request preview, and audit history for the /audits page and API.
 */
export async function loadAuditOverview(): Promise<AuditOverviewPayload> {
  // @arch-flow-step [AWAIT] Loads settings, credentials, active profile, queued feedback, history, and worker batch status in parallel.
  const repo = await getRepo();
  const [settings, activeProfile, queuedPosts, activeRun, history, workerStatus] =
    await Promise.all([
      repo.getSettings(),
      repo.getActiveTasteProfile(),
      repo.listUnauditedFeedbackPosts(),
      repo.getActiveAuditRun().catch(() => null),
      repo.listAuditRuns(30).catch(() => []),
      workerClient.getAuditStatus(),
    ]);

  const credentials = resolveCurrentCredentials(settings);
  const batchSupported = isOpenAiBatchUrl(credentials.llmAuditBaseUrl);

  // @arch-flow-step Builds live prompt preview for queued feedback items when an active taste profile exists.
  const previewPayload =
    activeProfile && queuedPosts.length > 0
      ? {
          system: PROMPTS.auditGate.system,
          user: PROMPTS.auditGate.buildUser(
            activeProfile.human_summary,
            queuedPosts.map((p) => ({
              text: p.text,
              feedback: p.feedback,
              user_note: p.user_note,
            })),
          ),
          model: credentials.llmAuditModel,
          mode: batchSupported ? ("batch" as const) : ("direct" as const),
          completion_window: batchSupported ? ("24h" as const) : null,
        }
      : null;

  return {
    timezone: settings.timezone,
    batch_supported: batchSupported,
    audit_model: credentials.llmAuditModel,
    audit_base_url: credentials.llmAuditBaseUrl,
    next_nightly_run_iso: computeNextNightlyAuditIso(new Date(), settings.timezone),
    has_active_profile: activeProfile !== null,
    active_profile_version: activeProfile?.version ?? null,
    worker_reachable: workerStatus.ok,
    pending_batch: workerStatus.batch ?? null,
    active_run: activeRun,
    queued_posts: queuedPosts,
    preview_payload: previewPayload,
    history,
  };
}
