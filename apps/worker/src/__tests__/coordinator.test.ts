import { describe, expect, test } from "bun:test";
import { SessionCoordinator } from "../coordinator";

describe("SessionCoordinator", () => {
  test("enforces synchronous lock and aborts scheduled sessions", () => {
    const coordinator = new SessionCoordinator();
    expect(coordinator.isBusy()).toBe(false);

    const slot = coordinator.tryAcquire("scheduled");
    if (!slot) throw new Error("Expected scheduled slot to be acquired");
    expect(coordinator.isBusy()).toBe(true);
    expect(coordinator.tryAcquire("manual")).toBeNull();

    coordinator.setSessionId(slot.controller, "sess_123");
    expect(coordinator.getActiveSessionId()).toBe("sess_123");

    expect(coordinator.abort()).toBe(true);
    expect(slot.controller.signal.aborted).toBe(true);

    // Releasing with a wrong controller must not drop the active lock.
    coordinator.release(new AbortController());
    expect(coordinator.isBusy()).toBe(true);

    coordinator.release(slot.controller);
    expect(coordinator.isBusy()).toBe(false);
    expect(coordinator.abort()).toBe(false);
  });

  test("pauses, resumes, and aborts while paused without hanging", async () => {
    const coordinator = new SessionCoordinator();
    expect(coordinator.pause()).toBe(false);
    expect(coordinator.resume()).toBe(false);

    const slot = coordinator.tryAcquire("manual");
    if (!slot) throw new Error("Expected manual slot to be acquired");

    expect(coordinator.isPaused()).toBe(false);
    expect(coordinator.pause()).toBe(true);
    expect(coordinator.isPaused()).toBe(true);

    let resumed = false;
    const waiting = coordinator.waitIfPaused(slot.controller).then((ok) => {
      resumed = true;
      return ok;
    });

    await Promise.resolve();
    expect(resumed).toBe(false);

    expect(coordinator.resume()).toBe(true);
    expect(coordinator.isPaused()).toBe(false);
    expect(await waiting).toBe(true);

    // Abort while paused must wake waiters and return false.
    expect(coordinator.pause()).toBe(true);
    const waitingForAbort = coordinator.waitIfPaused(slot.controller);
    expect(coordinator.abort()).toBe(true);
    expect(await waitingForAbort).toBe(false);
    expect(coordinator.isPaused()).toBe(false);

    coordinator.release(slot.controller);
  });
});
