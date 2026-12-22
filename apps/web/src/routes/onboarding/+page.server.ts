import { hasEncryptionKey, sanitizeSettingsResponse } from "$lib/server/credentials";
import { checkPocketBaseHealth, getRepo } from "$lib/server/repo";
import { workerClient } from "$lib/server/worker-client";
import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = async () => {
  const [pbHealth, workerStatus] = await Promise.all([
    checkPocketBaseHealth(),
    workerClient.getStatus(),
  ]);

  try {
    const repo = await getRepo();
    const [settings, activeProfile, rules] = await Promise.all([
      repo.getSettings(),
      repo.getActiveTasteProfile(),
      repo.listWatchlistRules(false),
    ]);

    const { credentials, ...safeSettings } = sanitizeSettingsResponse(settings);

    return {
      pbHealth,
      workerStatus,
      settings: safeSettings,
      credentials,
      hasEncryptionKey: hasEncryptionKey(),
      activeProfile,
      rules,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : "PocketBase unavailable";
    return {
      pbHealth: { ok: false, error: message },
      workerStatus,
      settings: null,
      credentials: null,
      hasEncryptionKey: hasEncryptionKey(),
      activeProfile: null,
      rules: [],
    };
  }
};
