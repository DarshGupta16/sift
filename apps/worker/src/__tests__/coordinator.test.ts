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
});
