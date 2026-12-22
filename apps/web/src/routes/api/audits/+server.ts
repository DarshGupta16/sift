import { json } from "@sveltejs/kit";
import { loadAuditOverview } from "$lib/server/audits";
import type { RequestHandler } from "./$types";

export const GET: RequestHandler = async () => {
  try {
    const overview = await loadAuditOverview();
    return json(overview);
  } catch (err) {
    return json(
      { error: err instanceof Error ? err.message : "Failed to load audit overview." },
      { status: 500 },
    );
  }
};
