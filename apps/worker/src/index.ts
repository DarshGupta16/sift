import { ensurePocketBaseSchema, PocketBaseRepository } from "@sift/core";
import PocketBase from "pocketbase";
import { BrowserManager } from "./browser";
import { loadWorkerConfig } from "./config";
import { startControlServer } from "./control-server";
import { SessionCoordinator } from "./coordinator";
import { runHarvestSession } from "./harvester";
import { runArticleFetcherJob } from "./jobs/article-fetcher";
import { pollPendingAuditBatchIfDue, runAuditJob } from "./jobs/audit-job";
import { runPrunerJob } from "./jobs/pruner";
import { runScorerRetryJob } from "./jobs/scorer-retry";
import { startSchedulerLoop } from "./scheduler";

async function connectPocketBase(pbUrl: string, email: string, password: string) {
  const maxAttempts = 20;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const pb = new PocketBase(pbUrl);
      pb.autoCancellation(false);
      await pb.collection("_superusers").authWithPassword(email, password);
      await ensurePocketBaseSchema(pb);
      console.log("[worker] connected to PocketBase and verified schema.");
      return pb;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.warn(`[worker] PocketBase connect attempt ${attempt}/${maxAttempts}: ${message}`);
      if (attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, 2000));
      }
    }
  }
  throw new Error(`Failed to connect to PocketBase at ${pbUrl} after ${maxAttempts} attempts.`);
}

/**
 * @arch-archetype worker
 * @arch-summary Connects to PocketBase, reconciles stale sessions, and starts the control server, circadian scheduler, and background job timers. Retries PocketBase connection up to 20 times before throwing. Handles SIGTERM and SIGINT by stopping timers, aborting active sessions, and closing Chromium.
 * @arch-assumes PocketBase superuser credentials exist in worker environment config.
 */
async function main() {
  // @arch-flow-step [AWAIT] Loads worker config, connects to PocketBase, and reconciles any crashed running sessions to failed.
  const config = loadWorkerConfig();
  const pb = await connectPocketBase(config.pbUrl, config.pbAdminEmail, config.pbAdminPassword);
  const repo = new PocketBaseRepository(pb);

  const reconciled = await repo.reconcileStaleRunningSessions();
  if (reconciled > 0) {
    console.log(`[worker] reconciled ${reconciled} stale running session(s) to failed.`);
  }

  // @arch-flow-step Instantiates BrowserManager, SessionCoordinator, and starts the internal HTTP control server.
  const browser = new BrowserManager(config.chromeProfileDir, repo);
  const coordinator = new SessionCoordinator();
  const control = startControlServer({
    port: config.internalPort,
    repo,
    browser,
    coordinator,
    controlToken: config.workerControlToken,
  });

  // @arch-flow-step Starts circadian scheduler loop; acquires single-browser lock before running scheduled harvest or nightly maintenance.
  const stopScheduler = startSchedulerLoop(repo, {
    isBusy: () => coordinator.isBusy(),
    onRunWindow: async (win) => {
      // @arch-flow-step [LOCK] Attempts synchronous coordinator lock acquisition; returns false when another session holds the browser.
      const slot = coordinator.tryAcquire("scheduled");
      if (!slot) {
        return false;
      }
      let sessionCreated = false;
      try {
        // @arch-flow-step [AWAIT] Executes bounded harvest session for the due circadian window and binds session ID to coordinator.
        console.log(`[scheduler] starting scheduled window "${win.label}" (${win.id})`);
        const session = await runHarvestSession(repo, browser, {
          windowLabel: win.id,
          signal: slot.controller.signal,
          waitIfPaused: () => coordinator.waitIfPaused(slot.controller),
          onSessionCreated: (id) => {
            sessionCreated = true;
            coordinator.setSessionId(slot.controller, id);
          },
        });
        if (session.status === "aborted") return "aborted";
        if (session.status === "completed" || session.status === "failed") return true;
        if (session.status === "auth_required") return false;
        return false;
      } catch (err) {
        if (!sessionCreated) {
          throw err;
        }
        console.error(`[scheduler] scheduled window "${win.id}" error:`, err);
        return true;
      } finally {
        // @arch-flow-step [LOCK] Releases coordinator lock after scheduled harvest completes or fails.
        coordinator.release(slot.controller);
      }
    },
    onNightlyMaintenance: async () => {
      await runAuditJob(repo).catch((err) => console.error("[audit-job] error:", err));
      await runPrunerJob(repo).catch((err) => console.error("[pruner] error:", err));
    },
  });

  // @arch-flow-step [SHARED STATE] Schedules 60s scorer-retry and 45s article-fetcher intervals with in-flight overlap guards.
  let scorerRetryRunning = false;
  const retryTimer = setInterval(() => {
    if (scorerRetryRunning) return;
    scorerRetryRunning = true;
    void runScorerRetryJob(repo)
      .catch((err) => console.error("[scorer-retry] error:", err))
      .finally(() => {
        scorerRetryRunning = false;
      });
  }, 60_000);

  let articleFetcherRunning = false;
  const articleTimer = setInterval(() => {
    if (articleFetcherRunning) return;
    articleFetcherRunning = true;
    void runArticleFetcherJob(repo)
      .catch((err) => console.error("[article-fetcher] error:", err))
      .finally(() => {
        articleFetcherRunning = false;
      });
  }, 45_000);

  // @arch-flow-step [SHARED STATE] Polls pending OpenAI audit batches every 15 minutes so completed batches apply before the next 03:30 run.
  let auditPollRunning = false;
  const auditPollTimer = setInterval(() => {
    if (auditPollRunning) return;
    auditPollRunning = true;
    void pollPendingAuditBatchIfDue(repo)
      .catch((err) => console.error("[audit-poll] error:", err))
      .finally(() => {
        auditPollRunning = false;
      });
  }, 15 * 60_000);

  // @arch-flow-step Registers SIGTERM/SIGINT shutdown handler to stop scheduler, clear timers, abort active session, and close Chromium.
  let shuttingDown = false;
  const shutdown = async () => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log("[worker] shutting down...");
    stopScheduler();
    clearInterval(retryTimer);
    clearInterval(articleTimer);
    clearInterval(auditPollTimer);
    control.abortActiveSession();
    const waitDeadline = Date.now() + 10_000;
    while (coordinator.isBusy() && Date.now() < waitDeadline) {
      await new Promise((r) => setTimeout(r, 100));
    }
    control.stop();
    await browser.close();
    process.exit(0);
  };

  process.on("SIGTERM", () => void shutdown());
  process.on("SIGINT", () => void shutdown());
}

void main();
