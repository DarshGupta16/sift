import { describe, expect, test } from "bun:test";
import type { ScheduleWindow } from "@sift/core";
import { canRunScheduledSessions, computeScheduledMinute, findDueWindow } from "../scheduler";

const morningWindow: ScheduleWindow = {
  id: "morning",
  label: "Morning",
  start_time: "08:00",
  end_time: "09:30",
  jitter_minutes: 30,
  enabled: true,
};

describe("scheduler", () => {
  test("computeScheduledMinute is deterministic and inside window bounds", () => {
    const a = computeScheduledMinute("2026-01-10", morningWindow);
    const b = computeScheduledMinute("2026-01-10", morningWindow);
    expect(a).toBe(b);
    expect(a).toBeGreaterThanOrEqual(8 * 60);
    expect(a).toBeLessThanOrEqual(9 * 60 + 30);
  });

  test("safety gate blocks unless onboarding, auth, and active profile are all ready", () => {
    expect(
      canRunScheduledSessions(
        { onboarding_completed: false, x_auth_status: "authenticated" },
        true,
      ),
    ).toBe(false);
    expect(
      canRunScheduledSessions({ onboarding_completed: true, x_auth_status: "auth_required" }, true),
    ).toBe(false);
    expect(
      canRunScheduledSessions(
        { onboarding_completed: true, x_auth_status: "authenticated" },
        false,
      ),
    ).toBe(false);
    expect(
      canRunScheduledSessions({ onboarding_completed: true, x_auth_status: "authenticated" }, true),
    ).toBe(true);
  });

  test("findDueWindow skips windows already recorded in window_run_history", () => {
    const now = new Date("2026-01-10T12:00:00.000Z");
    const first = findDueWindow({
      settings: {
        onboarding_completed: true,
        x_auth_status: "authenticated",
        timezone: "UTC",
        schedule_windows: [morningWindow],
        window_run_history: {},
      },
      hasActiveTasteProfile: true,
      now,
    });
    expect(first?.window.id).toBe("morning");

    const second = findDueWindow({
      settings: {
        onboarding_completed: true,
        x_auth_status: "authenticated",
        timezone: "UTC",
        schedule_windows: [morningWindow],
        window_run_history: { morning: "2026-01-10" },
      },
      hasActiveTasteProfile: true,
      now,
    });
    expect(second).toBeNull();
  });
});
