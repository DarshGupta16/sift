import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import {
  estimateCostUsd,
  llmAuditGateOutputSchema,
  llmProfileOutputSchema,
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
}

let inFlightAudit: Promise<AuditJobResult> | null = null;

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

async function clearBatchState(): Promise<void> {
  await rm(getBatchStatePath(), { force: true });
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
  const pending = await loadBatchState();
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
        return {
          feedbackCount: pending.postIds.length,
          updatedProfile: false,
          newVersion: null,
          rationale: `OpenAI audit batch ${pending.batchId} is still ${batch.status}.`,
        };
      }

      if (batch.status !== "completed" || !batch.output_file_id) {
        await clearBatchState();
        return {
          feedbackCount: pending.postIds.length,
          updatedProfile: false,
          newVersion: null,
          rationale: `OpenAI audit batch ${pending.batchId} ended with status "${batch.status}".`,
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
        await clearBatchState();
        return {
          feedbackCount: pending.postIds.length,
          updatedProfile: false,
          newVersion: null,
          rationale: `OpenAI audit batch ${pending.batchId} returned invalid output: ${message}`,
        };
      }

      // Batch API bills at 50% of standard token pricing.
      await repo.recordUsage({
        session_id: null,
        provider: "llm",
        model: pending.model,
        operation: "llm_audit_gate",
        input_tokens: parsedOutput.inputTokens,
        output_tokens: parsedOutput.outputTokens,
        estimated_cost_usd:
          estimateCostUsd(
            pending.model,
            parsedOutput.inputTokens,
            parsedOutput.outputTokens,
            settings.model_pricing,
          ) * 0.5,
      });

      // @arch-flow-step [AWAIT] Persists parsed gate decision before patching so retries do not re-download or lose the result.
      await saveBatchState({ ...pending, parsedGate: gate });
    }

    const feedbackPosts = await repo.listUnauditedFeedbackPosts();
    const pendingSet = new Set(pending.postIds);
    const matchedPosts = feedbackPosts.filter((p) => pendingSet.has(p.id));
    if (gate.should_update && matchedPosts.length === 0) {
      await clearBatchState();
      return {
        feedbackCount: 0,
        updatedProfile: false,
        newVersion: null,
        rationale: "Pending audit batch completed, but matching posts are already audited or deleted.",
      };
    }

    const feedbackItems = matchedPosts.map((p) => ({
      text: p.text,
      feedback: p.feedback,
      user_note: p.user_note,
    }));

    const result = await applyAuditGateDecision({
      repo,
      llm,
      profile,
      postIds: matchedPosts.map((p) => p.id),
      feedbackItems,
      gate,
    });
    await clearBatchState();
    return result;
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

  const postIds = feedbackPosts.map((p) => p.id);
  const feedbackItems = feedbackPosts.map((p) => ({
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

    await saveBatchState({
      batchId: batch.id,
      inputFileId: uploaded.id,
      customId,
      postIds,
      model: credentials.llmAuditModel,
      submittedAt: new Date().toISOString(),
      baseUrl: credentials.llmAuditBaseUrl,
    });

    return {
      feedbackCount: postIds.length,
      updatedProfile: false,
      newVersion: null,
      rationale: `Submitted OpenAI audit batch ${batch.id} (${batch.status}).`,
    };
  }

  const gate = await llm.callStructured({
    slot: "audit",
    operation: "llm_audit_gate",
    system: PROMPTS.auditGate.system,
    user: PROMPTS.auditGate.buildUser(profile.human_summary, feedbackItems),
    schema: llmAuditGateOutputSchema,
  });

  return await applyAuditGateDecision({
    repo,
    llm,
    profile,
    postIds,
    feedbackItems,
    gate,
  });
}
