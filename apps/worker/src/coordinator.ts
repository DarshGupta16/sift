export type SessionKind = "manual" | "bootstrap" | "scheduled" | "browser";

export interface ActiveSessionState {
  kind: SessionKind;
  controller: AbortController;
  sessionId: string | null;
  paused: boolean;
}

/**
 * @arch-archetype worker
 * @arch-summary Enforces the single-browser session mutex across manual, bootstrap, and scheduled runs. Supports synchronous pause/resume and abort coordination across active sessions.
 * @arch-assumes Single worker process owns Chromium; callers always release their AbortController in a finally block.
 */
export class SessionCoordinator {
  private active: ActiveSessionState | null = null;
  private pauseWaiters = new Set<() => void>();

  private wakePauseWaiters(): void {
    for (const resolve of this.pauseWaiters) {
      resolve();
    }
    this.pauseWaiters.clear();
  }

  isBusy(): boolean {
    return this.active !== null;
  }

  isPaused(): boolean {
    return this.active?.paused ?? false;
  }

  getActive(): ActiveSessionState | null {
    return this.active;
  }

  getActiveSessionId(): string | null {
    return this.active?.sessionId ?? null;
  }

  /**
   * Synchronously acquires the lock before any `await`.
   * Returns `null` if another session already holds the lock.
   */
  tryAcquire(kind: SessionKind): ActiveSessionState | null {
    // @arch-flow-step [LOCK] Rejects acquisition with null when another session holds the active slot.
    if (this.active !== null) {
      return null;
    }
    // @arch-flow-step [SHARED STATE] Allocates AbortController and stores active session state.
    const state: ActiveSessionState = {
      kind,
      controller: new AbortController(),
      sessionId: null,
      paused: false,
    };
    this.active = state;
    return state;
  }

  setSessionId(controller: AbortController, sessionId: string | null): void {
    if (this.active?.controller === controller) {
      this.active.sessionId = sessionId;
    }
  }

  pause(): boolean {
    if (!this.active || this.active.controller.signal.aborted) {
      return false;
    }
    this.active.paused = true;
    return true;
  }

  resume(): boolean {
    if (!this.active) {
      return false;
    }
    if (!this.active.paused) {
      return false;
    }
    // @arch-flow-step [LOCK] Clears paused flag and wakes all awaiting harvest loops.
    this.active.paused = false;
    this.wakePauseWaiters();
    return true;
  }

  /**
   * Suspends the caller while the active session is paused.
   * Returns `false` if the signal aborts while waiting or before entering.
   */
  async waitIfPaused(controller: AbortController): Promise<boolean> {
    if (controller.signal.aborted) {
      return false;
    }
    while (this.active?.controller === controller && this.active.paused) {
      if (controller.signal.aborted) {
        return false;
      }
      await new Promise<void>((resolve) => {
        const onWake = () => {
          controller.signal.removeEventListener("abort", onAbort);
          this.pauseWaiters.delete(onWake);
          resolve();
        };
        const onAbort = () => {
          this.pauseWaiters.delete(onWake);
          resolve();
        };
        this.pauseWaiters.add(onWake);
        controller.signal.addEventListener("abort", onAbort, { once: true });
      });
    }
    return !controller.signal.aborted;
  }

  release(controller: AbortController): void {
    if (this.active?.controller === controller) {
      this.active.paused = false;
      this.active = null;
      this.wakePauseWaiters();
    }
  }

  abort(): boolean {
    if (!this.active) {
      return false;
    }
    // @arch-flow-step [LOCK] Signals abort and wakes paused waiters so shutdown proceeds immediately.
    this.active.paused = false;
    this.active.controller.abort();
    this.wakePauseWaiters();
    return true;
  }
}
