import { ensurePocketBaseSchema, PocketBaseRepository } from "@sift/core";
import PocketBase from "pocketbase";
import { BrowserManager } from "./browser";
import { loadWorkerConfig } from "./config";
import { startControlServer } from "./control-server";
import { SessionCoordinator } from "./coordinator";
import { runHarvestSession } from "./harvester";
import { runArticleFetcherJob } from "./jobs/article-fetcher";
import { runAuditJob } from "./jobs/audit-job";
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
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
  throw new Error(`Failed to connect to PocketBase at ${pbUrl} after ${maxAttempts} attempts.`);
}

async function main() {
  const config = loadWorkerConfig();
  const pb = await connectPocketBase(config.pbUrl, config.pbAdminEmail, config.pbAdminPassword);
  const repo = new PocketBaseRepository(pb);

  const reconciled = await repo.reconcileStaleRunningSessions();
  if (reconciled > 0) {
    console.log(`[worker] reconciled ${reconciled} stale running session(s) to failed.`);
  }

  const browser = new BrowserManager(config.chromeProfileDir, repo);
  const coordinator = new SessionCoordinator();
  const control = startControlServer({
    port: config.internalPort,
    repo,
    browser,
    coordinator,
    controlToken: config.workerControlToken,
  });

  const stopScheduler = startSchedulerLoop(repo, {
    isBusy: () => coordinator.isBusy(),
    onRunWindow: async (win) => {
      const slot = coordinator.tryAcquire("scheduled");
      if (!slot) {
        return false;
      }
      let sessionCreated = false;
      try {
        console.log(`[scheduler] starting scheduled window "${win.label}" (${win.id})`);
        await runHarvestSession(repo, browser, {
          windowLabel: win.id,
          signal: slot.controller.signal,
          onSessionCreated: (id) => {
            sessionCreated = true;
            coordinator.setSessionId(slot.controller, id);
          },
        });
        return true;
      } catch (err) {
        if (!sessionCreated) {
          throw err;
        }
        console.error(`[scheduler] scheduled window "${win.id}" error:`, err);
        return true;
      } finally {
        coordinator.release(slot.controller);
      }
    },
    onNightlyMaintenance: async () => {
      await runAuditJob(repo).catch((err) => console.error("[audit-job] error:", err));
      await runPrunerJob(repo).catch((err) => console.error("[pruner] error:", err));
    },
  });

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

  const shutdown = async () => {
    console.log("[worker] shutting down...");
    stopScheduler();
    clearInterval(retryTimer);
    clearInterval(articleTimer);
    control.abortActiveSession();
    control.stop();
    await browser.close();
    process.exit(0);
  };

  process.on("SIGTERM", () => void shutdown());
  process.on("SIGINT", () => void shutdown());
}

void main();
