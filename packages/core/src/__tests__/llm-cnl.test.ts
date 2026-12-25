import { describe, expect, test } from "bun:test";
import { checkCnlViolations } from "../cnl";
import { DEFAULT_MODEL_PRICING } from "../defaults";
import { LlmClient } from "../llm";
import { MemoryRepository } from "../memory-repository";
import { llmAuditGateOutputSchema, llmProfileOutputSchema } from "../schemas";
import type { ResolvedCredentials } from "../types";

const CREDS: ResolvedCredentials = {
  typesafeApiKey: "",
  typesafeBaseUrl: "https://api.typesafe.ai",
  typesafeSource: "none",
  llmBaseUrl: "https://strong.example/v1",
  llmApiKey: "strong-key",
  llmSource: "env",
  llmAuditBaseUrl: "https://audit.example/v1",
  llmAuditApiKey: "audit-key",
  llmAuditSource: "env",
  jevModel: "jev-latest",
  llmAuditModel: "gpt-4o-mini",
  llmStrongModel: "gpt-4o",
  llmAuditReasoningEffort: "low",
  llmStrongReasoningEffort: "high",
};

describe("cnl & llm client", () => {
  test("checkCnlViolations catches to-be verbs and passes E-Prime", () => {
    expect(checkCnlViolations("The post is insightful and was written well.").valid).toBe(false);
    expect(checkCnlViolations("The post is insightful.").violations).toContain("is");
    expect(
      checkCnlViolations("The post presents original benchmarks, source code, or explanations.")
        .valid,
    ).toBe(true);
  });

  test("LlmClient routes audit slot separately, strips JSON fences, and records usage", async () => {
    const repo = new MemoryRepository();
    const seenUrls: string[] = [];

    const client = new LlmClient({
      credentials: CREDS,
      repo,
      pricing: DEFAULT_MODEL_PRICING,
      transport: async (req) => {
        seenUrls.push(req.url);
        return {
          content:
            '```json\n{"should_update": false, "rationale": "Feedback repeats existing rules."}\n```',
          inputTokens: 200,
          outputTokens: 50,
        };
      },
    });

    const out = await client.callStructured({
      slot: "audit",
      operation: "llm_audit_gate",
      system: "Check feedback.",
      user: "No new preference.",
      schema: llmAuditGateOutputSchema,
    });

    expect(out.should_update).toBe(false);
    expect(seenUrls).toEqual(["https://audit.example/v1/chat/completions"]);

    const logs = await repo.listUsageLogs();
    expect(logs).toHaveLength(1);
    expect(logs[0].operation).toBe("llm_audit_gate");
    expect(logs[0].model).toBe("gpt-4o-mini");
  });

  test("LlmClient performs single soft retry on CNL violation", async () => {
    const repo = new MemoryRepository();
    let calls = 0;

    const client = new LlmClient({
      credentials: CREDS,
      repo,
      pricing: DEFAULT_MODEL_PRICING,
      transport: async () => {
        calls += 1;
        if (calls === 1) {
          return {
            content: JSON.stringify({
              human_summary: "Focuses on systems engineering posts.",
              telegraphic_instructions: "The post is a deep systems article.",
              audit_diff_note: "initial",
            }),
            inputTokens: 100,
            outputTokens: 40,
          };
        }
        return {
          content: JSON.stringify({
            human_summary: "Focuses on systems engineering posts.",
            telegraphic_instructions: "The post presents deep systems mechanics.",
            audit_diff_note: "cnl retry",
          }),
          inputTokens: 120,
          outputTokens: 45,
        };
      },
    });

    const out = await client.callStructured({
      slot: "strong",
      operation: "llm_bootstrap_compile",
      system: "Compile profile.",
      user: "Samples...",
      schema: llmProfileOutputSchema,
      checkCnlField: (p) => p.telegraphic_instructions,
    });

    expect(calls).toBe(2);
    expect(checkCnlViolations(out.telegraphic_instructions).valid).toBe(true);
    expect(await repo.listUsageLogs()).toHaveLength(2);
  });

  test("LlmClient passes per-slot reasoningEffort to transport", async () => {
    const repo = new MemoryRepository();
    const seen: Array<{ model: string; effort?: string }> = [];

    const client = new LlmClient({
      credentials: CREDS,
      repo,
      pricing: DEFAULT_MODEL_PRICING,
      transport: async (req) => {
        seen.push({ model: req.model, effort: req.reasoningEffort });
        return {
          content: JSON.stringify({ should_update: false, rationale: "ok" }),
          inputTokens: 10,
          outputTokens: 5,
        };
      },
    });

    await client.callStructured({
      slot: "audit",
      operation: "llm_audit_gate",
      system: "Check",
      user: "Check",
      schema: llmAuditGateOutputSchema,
    });
    await client.callStructured({
      slot: "strong",
      operation: "llm_audit_gate",
      system: "Check",
      user: "Check",
      schema: llmAuditGateOutputSchema,
    });

    expect(seen).toEqual([
      { model: "gpt-4o-mini", effort: "low" },
      { model: "gpt-4o", effort: "high" },
    ]);
  });

  test("LlmClient forwards custom timeoutMs and defaults to 60_000", async () => {
    const repo = new MemoryRepository();
    const timeouts: Array<number | undefined> = [];

    const client = new LlmClient({
      credentials: CREDS,
      repo,
      pricing: DEFAULT_MODEL_PRICING,
      transport: async (req) => {
        timeouts.push(req.timeoutMs);
        return {
          content: JSON.stringify({ should_update: false, rationale: "ok" }),
          inputTokens: 10,
          outputTokens: 5,
        };
      },
    });

    await client.callStructured({
      slot: "audit",
      operation: "llm_audit_gate",
      system: "Check",
      user: "Check",
      schema: llmAuditGateOutputSchema,
    });
    await client.callStructured({
      slot: "strong",
      operation: "llm_digest_synthesis",
      system: "Synthesize",
      user: "Synthesize",
      schema: llmAuditGateOutputSchema,
      timeoutMs: 180_000,
    });

    expect(timeouts).toEqual([60_000, 180_000]);
  });
});
