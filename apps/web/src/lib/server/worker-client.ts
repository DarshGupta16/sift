import type { FeedMode } from "@sift/core";

const WORKER_CONTROL_URL = (process.env.WORKER_CONTROL_URL || "http://worker:4100").replace(
  /\/+$/,
  "",
);

export interface WorkerStatus {
  ok: boolean;
  browser_ready?: boolean;
  novnc_ready?: boolean;
  view_only?: boolean;
  running_session_id?: string | null;
  error?: string;
}

export interface WorkerActionResponse {
  ok: boolean;
  session_id?: string;
  authenticated?: boolean;
  error?: string;
}

async function callWorker<T>(
  path: string,
  options: RequestInit = {},
  timeoutMs = 15000,
): Promise<T> {
  const response = await fetch(`${WORKER_CONTROL_URL}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(options.headers ?? {}),
    },
    signal: AbortSignal.timeout(timeoutMs),
  });

  const data = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) {
    throw new Error(data.error || `Worker request failed (${response.status})`);
  }
  return data;
}

export const workerClient = {
  async getStatus(): Promise<WorkerStatus> {
    try {
      const data = await callWorker<{
        ok?: boolean;
        browser_open?: boolean;
        session_running?: boolean;
        running_session_id?: string | null;
      }>("/health", { method: "GET" }, 4000);
      return {
        ok: Boolean(data.ok),
        browser_ready: Boolean(data.browser_open),
        novnc_ready: Boolean(data.ok),
        running_session_id: data.running_session_id ?? null,
      };
    } catch (err) {
      return {
        ok: false,
        browser_ready: false,
        novnc_ready: false,
        error: err instanceof Error ? err.message : "Worker unreachable",
      };
    }
  },

  async openLogin(): Promise<WorkerActionResponse> {
    return callWorker<WorkerActionResponse>("/browser/open-login", { method: "POST" });
  },

  async verifyAuth(): Promise<WorkerActionResponse> {
    return callWorker<WorkerActionResponse>("/browser/verify-auth", { method: "POST" }, 20000);
  },

  async runSession(params: {
    feed_mode?: FeedMode;
    session_post_cap?: number;
  }): Promise<WorkerActionResponse> {
    return callWorker<WorkerActionResponse>("/sessions/run", {
      method: "POST",
      body: JSON.stringify(params),
    });
  },

  async runBootstrap(): Promise<WorkerActionResponse> {
    return callWorker<WorkerActionResponse>("/sessions/bootstrap", { method: "POST" });
  },

  async abortSession(): Promise<WorkerActionResponse> {
    return callWorker<WorkerActionResponse>("/sessions/abort", { method: "POST" });
  },
};
