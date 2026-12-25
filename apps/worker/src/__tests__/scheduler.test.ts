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
const overnightWindow: ScheduleWindow = {
  id: "overnight",
  label: "Overnight",
  start_time: "22:00",
  end_time: "02:00",
  jitter_minutes: 30,
  enabled: true,
};

describe("scheduler", () => {
  test("computeScheduledMinute is deterministic and inside window bounds", () => {
    const a = computeScheduledMinute("2026-01-10", morningWindow);
    const b = computeScheduledMinute("2026-01-10", morningWindow);
    expect(a).toBe(b);
    expect(a).toBeGreaterThanOrEqual(8 * 60);
    expect(a).toBeLessThanOrEqual(8 * 60 + 30);
  });

  test("computeScheduledMinute respects zero jitter, positive jitter, and window span clamping", () => {
    const zeroJitter = computeScheduledMinute("2026-01-10", {
      ...morningWindow,
      jitter_minutes: 0,
    });
    expect(zeroJitter).toBe(8 * 60);

    const negativeJitter = computeScheduledMinute("2026-01-10", {
      ...morningWindow,
      jitter_minutes: -15,
    });
    expect(negativeJitter).toBe(8 * 60);

    const boundedJitter = computeScheduledMinute("2026-01-10", {
      ...morningWindow,
      jitter_minutes: 10,
    });
    expect(boundedJitter).toBeGreaterThanOrEqual(8 * 60);
    expect(boundedJitter).toBeLessThanOrEqual(8 * 60 + 10);

    const clampedJitter = computeScheduledMinute("2026-01-10", {
      ...morningWindow,
      start_time: "08:00",
      end_time: "08:20",
      jitter_minutes: 60,
    });
    expect(clampedJitter).toBeGreaterThanOrEqual(8 * 60);
    expect(clampedJitter).toBeLessThanOrEqual(8 * 60 + 20);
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

  test("overnight target wraps across midnight and remains inside its window", () => {
    const target = computeScheduledMinute("2026-01-10", overnightWindow);
    expect(target >= 1320 || target <= 120).toBe(true);
  });

  test("overnight due checks work before and after midnight and respect run history", () => {
    let window = overnightWindow;
    for (
      let suffix = 0;
      computeScheduledMinute("2026-01-10", window) < 1320 ||
      computeScheduledMinute("2026-01-11", window) < 1320;
      suffix += 1
    ) {
      window = { ...overnightWindow, id: `overnight-${suffix}` };
    }
    const settings = {
      onboarding_completed: true as const,
      x_auth_status: "authenticated" as const,
      timezone: "UTC",
      schedule_windows: [window],
      window_run_history: {},
    };
    const beforeMidnight = findDueWindow({
      settings,
      hasActiveTasteProfile: true,
      now: new Date("2026-01-10T23:59:00.000Z"),
    });
    expect(beforeMidnight?.window.id).toBe(window.id);
    expect(beforeMidnight?.localDate).toBe("2026-01-10");

    const afterMidnight = findDueWindow({
      settings,
      hasActiveTasteProfile: true,
      now: new Date("2026-01-11T01:59:00.000Z"),
    });
    expect(afterMidnight?.window.id).toBe(window.id);
    expect(afterMidnight?.localDate).toBe("2026-01-10");
    if (!afterMidnight) throw new Error("Expected overnight window to be due after midnight");

    expect(
      findDueWindow({
        settings: {
          ...settings,
          window_run_history: { [window.id]: afterMidnight.localDate },
        },
        hasActiveTasteProfile: true,
        now: new Date("2026-01-11T01:59:00.000Z"),
      }),
    ).toBeNull();

    expect(
      findDueWindow({
        settings: { ...settings, window_run_history: { [window.id]: "2026-01-10" } },
        hasActiveTasteProfile: true,
        now: new Date("2026-01-11T23:59:00.000Z"),
      })?.window.id,
    ).toBe(window.id);
  });
});
