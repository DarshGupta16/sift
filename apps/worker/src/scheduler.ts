import {
  getLocalDateString,
  type ScheduleWindow,
  type SettingsRecord,
  type SiftRepository,
} from "@sift/core";

const HHMM_PATTERN = /^\d{2}:\d{2}$/;
const dateTimeFormatterCache = new Map<string, Intl.DateTimeFormat>();

function parseTimeToMinutes(hhmm: string): number {
  if (!HHMM_PATTERN.test(hhmm)) {
    console.warn(`[scheduler] invalid HH:MM time value "${hhmm}", defaulting to 00:00`);
    return 0;
  }
  const [hStr, mStr] = hhmm.split(":");
  const h = Number.parseInt(hStr ?? "0", 10);
  const m = Number.parseInt(mStr ?? "0", 10);
  if (h < 0 || h > 23 || m < 0 || m > 59) {
    console.warn(`[scheduler] out-of-range HH:MM time value "${hhmm}", defaulting to 00:00`);
    return 0;
  }
  return h * 60 + m;
}

/**
 * Deterministic 32-bit FNV-1a hash used for reproducible daily jitter.
 */
function deterministicHash(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/**
 * Returns the local calendar date (`YYYY-MM-DD`) and minute-of-day (`0..1439`)
 * in the specified IANA timezone.
 */
export function getLocalClock(
  now: Date,
  timezone: string,
): { localDate: string; minuteOfDay: number } {
  try {
    let formatter = dateTimeFormatterCache.get(timezone);
    if (!formatter) {
      formatter = new Intl.DateTimeFormat("en-CA", {
        timeZone: timezone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      });
      dateTimeFormatterCache.set(timezone, formatter);
    }
    const parts = formatter.formatToParts(now);
    const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "00";
    const localDate = getLocalDateString(now, timezone);
    const hour = Number.parseInt(get("hour"), 10) % 24;
    const minute = Number.parseInt(get("minute"), 10);
    return { localDate, minuteOfDay: hour * 60 + minute };
  } catch (err) {
    console.warn(
      `[scheduler] invalid timezone "${timezone}", falling back to UTC:`,
      err instanceof Error ? err.message : String(err),
    );
    return {
      localDate: now.toISOString().slice(0, 10),
      minuteOfDay: now.getUTCHours() * 60 + now.getUTCMinutes(),
    };
  }
}

/**
 * Computes the deterministic target minute-of-day for a window on a local date.
 * Applies a deterministic offset in `[0, Math.min(jitter_minutes, span)]` from `start_time`,
 * clamped to stay inside `[start_time, end_time]`. Schedules at `start_time` when `jitter_minutes <= 0`.
 */
export function computeScheduledMinute(localDate: string, window: ScheduleWindow): number {
  const start = parseTimeToMinutes(window.start_time);
  const end = parseTimeToMinutes(window.end_time);
  if (start === end) return start;
  const span = end > start ? end - start : 1440 - start + end;
  const maxJitter = Math.min(Math.max(0, Math.floor(window.jitter_minutes)), span);
  if (maxJitter <= 0) return start;
  const jitter = deterministicHash(`${localDate}:${window.id}`) % (maxJitter + 1);
  return (start + jitter) % 1440;
}

/**
 * Safety gate: automated sessions stay paused until onboarding is complete,
 * X is authenticated, and an active taste profile exists.
 */
export function canRunScheduledSessions(
  settings: Pick<SettingsRecord, "onboarding_completed" | "x_auth_status">,
  hasActiveTasteProfile: boolean,
): boolean {
  return (
    settings.onboarding_completed === true &&
    settings.x_auth_status === "authenticated" &&
    hasActiveTasteProfile
  );
}

/**
 * Finds the first enabled circadian window due to run at `now` that has not
 * yet run on the current local date.
 */
export function findDueWindow(params: {
  settings: Pick<
    SettingsRecord,
    | "onboarding_completed"
    | "x_auth_status"
    | "timezone"
    | "schedule_windows"
    | "window_run_history"
  >;
  hasActiveTasteProfile: boolean;
  now: Date;
}): { window: ScheduleWindow; localDate: string } | null {
  const { settings, hasActiveTasteProfile, now } = params;
  if (!canRunScheduledSessions(settings, hasActiveTasteProfile)) {
    return null;
  }

  const { localDate, minuteOfDay } = getLocalClock(now, settings.timezone);
  for (const win of settings.schedule_windows) {
    if (!win.enabled) continue;
    const start = parseTimeToMinutes(win.start_time);
    const end = parseTimeToMinutes(win.end_time);
    const overnight = end < start;
    // Post-midnight time is attributed to the prior night's window date so history matches the same key.
    const windowDate =
      overnight && minuteOfDay <= end
        ? new Date(new Date(`${localDate}T00:00:00Z`).getTime() - 86_400_000)
            .toISOString()
            .slice(0, 10)
        : localDate;
    if (settings.window_run_history[win.id] === windowDate) continue;
    const targetMinute = computeScheduledMinute(windowDate, win);
    if (
      (!overnight && minuteOfDay >= targetMinute) ||
      (overnight &&
        ((targetMinute >= start && (minuteOfDay >= targetMinute || minuteOfDay <= end)) ||
          (targetMinute <= end && minuteOfDay >= targetMinute && minuteOfDay <= end)))
    ) {
      return { window: win, localDate: windowDate };
    }
  }

  return null;
}

export interface SchedulerCallbacks {
  onRunWindow: (window: ScheduleWindow) => Promise<boolean | "aborted" | undefined>;
  onNightlyMaintenance: () => Promise<void>;
  isBusy?: () => boolean;
}

/**
 * @arch-archetype worker
 * @arch-summary Polls circadian schedule windows and nightly maintenance slots on a 60-second interval. Enforces onboarding, X auth, and active taste profile gates before dispatching scheduled harvests, and records completed or explicitly aborted windows to prevent same-day relaunch.
 * @arch-assumes Settings timezone resolves to a valid IANA zone; window_run_history prevents same-day double-firing across restarts.
 */
export function startSchedulerLoop(
  repo: SiftRepository,
  callbacks: SchedulerCallbacks,
  intervalMs = 60_000,
): () => void {
  let lastMaintenanceDate = "";
  let running = false;

  const tick = async () => {
    // @arch-flow-step [LOCK] Skips tick when a previous scheduler tick still runs.
    if (running) return;
    running = true;
    try {
      // @arch-flow-step [AWAIT] Loads settings and active taste profile to evaluate local clock and gates.
      const settings = await repo.getSettings();
      const profile = await repo.getActiveTasteProfile();
      const now = new Date();
      const { localDate, minuteOfDay } = getLocalClock(now, settings.timezone);

      if (callbacks.isBusy?.()) return;

      const activeSession = await repo.getRunningSession();
      if (activeSession) return;

      // Nightly audit + prune at 03:30 local time
      if (minuteOfDay >= 210 && lastMaintenanceDate !== localDate) {
        await callbacks.onNightlyMaintenance();
        lastMaintenanceDate = localDate;
      }

      const due = findDueWindow({
        settings,
        hasActiveTasteProfile: profile !== null,
        now,
      });
      if (!due) return;

      const started = await callbacks.onRunWindow(due.window);
      if (started === false || started === undefined) return;

      // @arch-flow-step Persists the window-date run marker after completion or explicit abort so a stopped window is not relaunched.
      const latestSettings = await repo.getSettings();
      await repo.updateSettings({
        window_run_history: {
          ...latestSettings.window_run_history,
          [due.window.id]: due.localDate,
        },
      });
    } catch (err) {
      console.error("[scheduler] tick error:", err);
    } finally {
      running = false;
    }
  };

  const timer = setInterval(() => {
    void tick();
  }, intervalMs);

  return () => clearInterval(timer);
}
