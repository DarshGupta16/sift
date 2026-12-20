import { json } from "@sveltejs/kit";
import { createJevScorer } from "$lib/server/jev";
import { createLlmClient } from "$lib/server/llm";
import { getRepo } from "$lib/server/repo";
import type { RequestHandler } from "./$types";

export const POST: RequestHandler = async () => {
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
    jevCheck,
    llm.testSlot("strong"),
    llm.testSlot("audit"),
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
