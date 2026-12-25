import {
  type AuditFeedbackSnapshot,
  type AuditRunStatus,
  llmAuditGateOutputSchema,
  llmProfileOutputSchema,
  type PostRecord,
  PROMPTS,
  type SiftRepository,
} from "@sift/core";
import { resolveRuntimeClients } from "../credentials";

export interface AuditJobResult {
  feedbackCount: number;
  updatedProfile: boolean;
  newVersion: number | null;
  rationale: string;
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

let inFlightAudit: Promise<AuditJobResult> | null = null;
const MAX_AUDIT_FEEDBACK_POSTS = 50;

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
 * @arch-summary Evaluates unaudited negative/noted feedback posts through llm_audit_model before invoking llm_strong_model to patch taste_profile. Executes direct structured LLM calls with an in-flight overlap guard.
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

  const { credentials, llm } = await resolveRuntimeClients(repo);
  if (!llm) {
    return {
      feedbackCount: 0,
      updatedProfile: false,
      newVersion: null,
      rationale: "LLM credentials not configured.",
    };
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

  // @arch-flow-step [AWAIT] Runs direct audit gate call via llm_audit_model and applies the resulting patch decision.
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
      .filter(
        (row) => row.operation === "llm_audit_gate" || row.operation === "llm_incremental_patch",
      )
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
