import { json } from "@sveltejs/kit";
import { createJevScorer } from "$lib/server/jev";
import { createLlmClient } from "$lib/server/llm";
import { getRepo } from "$lib/server/repo";
import type { RequestHandler } from "./$types";

const PROBE_TIMEOUT_MS = 15_000;

function withTimeout<T>(promise: Promise<T>, label: string, fallback: T): Promise<T> {
  return new Promise<T>((resolve) => {
    const timer = setTimeout(() => {
      console.warn(`[test-connections] ${label} probe timed out after ${PROBE_TIMEOUT_MS}ms`);
      resolve(fallback);
    }, PROBE_TIMEOUT_MS);
    promise
      .then((val) => resolve(val))
      .catch((err) => {
        console.warn(`[test-connections] ${label} probe failed:`, err);
        resolve(fallback);
      })
      .finally(() => clearTimeout(timer));
  });
}

/**
 * @arch-archetype controller
 * @arch-summary Tests live connectivity for Jev, llm_strong_model, and llm_audit_model in parallel during onboarding. Returns per-provider ok flags, model IDs, and truncated error messages.
 * @arch-assumes Credentials exist in PocketBase settings or .env fallback.
 */
export const POST: RequestHandler = async () => {
  // @arch-flow-step [AWAIT] Runs Jev, strong LLM, and audit LLM connection probes in parallel via Promise.all.
  const repo = await getRepo();

  const jevCheck = (async () => {
    try {
      const scorer = await createJevScorer(repo);
      const res = await scorer.testConnection();
      return {
        ok: res.ok,
        model: res.model,
        message: res.ok ? `Connected (${res.model})` : res.error || "Jev request failed",
      };
    } catch (err) {
      return {
        ok: false,
        model: "",
        message: err instanceof Error ? err.message.slice(0, 160) : "Jev not configured",
      };
    }
  })();

  const llm = await createLlmClient(repo);
  const [jev, strong, audit] = await Promise.all([
    withTimeout(jevCheck, "Jev", {
      ok: false,
      model: "",
      message: "Jev connection test timed out or failed.",
    }),
    withTimeout(llm.testSlot("strong"), "Strong", {
      ok: false,
      model: "",
      error: "Strong connection test timed out or failed.",
    }),
    withTimeout(llm.testSlot("audit"), "Audit", {
      ok: false,
      model: "",
      error: "Audit connection test timed out or failed.",
    }),
  ]);

  const llm_strong = {
    ok: strong.ok,
    model: strong.model,
    message: strong.ok ? `Connected (${strong.model})` : strong.error || "Strong slot failed",
  };
  const llm_audit = {
    ok: audit.ok,
    model: audit.model,
    message: audit.ok ? `Connected (${audit.model})` : audit.error || "Audit slot failed",
  };

  return json({ ok: jev.ok && llm_strong.ok && llm_audit.ok, jev, llm_strong, llm_audit });
};
