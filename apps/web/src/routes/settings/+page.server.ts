import { hasEncryptionKey, sanitizeSettingsResponse } from "$lib/server/credentials";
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

  const { credentials, ...safeSettings } = sanitizeSettingsResponse(settings);

  return {
    settings: safeSettings,
    credentials,
    hasEncryptionKey: hasEncryptionKey(),
    activeProfile,
    profileHistory,
    parserMappings,
  };
};
