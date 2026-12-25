export interface OpenAiBatchObject {
  id: string;
  object?: string;
  endpoint: string;
  input_file_id: string;
  completion_window: string;
  status:
    | "validating"
    | "failed"
    | "in_progress"
    | "finalizing"
    | "completed"
    | "expired"
    | "cancelling"
    | "cancelled";
  output_file_id?: string | null;
  error_file_id?: string | null;
  errors?: { data?: Array<{ message?: string }> } | null;
}

export interface OpenAiBatchRequestLine {
  custom_id: string;
  method: "POST";
  url: "/v1/chat/completions";
  body: Record<string, unknown>;
}

export interface OpenAiBatchOutputResult {
  content: string;
  inputTokens: number;
  outputTokens: number;
}

export interface AuditBatchState {
  batchId: string;
  inputFileId: string;
  customId: string;
  postIds: string[];
  model: string;
  submittedAt: string;
  baseUrl?: string;
  auditRunId?: string;
  parsedGate?: { should_update: boolean; rationale: string };
  usageRecorded?: boolean;
  profileApplied?: boolean;
  resultingProfileVersion?: number | null;
}

function authHeaders(apiKey: string): Record<string, string> {
  const headers: Record<string, string> = {};
  if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
  }
  return headers;
}

function normalizeBaseUrl(baseUrl: string): string {
  return baseUrl.replace(/\/+$/, "");
}

/**
 * Returns true when the configured base URL targets OpenAI's API,
 * where `/v1/files` and `/v1/batches` are supported.
 */
export function isOpenAiBatchSupported(baseUrl: string): boolean {
  try {
    const parsed = new URL(baseUrl);
    return parsed.protocol === "https:" && parsed.hostname === "api.openai.com";
  } catch {
    return false;
  }
}

/**
 * Builds a single JSONL request line for OpenAI's `/v1/chat/completions` Batch API.
 */
export function buildBatchChatLine(params: {
  customId: string;
  model: string;
  messages: Array<{ role: "system" | "user" | "assistant"; content: string }>;
  temperature: number;
  jsonMode: boolean;
  reasoningEffort?: string;
}): OpenAiBatchRequestLine {
  const reasoningEffort = params.reasoningEffort?.trim() || "";
  const body: Record<string, unknown> = {
    model: params.model,
    messages: params.messages,
  };
  if (reasoningEffort) {
    body.reasoning_effort = reasoningEffort;
  }
  // Reasoning models reject explicit `temperature` unless reasoning is disabled ("none").
  if (!reasoningEffort || reasoningEffort === "none") {
    body.temperature = params.temperature;
  }
  if (params.jsonMode) {
    body.response_format = { type: "json_object" };
  }

  return {
    custom_id: params.customId,
    method: "POST",
    url: "/v1/chat/completions",
    body,
  };
}

/**
 * @arch-archetype service
 * @arch-summary Uploads a JSONL file to OpenAI's `/v1/files` endpoint with `purpose=batch` and returns the created file ID.
 */
export async function uploadBatchFile(params: {
  baseUrl: string;
  apiKey: string;
  jsonlContent: string;
  filename?: string;
}): Promise<{ id: string }> {
  const form = new FormData();
  form.append("purpose", "batch");
  form.append(
    "file",
    new Blob([params.jsonlContent], { type: "application/jsonl" }),
    params.filename ?? "audit-batch.jsonl",
  );

  const response = await fetch(`${normalizeBaseUrl(params.baseUrl)}/files`, {
    method: "POST",
    headers: authHeaders(params.apiKey),
    body: form,
    signal: AbortSignal.timeout(60_000),
  });

  if (!response.ok) {
    const errorText = await response.text().catch(() => "");
    throw new Error(`OpenAI batch file upload failed (${response.status}): ${errorText.slice(0, 300)}`);
  }

  const payload = (await response.json()) as { id?: string };
  if (!payload.id) {
    throw new Error("OpenAI batch file upload returned no file id.");
  }
  return { id: payload.id };
}

/**
 * @arch-archetype service
 * @arch-summary Creates an OpenAI Batch job for `/v1/chat/completions` with a 24h completion window.
 */
export async function createBatch(params: {
  baseUrl: string;
  apiKey: string;
  inputFileId: string;
  endpoint?: "/v1/chat/completions";
  completionWindow?: "24h";
}): Promise<OpenAiBatchObject> {
  const response = await fetch(`${normalizeBaseUrl(params.baseUrl)}/batches`, {
    method: "POST",
    headers: {
      ...authHeaders(params.apiKey),
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      input_file_id: params.inputFileId,
      endpoint: params.endpoint ?? "/v1/chat/completions",
      completion_window: params.completionWindow ?? "24h",
    }),
    signal: AbortSignal.timeout(30_000),
  });

  if (!response.ok) {
    const errorText = await response.text().catch(() => "");
    throw new Error(`OpenAI batch creation failed (${response.status}): ${errorText.slice(0, 300)}`);
  }

  return (await response.json()) as OpenAiBatchObject;
}

/**
 * Retrieves the current status of an OpenAI Batch job.
 */
export async function getBatch(params: {
  baseUrl: string;
  apiKey: string;
  batchId: string;
}): Promise<OpenAiBatchObject> {
  const response = await fetch(
    `${normalizeBaseUrl(params.baseUrl)}/batches/${encodeURIComponent(params.batchId)}`,
    {
      method: "GET",
      headers: authHeaders(params.apiKey),
      signal: AbortSignal.timeout(30_000),
    },
  );

  if (!response.ok) {
    const errorText = await response.text().catch(() => "");
    throw new Error(`OpenAI batch retrieve failed (${response.status}): ${errorText.slice(0, 300)}`);
  }

  return (await response.json()) as OpenAiBatchObject;
}

/**
 * Downloads the raw JSONL text of a completed batch output file.
 */
export async function downloadBatchFile(params: {
  baseUrl: string;
  apiKey: string;
  fileId: string;
}): Promise<string> {
  const response = await fetch(
    `${normalizeBaseUrl(params.baseUrl)}/files/${encodeURIComponent(params.fileId)}/content`,
    {
      method: "GET",
      headers: authHeaders(params.apiKey),
      signal: AbortSignal.timeout(60_000),
    },
  );

  if (!response.ok) {
    const errorText = await response.text().catch(() => "");
    throw new Error(`OpenAI batch file download failed (${response.status}): ${errorText.slice(0, 300)}`);
  }

  return await response.text();
}

/**
 * Extracts the completion content and token counts for a specific `custom_id`
 * from an OpenAI Batch API output JSONL payload.
 */
export function parseBatchChatOutput(
  jsonlText: string,
  customId: string,
): OpenAiBatchOutputResult {
  const lines = jsonlText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  for (const line of lines) {
    const entry = JSON.parse(line) as {
      custom_id?: string;
      response?: {
        status_code?: number;
        body?: {
          choices?: Array<{ message?: { content?: string } }>;
          usage?: { prompt_tokens?: number; completion_tokens?: number };
        };
      } | null;
      error?: { message?: string } | null;
    };

    if (entry.custom_id !== customId) continue;

    if (entry.error) {
      throw new Error(`OpenAI batch request ${customId} failed: ${entry.error.message ?? "unknown error"}`);
    }
    const statusCode = entry.response?.status_code ?? 0;
    if (statusCode < 200 || statusCode >= 300) {
      throw new Error(`OpenAI batch request ${customId} returned HTTP ${statusCode}`);
    }

    const body = entry.response?.body;
    return {
      content: body?.choices?.[0]?.message?.content ?? "",
      inputTokens: body?.usage?.prompt_tokens ?? 0,
      outputTokens: body?.usage?.completion_tokens ?? 0,
    };
  }

  throw new Error(`OpenAI batch output did not contain custom_id "${customId}".`);
}
