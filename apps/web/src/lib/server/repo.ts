import { ensurePocketBaseSchema, PocketBaseRepository, type SiftRepository } from "@sift/core";
import PocketBase from "pocketbase";

const PB_URL = (process.env.PB_URL || "http://pocketbase:8090").replace(/\/+$/, "");
const PB_ADMIN_EMAIL = process.env.PB_ADMIN_EMAIL || "admin@sift.local";
const PB_ADMIN_PASSWORD = process.env.PB_ADMIN_PASSWORD || "";

let pbInstance: PocketBase | null = null;
let repoInstance: SiftRepository | null = null;
let initPromise: Promise<{ pb: PocketBase; repo: SiftRepository }> | null = null;

async function connectPocketBase(): Promise<{ pb: PocketBase; repo: SiftRepository }> {
  const pb = new PocketBase(PB_URL);
  pb.autoCancellation(false);

  if (PB_ADMIN_PASSWORD) {
    await pb.collection("_superusers").authWithPassword(PB_ADMIN_EMAIL, PB_ADMIN_PASSWORD);
  }

  await ensurePocketBaseSchema(pb);
  const repo = new PocketBaseRepository(pb);
  await repo.getSettings();

  pbInstance = pb;
  repoInstance = repo;
  return { pb, repo };
}

/**
 * Returns the singleton authenticated PocketBase client and typed SiftRepository.
 */
export async function getPocketBaseClient(): Promise<PocketBase> {
  if (pbInstance?.authStore.isValid) {
    return pbInstance;
  }
  if (!initPromise) {
    initPromise = connectPocketBase().finally(() => {
      initPromise = null;
    });
  }
  const { pb } = await initPromise;
  return pb;
}

export async function getRepo(): Promise<SiftRepository> {
  if (repoInstance && pbInstance?.authStore.isValid) {
    return repoInstance;
  }
  if (!initPromise) {
    initPromise = connectPocketBase().finally(() => {
      initPromise = null;
    });
  }
  const { repo } = await initPromise;
  return repo;
}

export async function checkPocketBaseHealth(): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await fetch(`${PB_URL}/api/health`, {
      signal: AbortSignal.timeout(3000),
    });
    return { ok: res.ok };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Unreachable" };
  }
}
