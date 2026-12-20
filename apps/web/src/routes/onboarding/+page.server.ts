import { getMaskedCredentials, hasEncryptionKey } from "$lib/server/credentials";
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

  const {
    typesafe_api_key_enc: _t,
    llm_api_key_enc: _l,
    llm_audit_api_key_enc: _a,
    ...safeSettings
  } = settings;

  return {
    pbHealth,
    workerStatus,
    settings: safeSettings,
    credentials: getMaskedCredentials(settings),
    hasEncryptionKey: hasEncryptionKey(),
    activeProfile,
    rules,
  };
};
