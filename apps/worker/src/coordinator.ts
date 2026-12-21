export type SessionKind = "manual" | "bootstrap" | "scheduled";

export interface ActiveSessionState {
  kind: SessionKind;
  controller: AbortController;
  sessionId: string | null;
}

/**
 * @arch-archetype worker
 * @arch-summary Enforces the single-browser session mutex across manual, bootstrap, and scheduled runs. Rejects concurrent acquisition attempts synchronously before any async work begins.
 * @arch-assumes Single worker process owns Chromium; callers always release their AbortController in a finally block.
 */
export class SessionCoordinator {
  private active: ActiveSessionState | null = null;

  isBusy(): boolean {
    return this.active !== null;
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
    };
    this.active = state;
    return state;
  }

  setSessionId(controller: AbortController, sessionId: string | null): void {
    if (this.active?.controller === controller) {
      this.active.sessionId = sessionId;
    }
  }

  release(controller: AbortController): void {
    if (this.active?.controller === controller) {
      this.active = null;
    }
  }

  abort(): boolean {
    if (!this.active) {
      return false;
    }
    this.active.controller.abort();
    return true;
  }
}
