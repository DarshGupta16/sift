import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import {
  type AuditFeedbackSnapshot,
  type AuditRunStatus,
  estimateCostUsd,
  llmAuditGateOutputSchema,
  llmProfileOutputSchema,
  type PostRecord,
  PROMPTS,
  type SiftRepository,
} from "@sift/core";
import { resolveRuntimeClients } from "../credentials";
import {
  type AuditBatchState,
  buildBatchChatLine,
  createBatch,
  downloadBatchFile,
  getBatch,
  isOpenAiBatchSupported,
  parseBatchChatOutput,
  uploadBatchFile,
} from "./openai-batch";

export interface AuditJobResult {
  feedbackCount: number;
  updatedProfile: boolean;
  newVersion: number | null;
  rationale: string;
  batchId?: string | null;
  status?: AuditRunStatus | "idle";
}

function toFeedbackSnapshot(posts: PostRecord[]): AuditFeedbackSnapshot[] {
  return posts.map((p) => ({
    post_id: p.id,
    author_handle: p.author_handle,
    url: p.url,
    feedback: p.feedback,
    user_note: p.user_note,
    text: p.text.slice(0, 500),
    harvested_at: p.harvested_at,
  }));
}

function normalizeBatchStatus(status: string): AuditRunStatus {
  switch (status) {
    case "validating":
    case "in_progress":
    case "finalizing":
    case "completed":
    case "failed":
    case "expired":
    case "cancelled":
      return status;
    case "cancelling":
      return "in_progress";
    default:
      return "failed";
  }
}

export async function getPendingAuditBatchState(): Promise<AuditBatchState | null> {
  return loadBatchState();
}

export async function pollPendingAuditBatchIfDue(
  repo: SiftRepository,
): Promise<AuditJobResult | null> {
  const pending = await loadBatchState();
  if (!pending) return null;
  return runAuditJob(repo);
}

async function safeUpdateAuditRun(
  repo: SiftRepository,
  auditRunId: string | undefined,
  patch: Parameters<SiftRepository["updateAuditRun"]>[1],
): Promise<void> {
  if (!auditRunId) return;
  try {
    await repo.updateAuditRun(auditRunId, patch);
  } catch (err) {
    console.warn(
      `[audit-job] failed to update audit_runs record ${auditRunId}:`,
      err instanceof Error ? err.message : String(err),
    );
  }
}

let inFlightAudit: Promise<AuditJobResult> | null = null;
const recordedUsageBatches = new Set<string>();
const MAX_AUDIT_FEEDBACK_POSTS = 50;

function getBatchStatePath(): string {
  const dataDir = process.env.SIFT_DATA_DIR || ".sift";
  return join(dataDir, "audit-batch-state.json");
}

async function loadBatchState(): Promise<AuditBatchState | null> {
  const path = getBatchStatePath();
  let raw: string;
  try {
    raw = await readFile(path, "utf8");
  } catch (err) {
    const code = (err as { code?: string }).code;
    if (code !== "ENOENT") {
      console.warn(
        `[audit-job] failed to read batch state file:`,
        err instanceof Error ? err.message : String(err),
      );
    }
    return null;
  }
  try {
    return JSON.parse(raw) as AuditBatchState;
  } catch (err) {
    console.warn(
      `[audit-job] corrupt batch state JSON at ${path}, ignoring:`,
      err instanceof Error ? err.message : String(err),
    );
    return null;
  }
}

async function saveBatchState(state: AuditBatchState): Promise<void> {
  const path = getBatchStatePath();
  const tmpPath = `${path}.tmp`;
  await mkdir(dirname(path), { recursive: true });
  await writeFile(tmpPath, JSON.stringify(state, null, 2), "utf8");
  await rename(tmpPath, path);
}

async function clearBatchState(batchId?: string): Promise<void> {
  await rm(getBatchStatePath(), { force: true });
  if (batchId) recordedUsageBatches.delete(batchId);
}

function stripMarkdownFences(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*\n?([\s\S]*?)\n?```$/i);
  return fenced ? fenced[1].trim() : trimmed;
}

async function applyAuditGateDecision(params: {
  repo: SiftRepository;
  llm: NonNullable<Awaited<ReturnType<typeof resolveRuntimeClients>>["llm"]>;
  profile: NonNullable<Awaited<ReturnType<SiftRepository["getActiveTasteProfile"]>>>;
  postIds: string[];
  feedbackItems: Array<{ text: string; feedback: string; user_note: string | null }>;
  gate: { should_update: boolean; rationale: string };
}): Promise<AuditJobResult> {
  const { repo, llm, profile, postIds, feedbackItems, gate } = params;

  if (!gate.should_update) {
    await repo.markPostsFeedbackAudited(postIds);
    return {
      feedbackCount: postIds.length,
      updatedProfile: false,
      newVersion: null,
      rationale: gate.rationale,
    };
  }

  // @arch-flow-step [AWAIT] Invokes llm_strong_model to compile patched taste_profile with CNL validation.
  const patched = await llm.callStructured({
    slot: "strong",
    operation: "llm_incremental_patch",
    system: PROMPTS.incrementalPatch.system,
    user: PROMPTS.incrementalPatch.buildUser(
      profile.human_summary,
      profile.telegraphic_instructions,
      feedbackItems,
    ),
    schema: llmProfileOutputSchema,
    checkCnlField: (out) => out.telegraphic_instructions,
  });

  const nextProfile = await repo.createTasteProfileVersion({
    human_summary: patched.human_summary,
    telegraphic_instructions: patched.telegraphic_instructions,
    compile_mode: "incremental",
    audit_diff_note: patched.audit_diff_note || gate.rationale,
  });

  await repo.markPostsFeedbackAudited(postIds);

  return {
    feedbackCount: postIds.length,
    updatedProfile: true,
    newVersion: nextProfile.version,
    rationale: gate.rationale,
  };
}

/**
 * @arch-archetype worker
 * @arch-summary Evaluates unaudited negative/noted feedback posts through llm_audit_model before invoking llm_strong_model to patch taste_profile. Uses OpenAI's Batch API (50% cheaper, 24h window) when targeting api.openai.com, persisting pending batch state to disk across restarts. Falls back to direct calls for other providers.
 * @arch-assumes Active taste profile and LLM credentials exist in PocketBase.
 */
export function runAuditJob(repo: SiftRepository): Promise<AuditJobResult> {
  if (inFlightAudit) return inFlightAudit;
  inFlightAudit = runAuditJobInner(repo).finally(() => {
    inFlightAudit = null;
  });
  return inFlightAudit;
}

async function runAuditJobInner(repo: SiftRepository): Promise<AuditJobResult> {
  // @arch-flow-step [AWAIT] Loads active taste profile and runtime LLM client; exits early when missing.
  const profile = await repo.getActiveTasteProfile();
  if (!profile) {
    return {
      feedbackCount: 0,
      updatedProfile: false,
      newVersion: null,
      rationale: "No active taste profile found.",
    };
  }

  const { settings, credentials, llm } = await resolveRuntimeClients(repo);
  if (!llm) {
    return {
      feedbackCount: 0,
      updatedProfile: false,
      newVersion: null,
      rationale: "LLM credentials not configured.",
    };
  }

  // @arch-flow-step [AWAIT] Polls any pending OpenAI Batch job before submitting a new one.
  let pending = await loadBatchState();
  if (pending) {
    let gate = pending.parsedGate;

    if (!gate) {
      const normalizedCurrentBase = credentials.llmAuditBaseUrl.replace(/\/+$/, "");
      const normalizedPendingBase = pending.baseUrl?.replace(/\/+$/, "");
      if (
        !isOpenAiBatchSupported(credentials.llmAuditBaseUrl) ||
        (normalizedPendingBase && normalizedPendingBase !== normalizedCurrentBase)
      ) {
        return {
          feedbackCount: pending.postIds.length,
          updatedProfile: false,
          newVersion: null,
          rationale: `Pending OpenAI audit batch ${pending.batchId} cannot be polled because llmAuditBaseUrl changed.`,
        };
      }

      const batch = await getBatch({
        baseUrl: credentials.llmAuditBaseUrl,
        apiKey: credentials.llmAuditApiKey,
        batchId: pending.batchId,
      });

      if (
        batch.status === "validating" ||
        batch.status === "in_progress" ||
        batch.status === "finalizing"
      ) {
        await safeUpdateAuditRun(repo, pending.auditRunId, {
          status: normalizeBatchStatus(batch.status),
          last_polled_at: new Date().toISOString(),
        });
        return {
          feedbackCount: pending.postIds.length,
          updatedProfile: false,
          newVersion: null,
          rationale: `OpenAI audit batch ${pending.batchId} is still ${batch.status}.`,
          batchId: pending.batchId,
          status: normalizeBatchStatus(batch.status),
        };
      }

      if (batch.status !== "completed" || !batch.output_file_id) {
        const errorMsg =
          batch.errors?.data
            ?.map((e) => e.message)
            .filter(Boolean)
            .join("; ") || "";
        await safeUpdateAuditRun(repo, pending.auditRunId, {
          status: normalizeBatchStatus(batch.status),
          last_polled_at: new Date().toISOString(),
          completed_at: new Date().toISOString(),
          error_message: errorMsg || `Batch ended with status "${batch.status}".`,
        });
        await clearBatchState(pending.batchId);
        return {
          feedbackCount: pending.postIds.length,
          updatedProfile: false,
          newVersion: null,
          rationale: `OpenAI audit batch ${pending.batchId} ended with status "${batch.status}".`,
          batchId: pending.batchId,
          status: normalizeBatchStatus(batch.status),
        };
      }

      const outputText = await downloadBatchFile({
        baseUrl: credentials.llmAuditBaseUrl,
        apiKey: credentials.llmAuditApiKey,
        fileId: batch.output_file_id,
      });

      let parsedOutput: ReturnType<typeof parseBatchChatOutput>;
      try {
        parsedOutput = parseBatchChatOutput(outputText, pending.customId);
        gate = llmAuditGateOutputSchema.parse(JSON.parse(stripMarkdownFences(parsedOutput.content)));
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        console.warn(`[audit-job] invalid output for batch ${pending.batchId}: ${message}`);
        await safeUpdateAuditRun(repo, pending.auditRunId, {
          status: "failed",
          output_file_id: batch.output_file_id ?? "",
          last_polled_at: new Date().toISOString(),
          completed_at: new Date().toISOString(),
          error_message: `Invalid batch output: ${message}`,
        });
        await clearBatchState(pending.batchId);
        return {
          feedbackCount: pending.postIds.length,
          updatedProfile: false,
          newVersion: null,
          rationale: `OpenAI audit batch ${pending.batchId} returned invalid output: ${message}`,
          batchId: pending.batchId,
          status: "failed",
        };
      }

      // Batch API bills at 50% of standard token pricing.
      const estimatedCostUsd =
        estimateCostUsd(
          pending.model,
          parsedOutput.inputTokens,
          parsedOutput.outputTokens,
          settings.model_pricing,
        ) * 0.5;
      if (!pending.usageRecorded && !recordedUsageBatches.has(pending.batchId)) {
        await repo.recordUsage({
          session_id: null,
          provider: "llm",
          model: pending.model,
          operation: "llm_audit_gate",
          input_tokens: parsedOutput.inputTokens,
          output_tokens: parsedOutput.outputTokens,
          estimated_cost_usd: estimatedCostUsd,
        });
        pending = { ...pending, usageRecorded: true };
        await saveBatchState(pending);
        recordedUsageBatches.add(pending.batchId);
      }

      // @arch-flow-step [AWAIT] Persists parsed gate decision before patching so retries do not re-download or lose the result.
      pending = { ...pending, parsedGate: gate };
      await saveBatchState(pending);
      await safeUpdateAuditRun(repo, pending.auditRunId, {
        status: "completed",
        output_file_id: batch.output_file_id ?? "",
        gate_result: gate,
        should_update: gate.should_update,
        rationale: gate.rationale,
        last_polled_at: new Date().toISOString(),
        estimated_cost_usd: estimatedCostUsd,
      });
    }

    const feedbackPosts = await repo.listUnauditedFeedbackPosts();
    const pendingSet = new Set(pending.postIds);
    const matchedPosts = feedbackPosts.filter((p) => pendingSet.has(p.id));
    if (gate.should_update && matchedPosts.length === 0) {
      await safeUpdateAuditRun(repo, pending.auditRunId, {
        status: "completed",
        gate_result: gate,
        should_update: gate.should_update,
        rationale: "Pending audit batch completed, but matching posts are already audited or deleted.",
        completed_at: new Date().toISOString(),
      });
      await clearBatchState(pending.batchId);
      return {
        feedbackCount: 0,
        updatedProfile: false,
        newVersion: null,
        rationale: "Pending audit batch completed, but matching posts are already audited or deleted.",
        batchId: pending.batchId,
        status: "completed",
      };
    }

    const feedbackItems = matchedPosts.map((p) => ({
      text: p.text,
      feedback: p.feedback,
      user_note: p.user_note,
    }));

    if (pending.profileApplied) {
      await repo.markPostsFeedbackAudited(matchedPosts.map((p) => p.id));
      await safeUpdateAuditRun(repo, pending.auditRunId, {
        status: "completed",
        gate_result: gate,
        should_update: gate.should_update,
        rationale: gate.rationale,
        resulting_profile_version: pending.resultingProfileVersion ?? null,
        completed_at: new Date().toISOString(),
      });
      await clearBatchState(pending.batchId);
      return {
        feedbackCount: matchedPosts.length,
        updatedProfile: gate.should_update,
        newVersion: pending.resultingProfileVersion ?? null,
        rationale: gate.rationale,
        batchId: pending.batchId,
        status: "completed",
      };
    }

    const freshProfile = await repo.getActiveTasteProfile();
    const result = await applyAuditGateDecision({
      repo,
      llm,
      profile: freshProfile ?? profile,
      postIds: matchedPosts.map((p) => p.id),
      feedbackItems,
      gate,
    });
    pending = {
      ...pending,
      parsedGate: gate,
      profileApplied: true,
      resultingProfileVersion: result.newVersion,
    };
    await saveBatchState(pending);
    await safeUpdateAuditRun(repo, pending.auditRunId, {
      status: "completed",
      gate_result: gate,
      should_update: gate.should_update,
      rationale: result.rationale,
      resulting_profile_version: result.newVersion,
      completed_at: new Date().toISOString(),
    });
    await clearBatchState();
    return { ...result, batchId: pending.batchId, status: "completed" };
  }

  // @arch-flow-step [AWAIT] Loads unaudited feedback posts; exits early when none exist.
  const feedbackPosts = await repo.listUnauditedFeedbackPosts();
  if (feedbackPosts.length === 0) {
    return {
      feedbackCount: 0,
      updatedProfile: false,
      newVersion: null,
      rationale: "No unaudited feedback posts.",
    };
  }

  const batchPosts = feedbackPosts.slice(0, MAX_AUDIT_FEEDBACK_POSTS);
  const postIds = batchPosts.map((p) => p.id);
  const feedbackItems = batchPosts.map((p) => ({
    text: p.text,
    feedback: p.feedback,
    user_note: p.user_note,
  }));

  // @arch-flow-step [AWAIT] Submits an async OpenAI Batch job when targeting api.openai.com; falls back to direct call otherwise.
  if (isOpenAiBatchSupported(credentials.llmAuditBaseUrl)) {
    const customId = `audit-${Date.now()}`;
    const line = buildBatchChatLine({
      customId,
      model: credentials.llmAuditModel,
      messages: [
        { role: "system", content: PROMPTS.auditGate.system },
        { role: "user", content: PROMPTS.auditGate.buildUser(profile.human_summary, feedbackItems) },
      ],
      temperature: 0,
      jsonMode: true,
      reasoningEffort: credentials.llmAuditReasoningEffort,
    });

    const submittedAt = new Date().toISOString();
    let auditRunId: string | undefined;
    try {
      const createdRun = await repo.createAuditRun({
        mode: "batch",
        status: "validating",
        batch_id: "",
        input_file_id: "",
        output_file_id: "",
        custom_id: customId,
        model: credentials.llmAuditModel,
        base_url: credentials.llmAuditBaseUrl,
        post_ids: postIds,
        feedback_snapshot: toFeedbackSnapshot(batchPosts),
        request_payload: line as unknown as Record<string, unknown>,
        gate_result: null,
        should_update: false,
        rationale: "",
        resulting_profile_version: null,
        submitted_at: submittedAt,
        last_polled_at: submittedAt,
        completed_at: null,
        estimated_cost_usd: 0,
        error_message: "submitting",
      });
      auditRunId = createdRun.id;
    } catch (err) {
      console.warn("[audit-job] failed to persist audit_runs record for new batch:", err instanceof Error ? err.message : String(err));
    }

    try {
    const uploaded = await uploadBatchFile({
      baseUrl: credentials.llmAuditBaseUrl,
      apiKey: credentials.llmAuditApiKey,
      jsonlContent: JSON.stringify(line),
    });

    const batch = await createBatch({
      baseUrl: credentials.llmAuditBaseUrl,
      apiKey: credentials.llmAuditApiKey,
      inputFileId: uploaded.id,
      endpoint: "/v1/chat/completions",
      completionWindow: "24h",
    });

    const normalizedStatus = normalizeBatchStatus(batch.status);
    await saveBatchState({
      batchId: batch.id,
      inputFileId: uploaded.id,
      customId,
      postIds,
      model: credentials.llmAuditModel,
      submittedAt,
      baseUrl: credentials.llmAuditBaseUrl,
      auditRunId,
    });
    await safeUpdateAuditRun(repo, auditRunId, {
      status: normalizedStatus,
      batch_id: batch.id,
      input_file_id: uploaded.id,
      error_message: "",
    });

    return {
      feedbackCount: postIds.length,
      updatedProfile: false,
      newVersion: null,
      rationale: `Submitted OpenAI audit batch ${batch.id} (${batch.status}).`,
      batchId: batch.id,
      status: normalizedStatus,
    };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      await safeUpdateAuditRun(repo, auditRunId, {
        status: "failed",
        error_message: message,
        completed_at: new Date().toISOString(),
      });
      throw err;
    }
  }

  const submittedAt = new Date().toISOString();
  const userPrompt = PROMPTS.auditGate.buildUser(profile.human_summary, feedbackItems);
  const gate = await llm.callStructured({
    slot: "audit",
    operation: "llm_audit_gate",
    system: PROMPTS.auditGate.system,
    user: userPrompt,
    schema: llmAuditGateOutputSchema,
  });

  const result = await applyAuditGateDecision({
    repo,
    llm,
    profile,
    postIds,
    feedbackItems,
    gate,
  });
  let estimatedCostUsd = 0;
  try {
    const usageRows = await repo.listUsageLogs(submittedAt);
    estimatedCostUsd = usageRows
      .filter((row) => row.operation === "llm_audit_gate" || row.operation === "llm_incremental_patch")
      .reduce((total, row) => total + row.estimated_cost_usd, 0);
  } catch {
    // Audit-run persistence remains best-effort if usage logs are unavailable.
  }

  try {
    await repo.createAuditRun({
      mode: "direct",
      status: "completed",
      batch_id: "",
      input_file_id: "",
      output_file_id: "",
      custom_id: "",
      model: credentials.llmAuditModel,
      base_url: credentials.llmAuditBaseUrl,
      post_ids: postIds,
        feedback_snapshot: toFeedbackSnapshot(batchPosts),
      request_payload: {
        system: PROMPTS.auditGate.system,
        user: userPrompt,
        model: credentials.llmAuditModel,
      },
      gate_result: gate,
      should_update: gate.should_update,
      rationale: result.rationale,
      resulting_profile_version: result.newVersion,
      submitted_at: submittedAt,
      last_polled_at: submittedAt,
      completed_at: new Date().toISOString(),
       estimated_cost_usd: estimatedCostUsd,
      error_message: "",
    });
  } catch (err) {
    console.warn(
      "[audit-job] failed to persist direct audit_runs record:",
      err instanceof Error ? err.message : String(err),
    );
  }

  return { ...result, status: "completed" };
}
