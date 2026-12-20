import { getMaskedCredentials, hasEncryptionKey } from "$lib/server/credentials";
import { getRepo } from "$lib/server/repo";
import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = async () => {
  const repo = await getRepo();
  const [settings, activeProfile, profileHistory, parserMappings] = await Promise.all([
    repo.getSettings(),
    repo.getActiveTasteProfile(),
    repo.listTasteProfiles(),
    repo.listParserMappings(),
  ]);

  const {
    typesafe_api_key_enc: _t,
    llm_api_key_enc: _l,
    llm_audit_api_key_enc: _a,
    ...safeSettings
  } = settings;

  return {
    settings: safeSettings,
    credentials: getMaskedCredentials(settings),
    hasEncryptionKey: hasEncryptionKey(),
    activeProfile,
    profileHistory,
    parserMappings,
  };
};
