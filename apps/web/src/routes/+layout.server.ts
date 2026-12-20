import { redirect } from "@sveltejs/kit";
import { getMaskedCredentials, hasEncryptionKey } from "$lib/server/credentials";
import { getRepo } from "$lib/server/repo";
import type { LayoutServerLoad } from "./$types";

export const load: LayoutServerLoad = async ({ url }) => {
  try {
    const repo = await getRepo();
    const [settings, runningSession, recentSessions] = await Promise.all([
      repo.getSettings(),
      repo.getRunningSession(),
      repo.listSessions(1),
    ]);

    if (!settings.onboarding_completed && url.pathname === "/") {
      throw redirect(302, "/onboarding");
    }

    const latestSession = recentSessions[0] ?? null;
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
      runningSession,
      latestSession,
      pbReady: true,
    };
  } catch (err) {
    if (err && typeof err === "object" && "status" in err && "location" in err) {
      throw err;
    }
    return {
      settings: null,
      credentials: null,
      hasEncryptionKey: hasEncryptionKey(),
      runningSession: null,
      latestSession: null,
      pbReady: false,
      pbError: err instanceof Error ? err.message : "PocketBase unavailable",
    };
  }
};
