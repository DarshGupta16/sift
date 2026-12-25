import type { FeedMode } from "@sift/core";

const WORKER_CONTROL_URL = (process.env.WORKER_CONTROL_URL || "http://worker:4100").replace(
  /\/+$/,
  "",
);

export class WorkerHttpError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "WorkerHttpError";
    this.status = status;
  }
}

export async function proxyWorker<T>(
  fn: () => Promise<T>,
  fallbackMessage: string,
): Promise<Response> {
  try {
    const result = await fn();
    return Response.json(result);
  } catch (err) {
    const status = err instanceof WorkerHttpError ? err.status : 502;
    return Response.json(
      { ok: false, error: err instanceof Error ? err.message : fallbackMessage },
      { status },
    );
  }
}

export interface WorkerStatus {
  ok: boolean;
  browser_ready?: boolean;
  novnc_ready?: boolean;
  view_only?: boolean;
  session_running?: boolean;
  session_paused?: boolean;
  running_session_id?: string | null;
  error?: string;
}

export interface WorkerActionResponse {
  ok: boolean;
  started?: boolean;
  paused?: boolean;
  resumed?: boolean;
  aborted?: boolean;
  session_id?: string | null;
  authenticated?: boolean;
  reason?: string;
  error?: string;
}

async function callWorker<T>(
  path: string,
  options: RequestInit = {},
  timeoutMs = 15000,
): Promise<T> {
  const controlToken = process.env.WORKER_CONTROL_TOKEN?.trim();
  const headers = new Headers(options.headers);
  if (!headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  if (controlToken) {
    headers.set("Authorization", `Bearer ${controlToken}`);
  }

  let response: Response;
  try {
    response = await fetch(`${WORKER_CONTROL_URL}${path}`, {
      ...options,
      headers,
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    console.warn(
      `[worker-client] request to ${path} failed:`,
      err instanceof Error ? err.message : String(err),
    );
    throw new WorkerHttpError("Harvester worker is unreachable.", 502);
  }

  const data = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) {
    throw new WorkerHttpError(
      data.error || `Worker request failed (${response.status})`,
      response.status,
    );
  }
  return data;
}

export interface WorkerAuditBatchState {
  batchId: string;
  inputFileId: string;
  customId: string;
  postIds: string[];
  model: string;
  submittedAt: string;
  baseUrl?: string;
  auditRunId?: string;
  parsedGate?: { should_update: boolean; rationale: string };
}

export interface WorkerAuditStatusResponse {
  ok: boolean;
  pending: boolean;
  batch: WorkerAuditBatchState | null;
  error?: string;
}

export interface WorkerAuditRunResponse {
  ok: boolean;
  feedbackCount: number;
  updatedProfile: boolean;
  newVersion: number | null;
  rationale: string;
  batchId?: string | null;
  status?: string;
  error?: string;
}

export const workerClient = {
  async getStatus(): Promise<WorkerStatus> {
    try {
      const data = await callWorker<{
        ok?: boolean;
        browser_open?: boolean;
        view_only?: boolean;
        novnc_ready?: boolean;
        session_running?: boolean;
        session_paused?: boolean;
        running_session_id?: string | null;
      }>("/health", { method: "GET" }, 4000);
      return {
        ok: Boolean(data.ok),
        browser_ready: Boolean(data.browser_open),
        view_only: Boolean(data.view_only),
        novnc_ready: Boolean(data.novnc_ready),
        session_running: Boolean(data.session_running),
        session_paused: Boolean(data.session_paused),
        running_session_id: data.running_session_id ?? null,
      };
    } catch (err) {
      return {
        ok: false,
        browser_ready: false,
        view_only: false,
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

  async pauseSession(): Promise<WorkerActionResponse> {
    return callWorker<WorkerActionResponse>("/sessions/pause", { method: "POST" });
  },

  async resumeSession(): Promise<WorkerActionResponse> {
    return callWorker<WorkerActionResponse>("/sessions/resume", { method: "POST" });
  },

  async abortSession(): Promise<WorkerActionResponse> {
    return callWorker<WorkerActionResponse>("/sessions/abort", { method: "POST" });
  },

  async getAuditStatus(): Promise<WorkerAuditStatusResponse> {
    try {
      return await callWorker<WorkerAuditStatusResponse>(
        "/jobs/audit/status",
        { method: "GET" },
        5000,
      );
    } catch (err) {
      return {
        ok: false,
        pending: false,
        batch: null,
        error: err instanceof Error ? err.message : "Worker unreachable",
      };
    }
  },

  async runAudit(): Promise<WorkerAuditRunResponse> {
    return callWorker<WorkerAuditRunResponse>("/jobs/audit", { method: "POST" }, 90_000);
  },
};
