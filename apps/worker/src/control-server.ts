import type { FeedMode, SiftRepository } from "@sift/core";
import { z } from "zod";
import { runBootstrapSession } from "./bootstrap";
import type { BrowserManager } from "./browser";
import { runHarvestSession } from "./harvester";
import { runAuditJob } from "./jobs/audit-job";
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

export interface ControlServerHandle {
  stop: () => void;
  abortActiveSession: () => void;
}

/**
 * Starts the internal HTTP control server consumed by `apps/web` over the
 * Docker bridge network.
 */
export function startControlServer(params: {
  port: number;
  repo: SiftRepository;
  browser: BrowserManager;
}): ControlServerHandle {
  const { port, repo, browser } = params;
  let activeAbort: AbortController | null = null;

  const server = Bun.serve({
    port,
    idleTimeout: 120,
    async fetch(req) {
      const url = new URL(req.url);
      const { pathname } = url;

      try {
        if (req.method === "GET" && pathname === "/health") {
          const running = await repo.getRunningSession();
          return json({
            ok: true,
            browser_open: browser.isOpen(),
            session_running: running !== null,
            running_session_id: running?.id ?? null,
          });
        }

        if (req.method === "POST" && pathname === "/browser/open-login") {
          await browser.openLoginPage();
          return json({ ok: true });
        }

        if (req.method === "POST" && pathname === "/browser/verify-auth") {
          const result = await browser.verifyAuthenticated();
          return json(result);
        }

        if (req.method === "POST" && pathname === "/sessions/run") {
          const running = await repo.getRunningSession();
          if (running) {
            return json({ error: "A session is already running.", session_id: running.id }, 409);
          }

          const rawBody: unknown = await req.json().catch(() => ({}));
          const parsed = runSessionBodySchema.safeParse(rawBody);
          if (!parsed.success) {
            return json({ error: parsed.error.message }, 400);
          }

          const controller = new AbortController();
          activeAbort = controller;
          void runHarvestSession(repo, browser, {
            windowLabel: "manual",
            feedModeOverride: parsed.data.feed_mode as FeedMode | undefined,
            postCapOverride: parsed.data.session_post_cap,
            signal: controller.signal,
          }).finally(() => {
            if (activeAbort === controller) {
              activeAbort = null;
            }
          });

          return json({ ok: true, started: true }, 202);
        }

        if (req.method === "POST" && pathname === "/sessions/bootstrap") {
          const running = await repo.getRunningSession();
          if (running) {
            return json({ error: "A session is already running.", session_id: running.id }, 409);
          }

          const controller = new AbortController();
          activeAbort = controller;
          void runBootstrapSession(repo, browser, controller.signal)
            .catch((err) => {
              console.error(
                "[control-server] bootstrap background error:",
                err instanceof Error ? err.message : String(err),
              );
            })
            .finally(() => {
              if (activeAbort === controller) {
                activeAbort = null;
              }
            });

          return json({ ok: true, started: true }, 202);
        }

        if (req.method === "POST" && pathname === "/sessions/abort") {
          if (activeAbort) {
            activeAbort.abort();
            return json({ ok: true, aborted: true });
          }
          return json({ ok: true, aborted: false });
        }

        if (req.method === "POST" && pathname === "/jobs/brief") {
          const brief = await runBriefJob(repo, null);
          return json({ ok: true, brief });
        }

        if (req.method === "POST" && pathname === "/jobs/audit") {
          const result = await runAuditJob(repo);
          return json({ ok: true, ...result });
        }

        return json({ error: "Not found" }, 404);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        console.error(`[control-server] ${req.method} ${pathname} error:`, message);
        return json({ error: message }, 500);
      }
    },
  });

  console.log(`[control-server] listening on :${port}`);

  return {
    stop: () => server.stop(true),
    abortActiveSession: () => activeAbort?.abort(),
  };
}
