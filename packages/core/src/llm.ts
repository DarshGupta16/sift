import type { z } from "zod";
import { checkCnlViolations } from "./cnl";
import type { UsageOperation } from "./constants";
import type { ModelPricingMap, ResolvedCredentials, SiftRepository } from "./types";
import { estimateCostUsd } from "./usage";

export type LlmSlot = "strong" | "audit";

export interface LlmTransportRequest {
  url: string;
  apiKey: string;
  model: string;
  messages: Array<{ role: "system" | "user" | "assistant"; content: string }>;
  temperature: number;
  jsonMode: boolean;
  reasoningEffort?: string;
  timeoutMs?: number;
}

export interface LlmTransportResponse {
  content: string;
  inputTokens: number;
  outputTokens: number;
}

export type LlmTransport = (req: LlmTransportRequest) => Promise<LlmTransportResponse>;

export interface LlmCallOptions<T> {
  slot: LlmSlot;
  operation: UsageOperation;
  system: string;
  user: string;
  schema: z.ZodType<T>;
  temperature?: number;
  sessionId?: string | null;
  checkCnlField?: (parsed: T) => string | null;
  timeoutMs?: number;
}

function stripMarkdownFences(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*\n?([\s\S]*?)\n?```$/i);
  if (fenced) {
    return fenced[1].trim();
  }
  return trimmed;
}

function extractFirstJsonObject(raw: string): string {
  const cleaned = stripMarkdownFences(raw);
  if (cleaned.startsWith("{") || cleaned.startsWith("[")) {
    return cleaned;
  }
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start >= 0 && end > start) {
    return cleaned.slice(start, end + 1);
  }
  return cleaned;
}

/**
 * @arch-archetype service
 * @arch-summary Executes OpenAI-compatible chat completion requests against the configured base URL. Omits temperature when reasoning_effort runs active and enforces a 60-second abort timeout. Throws on non-2xx HTTP responses.
 * @arch-assumes Endpoint implements /chat/completions and accepts Bearer authorization.
 */
export const fetchLlmTransport: LlmTransport = async (req) => {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (req.apiKey) {
    headers.Authorization = `Bearer ${req.apiKey}`;
  }

  const reasoningEffort = req.reasoningEffort?.trim() || "";
  const body: Record<string, unknown> = {
    model: req.model,
    messages: req.messages,
  };
  if (reasoningEffort) {
    body.reasoning_effort = reasoningEffort;
  }
  // Reasoning models reject explicit `temperature` unless reasoning is disabled ("none").
  if (!reasoningEffort || reasoningEffort === "none") {
    body.temperature = req.temperature;
  }
  if (req.jsonMode) {
    body.response_format = { type: "json_object" };
  }

  const response = await fetch(req.url, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(req.timeoutMs ?? 60_000),
  });

  if (!response.ok) {
    const errorText = await response.text().catch(() => "");
    throw new Error(`LLM request failed (${response.status}): ${errorText.slice(0, 300)}`);
  }

  const payload = (await response.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
    usage?: { prompt_tokens?: number; completion_tokens?: number };
  };

  return {
    content: payload.choices?.[0]?.message?.content ?? "",
    inputTokens: payload.usage?.prompt_tokens ?? 0,
    outputTokens: payload.usage?.completion_tokens ?? 0,
  };
};

export interface LlmClientOptions {
  credentials: ResolvedCredentials;
  repo: SiftRepository;
  pricing: ModelPricingMap;
  transport?: LlmTransport;
}

/**
 * Dual-slot OpenAI-compatible LLM client.
 * - `audit` slot routes to `llm_audit_model` (and optional override base URL/key)
 * - `strong` slot routes to `llm_strong_model`
 * Logs every call into `usage_logs` with write-time cost snapshotting.
 */
export class LlmClient {
  private readonly credentials: ResolvedCredentials;
  private readonly repo: SiftRepository;
  private readonly pricing: ModelPricingMap;
  private readonly transport: LlmTransport;

  constructor(options: LlmClientOptions) {
    this.credentials = options.credentials;
    this.repo = options.repo;
    this.pricing = options.pricing;
    this.transport = options.transport ?? fetchLlmTransport;
  }

  private resolveSlot(slot: LlmSlot): {
    url: string;
    apiKey: string;
    model: string;
    reasoningEffort: string;
  } {
    if (slot === "audit") {
      return {
        url: `${this.credentials.llmAuditBaseUrl.replace(/\/+$/, "")}/chat/completions`,
        apiKey: this.credentials.llmAuditApiKey,
        model: this.credentials.llmAuditModel,
        reasoningEffort: this.credentials.llmAuditReasoningEffort,
      };
    }
    return {
      url: `${this.credentials.llmBaseUrl.replace(/\/+$/, "")}/chat/completions`,
      apiKey: this.credentials.llmApiKey,
      model: this.credentials.llmStrongModel,
      reasoningEffort: this.credentials.llmStrongReasoningEffort,
    };
  }

  private async logCall(
    operation: UsageOperation,
    model: string,
    inputTokens: number,
    outputTokens: number,
    sessionId: string | null,
  ): Promise<void> {
    await this.repo.recordUsage({
      session_id: sessionId,
      provider: "llm",
      model,
      operation,
      input_tokens: inputTokens,
      output_tokens: outputTokens,
      estimated_cost_usd: estimateCostUsd(model, inputTokens, outputTokens, this.pricing),
    });
  }

  async callStructured<T>(options: LlmCallOptions<T>): Promise<T> {
    const slotConfig = this.resolveSlot(options.slot);
    const messages: LlmTransportRequest["messages"] = [
      { role: "system", content: options.system },
      { role: "user", content: options.user },
    ];

    let lastError: Error | null = null;

    for (let attempt = 0; attempt < 2; attempt++) {
      const response = await this.transport({
        url: slotConfig.url,
        apiKey: slotConfig.apiKey,
        model: slotConfig.model,
        messages,
        temperature: options.temperature ?? 0.2,
        jsonMode: true,
        reasoningEffort: slotConfig.reasoningEffort,
        timeoutMs: options.timeoutMs ?? 60_000,
      });

      await this.logCall(
        options.operation,
        slotConfig.model,
        response.inputTokens,
        response.outputTokens,
        options.sessionId ?? null,
      );

      try {
        const jsonText = extractFirstJsonObject(response.content);
        const parsedJson: unknown = JSON.parse(jsonText);
        const validated = options.schema.parse(parsedJson);

        if (options.checkCnlField) {
          const cnlText = options.checkCnlField(validated);
          if (cnlText) {
            const cnl = checkCnlViolations(cnlText);
            if (!cnl.valid) {
              if (attempt === 0) {
                messages.push(
                  { role: "assistant", content: response.content },
                  {
                    role: "user",
                    content: `Rewrite your JSON to remove E-Prime "to be" verbs (${cnl.violations.join(", ")}) from the instructions. Keep active voice and return strict JSON only.`,
                  },
                );
                continue;
              }
              throw new Error(
                `LLM output still violated E-Prime CNL after retry: ${cnl.violations.join(", ")}`,
              );
            }
          }
        }

        return validated;
      } catch (err) {
        lastError = err instanceof Error ? err : new Error(String(err));
        if (attempt === 0) {
          messages.push(
            { role: "assistant", content: response.content },
            {
              role: "user",
              content: `Your response failed JSON schema validation (${lastError.message}). Return ONLY valid JSON matching the requested schema.`,
            },
          );
        }
      }
    }

    throw lastError ?? new Error(`LLM call ${options.operation} failed validation.`);
  }

  /**
   * Minimal connectivity test for onboarding/settings.
   */
  async testSlot(slot: LlmSlot): Promise<{ ok: boolean; model: string; error?: string }> {
    const slotConfig = this.resolveSlot(slot);
    try {
      await this.transport({
        url: slotConfig.url,
        apiKey: slotConfig.apiKey,
        model: slotConfig.model,
        messages: [
          { role: "system", content: "Reply with the word ok." },
          { role: "user", content: "ping" },
        ],
        temperature: 0,
        jsonMode: false,
        reasoningEffort: slotConfig.reasoningEffort,
        timeoutMs: 15_000,
      });
      return { ok: true, model: slotConfig.model };
    } catch (err) {
      return {
        ok: false,
        model: slotConfig.model,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }
}
