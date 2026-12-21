import { hasEncryptionKey, sanitizeSettingsResponse } from "$lib/server/credentials";
import { checkPocketBaseHealth, getRepo } from "$lib/server/repo";
import { workerClient } from "$lib/server/worker-client";
import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = async () => {
  const [pbHealth, workerStatus, repo] = await Promise.all([
    checkPocketBaseHealth(),
    workerClient.getStatus(),
    getRepo(),
  ]);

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
};
