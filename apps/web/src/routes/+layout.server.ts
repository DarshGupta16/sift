import { isRedirect, redirect } from "@sveltejs/kit";
import { hasEncryptionKey, sanitizeSettingsResponse } from "$lib/server/credentials";
import { getRepo } from "$lib/server/repo";
import type { LayoutServerLoad } from "./$types";

export const load: LayoutServerLoad = async ({ url }) => {
  try {
    const repo = await getRepo();
    const [settings, runningSession, recentSessions, collections, postCollectionMap] =
      await Promise.all([
        repo.getSettings(),
        repo.getRunningSession(),
        repo.listSessions(1),
        repo.listCollections(),
        repo.getPostCollectionMap(),
      ]);

    if (
      !settings.onboarding_completed &&
      !url.pathname.startsWith("/onboarding") &&
      !url.pathname.startsWith("/api/")
    ) {
      throw redirect(302, "/onboarding");
    }

    const latestSession = recentSessions[0] ?? null;
    const { credentials, ...safeSettings } = sanitizeSettingsResponse(settings);

    return {
      settings: safeSettings,
      credentials,
      hasEncryptionKey: hasEncryptionKey(),
      runningSession,
      latestSession,
      collections,
      postCollectionMap,
      pbReady: true,
    };
  } catch (err) {
    if (isRedirect(err)) {
      throw err;
    }
    return {
      settings: null,
      credentials: null,
      hasEncryptionKey: hasEncryptionKey(),
      runningSession: null,
      latestSession: null,
      collections: [],
      postCollectionMap: {},
      pbReady: false,
      pbError: err instanceof Error ? err.message : "PocketBase unavailable",
    };
  }
};
