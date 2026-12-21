export interface WorkerConfig {
  pbUrl: string;
  pbAdminEmail: string;
  pbAdminPassword: string;
  siftEncryptionKey: string;
  internalPort: number;
  workerControlToken: string;
  chromeProfileDir: string;
  timezone: string;
}

/**
 * Loads typed worker environment configuration with safe defaults.
 */
export function loadWorkerConfig(env: NodeJS.ProcessEnv = process.env): WorkerConfig {
  const portRaw = Number.parseInt(env.WORKER_INTERNAL_PORT ?? "4100", 10);
  return {
    pbUrl: (env.PB_URL ?? "http://pocketbase:8090").replace(/\/+$/, ""),
    pbAdminEmail: env.PB_ADMIN_EMAIL ?? "admin@sift.local",
    pbAdminPassword: env.PB_ADMIN_PASSWORD ?? "",
    siftEncryptionKey: env.SIFT_ENCRYPTION_KEY ?? "",
    internalPort: Number.isFinite(portRaw) && portRaw > 0 ? portRaw : 4100,
    workerControlToken: env.WORKER_CONTROL_TOKEN ?? "",
    chromeProfileDir: env.CHROME_PROFILE_DIR ?? "/data/chrome-profile",
    timezone: env.TZ ?? "UTC",
  };
}
