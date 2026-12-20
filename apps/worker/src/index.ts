import { ensurePocketBaseSchema, PocketBaseRepository } from "@sift/core";
import PocketBase from "pocketbase";
import { BrowserManager } from "./browser";
import { loadWorkerConfig } from "./config";
import { startControlServer } from "./control-server";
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
  const control = startControlServer({
    port: config.internalPort,
    repo,
    browser,
  });

  const stopScheduler = startSchedulerLoop(repo, {
    onRunWindow: async (win) => {
      console.log(`[scheduler] starting scheduled window "${win.label}" (${win.id})`);
      await runHarvestSession(repo, browser, { windowLabel: win.id });
    },
    onNightlyMaintenance: async () => {
      await runAuditJob(repo).catch((err) => console.error("[audit-job] error:", err));
      await runPrunerJob(repo).catch((err) => console.error("[pruner] error:", err));
    },
  });

  const retryTimer = setInterval(() => {
    void runScorerRetryJob(repo).catch((err) => console.error("[scorer-retry] error:", err));
  }, 60_000);

  const articleTimer = setInterval(() => {
    void runArticleFetcherJob(repo).catch((err) => console.error("[article-fetcher] error:", err));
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
