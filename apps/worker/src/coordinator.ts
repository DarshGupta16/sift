export type SessionKind = "manual" | "bootstrap" | "scheduled";

export interface ActiveSessionState {
  kind: SessionKind;
  controller: AbortController;
  sessionId: string | null;
}

/**
 * Single in-process coordinator enforcing the single-browser/session lock
 * across manual, bootstrap, scheduled sessions, and interactive browser routes.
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
    if (this.active !== null) {
      return null;
    }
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
