import { timingSafeEqual } from "node:crypto";
import type { FeedMode, SiftRepository } from "@sift/core";
import { z } from "zod";
import { runBootstrapSession } from "./bootstrap";
import { type BrowserManager, isViewOnly } from "./browser";
import { SessionCoordinator } from "./coordinator";
import { runHarvestSession } from "./harvester";
import { getPendingAuditBatchState, runAuditJob } from "./jobs/audit-job";
import { runBriefJob } from "./jobs/brief-job";

const runSessionBodySchema = z.object({
  feed_mode: z.enum(["for_you", "both"]).optional(),
  session_post_cap: z.number().int().min(1).max(500).optional(),
});

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function isAuthorized(req: Request, expectedToken: string): boolean {
  if (!expectedToken) return true;
  const header = req.headers.get("authorization") ?? "";
  if (!header.startsWith("Bearer ")) return false;
  const provided = header.slice("Bearer ".length);
  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(expectedToken, "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export interface ControlServerHandle {
  stop: () => void;
  abortActiveSession: () => void;
}

/**
 * @arch-archetype controller
 * @arch-rule Bearer token == workerControlToken (when set)
 * @arch-summary Exposes the internal HTTP control plane consumed by apps/web over the Docker bridge network. Gates all mutating routes behind timing-safe Bearer auth and SessionCoordinator locks. Returns 401 on invalid tokens and 409 when a session already holds Chromium.
 * @arch-assumes Single worker instance owns Chromium; PocketBase repository handles session persistence.
 */
export function startControlServer(params: {
  port: number;
  repo: SiftRepository;
  browser: BrowserManager;
  coordinator?: SessionCoordinator;
  controlToken?: string;
}): ControlServerHandle {
  const { port, repo, browser } = params;
  const coordinator = params.coordinator ?? new SessionCoordinator();
  const controlToken = params.controlToken ?? process.env.WORKER_CONTROL_TOKEN ?? "";
  let browserBusy = false;

  const server = Bun.serve({
    port,
    idleTimeout: 120,
    async fetch(req) {
      const url = new URL(req.url);
      const { pathname } = url;

      try {
        // @arch-flow-step [AWAIT] Serves unauthenticated /health probe with browser, view_only, and active session status.
        if (req.method === "GET" && pathname === "/health") {
          const running = await repo.getRunningSession();
          const activeSessionId = coordinator.getActiveSessionId() ?? running?.id ?? null;
          return json({
            ok: true,
            browser_open: browser.isOpen(),
            view_only: isViewOnly(),
            novnc_ready: true,
            session_running: coordinator.isBusy() || running !== null,
            session_paused: coordinator.isPaused(),
            running_session_id: activeSessionId,
          });
        }

        // @arch-flow-step Rejects requests lacking a valid timing-safe Bearer control token with 401.
        if (!isAuthorized(req, controlToken)) {
          return json({ ok: false, error: "Unauthorized" }, 401);
        }

        // @arch-flow-step [AWAIT] Opens interactive Chromium login page when coordinator lock sits idle; returns 409 otherwise.
        if (req.method === "POST" && pathname === "/browser/open-login") {
          if (coordinator.isBusy() || browserBusy) {
            return json({ ok: false, error: "A session is currently running." }, 409);
          }
          browserBusy = true;
          try {
            await browser.openLoginPage();
            return json({ ok: true });
          } finally {
            browserBusy = false;
          }
        }

        // @arch-flow-step [AWAIT] Verifies X authentication cookies and timeline DOM when coordinator lock sits idle.
        if (req.method === "POST" && pathname === "/browser/verify-auth") {
          if (coordinator.isBusy() || browserBusy) {
            return json({ ok: false, error: "A session is currently running." }, 409);
          }
          browserBusy = true;
          try {
            const result = await browser.verifyAuthenticated();
            return json({
              ok: true,
              authenticated: result.authenticated,
              reason: result.reason,
            });
          } finally {
            browserBusy = false;
          }
        }

        // @arch-flow-step [LOCK] Validates optional feed_mode and session_post_cap overrides, then acquires manual session lock.
        if (req.method === "POST" && pathname === "/sessions/run") {
          let rawBody: unknown = {};
          const rawText = await req.text();
          if (rawText.trim().length > 0) {
            try {
              rawBody = JSON.parse(rawText);
            } catch {
              return json({ ok: false, error: "Invalid JSON body." }, 400);
            }
          }

          const parsed = runSessionBodySchema.safeParse(rawBody);
          if (!parsed.success) {
            return json({ ok: false, error: parsed.error.message }, 400);
          }

          if (browserBusy) {
            return json({ ok: false, error: "A browser action is currently running." }, 409);
          }

          const slot = coordinator.tryAcquire("manual");
          if (!slot) {
            return json({ ok: false, error: "A session is already running." }, 409);
          }

          try {
            const running = await repo.getRunningSession();
            if (running) {
              coordinator.release(slot.controller);
              return json(
                { ok: false, error: "A session is already running.", session_id: running.id },
                409,
              );
            }

            void runHarvestSession(repo, browser, {
              windowLabel: "manual",
              feedModeOverride: parsed.data.feed_mode as FeedMode | undefined,
              postCapOverride: parsed.data.session_post_cap,
              signal: slot.controller.signal,
              waitIfPaused: () => coordinator.waitIfPaused(slot.controller),
              onSessionCreated: (id) => coordinator.setSessionId(slot.controller, id),
            })
              .catch((err) => {
                console.error(
                  "[control-server] manual session error:",
                  err instanceof Error ? err.message : String(err),
                );
              })
              .finally(() => {
                coordinator.release(slot.controller);
              });

            return json({ ok: true, started: true, session_id: slot.sessionId }, 202);
          } catch (err) {
            coordinator.release(slot.controller);
            throw err;
          }
        }

        if (req.method === "POST" && pathname === "/sessions/bootstrap") {
          const slot = coordinator.tryAcquire("bootstrap");
          if (!slot) {
            return json({ ok: false, error: "A session is already running." }, 409);
          }

          const running = await repo.getRunningSession().catch((err) => {
            coordinator.release(slot.controller);
            throw err;
          });
          if (running) {
            coordinator.release(slot.controller);
            return json(
              { ok: false, error: "A session is already running.", session_id: running.id },
              409,
            );
          }

          void runBootstrapSession(repo, browser, slot.controller.signal, (id) =>
            coordinator.setSessionId(slot.controller, id),
          )
            .catch((err) => {
              console.error(
                "[control-server] bootstrap background error:",
                err instanceof Error ? err.message : String(err),
              );
            })
            .finally(() => {
              coordinator.release(slot.controller);
            });

          return json({ ok: true, started: true, session_id: slot.sessionId }, 202);
        }

        if (req.method === "POST" && pathname === "/sessions/pause") {
          if (!coordinator.isBusy()) {
            return json({ ok: false, error: "No active session to pause." }, 409);
          }
          const paused = coordinator.pause();
          return json({ ok: true, paused });
        }

        if (req.method === "POST" && pathname === "/sessions/resume") {
          if (!coordinator.isBusy()) {
            return json({ ok: false, error: "No active session to resume." }, 409);
          }
          const resumed = coordinator.resume();
          return json({ ok: true, paused: false, resumed });
        }

        if (req.method === "POST" && pathname === "/sessions/abort") {
          const aborted = coordinator.abort();
          return json({ ok: true, aborted });
        }

        if (req.method === "POST" && pathname === "/jobs/brief") {
          const brief = await runBriefJob(repo, null);
          return json({ ok: true, brief });
        }

        if (req.method === "GET" && pathname === "/jobs/audit/status") {
          const pending = await getPendingAuditBatchState();
          return json({
            ok: true,
            pending: pending !== null,
            batch: pending,
          });
        }

        if (req.method === "POST" && pathname === "/jobs/audit") {
          const result = await runAuditJob(repo);
          return json({ ok: true, ...result });
        }

        return json({ ok: false, error: "Not found" }, 404);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        console.error(`[control-server] ${req.method} ${pathname} error:`, message);
        return json({ ok: false, error: message }, 500);
      }
    },
  });

  console.log(`[control-server] listening on :${port}`);

  return {
    stop: () => server.stop(true),
    abortActiveSession: () => {
      coordinator.abort();
    },
  };
}
