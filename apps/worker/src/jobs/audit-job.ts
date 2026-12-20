import {
  llmAuditGateOutputSchema,
  llmProfileOutputSchema,
  PROMPTS,
  type SiftRepository,
} from "@sift/core";
import { resolveRuntimeClients } from "../credentials";

export interface AuditJobResult {
  feedbackCount: number;
  updatedProfile: boolean;
  newVersion: number | null;
  rationale: string;
}

/**
 * Runs the incremental Audit Gate (`llm_audit_model`) on unaudited
 * `(feedback == "down" || user_note != null)` posts. Skips profile patching
 * when the gate returns `false` and marks posts audited.
 */
export async function runAuditJob(repo: SiftRepository): Promise<AuditJobResult> {
  const feedbackPosts = await repo.listUnauditedFeedbackPosts();
  if (feedbackPosts.length === 0) {
    return {
      feedbackCount: 0,
      updatedProfile: false,
      newVersion: null,
      rationale: "No unaudited feedback posts.",
    };
  }

  const profile = await repo.getActiveTasteProfile();
  if (!profile) {
    return {
      feedbackCount: feedbackPosts.length,
      updatedProfile: false,
      newVersion: null,
      rationale: "No active taste profile found.",
    };
  }

  const { llm } = await resolveRuntimeClients(repo);
  if (!llm) {
    return {
      feedbackCount: feedbackPosts.length,
      updatedProfile: false,
      newVersion: null,
      rationale: "LLM credentials not configured.",
    };
  }

  const feedbackItems = feedbackPosts.map((p) => ({
    text: p.text,
    feedback: p.feedback,
    user_note: p.user_note,
  }));

  const gate = await llm.callStructured({
    slot: "audit",
    operation: "llm_audit_gate",
    system: PROMPTS.auditGate.system,
    user: PROMPTS.auditGate.buildUser(profile.human_summary, feedbackItems),
    schema: llmAuditGateOutputSchema,
  });

  if (!gate.should_update) {
    await repo.markPostsFeedbackAudited(feedbackPosts.map((p) => p.id));
    return {
      feedbackCount: feedbackPosts.length,
      updatedProfile: false,
      newVersion: null,
      rationale: gate.rationale,
    };
  }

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

  await repo.markPostsFeedbackAudited(feedbackPosts.map((p) => p.id));

  return {
    feedbackCount: feedbackPosts.length,
    updatedProfile: true,
    newVersion: nextProfile.version,
    rationale: gate.rationale,
  };
}
