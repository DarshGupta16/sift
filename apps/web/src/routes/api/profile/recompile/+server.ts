import { llmAuditGateOutputSchema, llmProfileOutputSchema, PROMPTS } from "@sift/core";
import { json } from "@sveltejs/kit";
import { z } from "zod";
import { createLlmClient } from "$lib/server/llm";
import { resolveCurrentCredentials } from "$lib/server/credentials";
import { getRepo } from "$lib/server/repo";
import { WorkerHttpError, workerClient } from "$lib/server/worker-client";
import type { RequestHandler } from "./$types";

const recompileSchema = z.object({
  mode: z.enum(["incremental", "full"]),
});

let recompileInFlight = false;

/**
 * @arch-archetype controller
 * @arch-summary Triggers either full Playwright bootstrap recompilation on the worker or incremental Audit Gate + taste_profile patching on the web server. Returns 400 when no active taste profile exists and 409 when a recompile is already running.
 * @arch-assumes Worker control server handles full bootstrap locks; web server owns incremental LLM calls.
 */
export const POST: RequestHandler = async ({ request }) => {
  if (recompileInFlight) {
    return json({ error: "A taste profile recompile is already in progress." }, { status: 409 });
  }
  recompileInFlight = true;
  try {
    // @arch-flow-step [AWAIT] Validates mode ('incremental' | 'full') and delegates full mode to workerClient.runBootstrap().
    const body = await request.json().catch(() => null);
    const parsed = recompileSchema.safeParse(body);
    if (!parsed.success) {
      return json({ error: "mode must be 'incremental' or 'full'" }, { status: 400 });
    }

    if (parsed.data.mode === "full") {
      try {
        const result = await workerClient.runBootstrap();
        return json({ ...result, mode: "full" });
      } catch (err) {
        const status = err instanceof WorkerHttpError ? err.status : 502;
        return json(
          { error: err instanceof Error ? err.message : "Failed to start full bootstrap scrape." },
          { status },
        );
      }
    }

    const repo = await getRepo();
    const active = await repo.getActiveTasteProfile();
    if (!active) {
      return json({ error: "No active taste profile exists yet." }, { status: 400 });
    }

    const feedbackPosts = await repo.listUnauditedFeedbackPosts();
    if (feedbackPosts.length === 0) {
      return json({
        ok: true,
        mode: "incremental",
        skipped: true,
        reason: "No unaudited feedback.",
      });
    }

    // @arch-flow-step Snapshots user feedback fields so concurrent edits are not marked audited.
    const feedbackVersionSnapshot = new Map<string, { feedback: string; user_note: string | null }>(
      feedbackPosts.map((p) => [p.id, { feedback: p.feedback, user_note: p.user_note }]),
    );
    // @arch-flow-step Rechecks current posts before marking only unchanged feedback as audited.
    const getUnchangedAuditedIds = async (): Promise<string[]> => {
      const currentRows = await Promise.all(feedbackPosts.map((p) => repo.getPost(p.id)));
      const ids: string[] = [];
      for (const row of currentRows) {
        if (!row) continue;
        const snap = feedbackVersionSnapshot.get(row.id);
        if (snap && row.feedback === snap.feedback && row.user_note === snap.user_note) {
          ids.push(row.id);
        }
      }
      return ids;
    };

    const llm = await createLlmClient(repo);
    const settings = await repo.getSettings();
    const creds = resolveCurrentCredentials(settings);
    const submittedAt = new Date().toISOString();
    const userPrompt = PROMPTS.auditGate.buildUser(active.human_summary, feedbackPosts);
    const gate = await llm.callStructured({
      slot: "audit",
      operation: "llm_audit_gate",
      system: PROMPTS.auditGate.system,
      user: userPrompt,
      schema: llmAuditGateOutputSchema,
      temperature: 0,
    });

    const feedbackSnapshot = feedbackPosts.map((p) => ({
      post_id: p.id,
      author_handle: p.author_handle,
      url: p.url,
      feedback: p.feedback,
      user_note: p.user_note,
      text: p.text.slice(0, 500),
      harvested_at: p.harvested_at,
    }));

    if (!gate.should_update) {
      const unchangedIds = await getUnchangedAuditedIds();
      if (unchangedIds.length > 0) {
        await repo.markPostsFeedbackAudited(unchangedIds);
      }
      await repo
        .createAuditRun({
          mode: "manual_recompile",
          status: "completed",
          batch_id: "",
          input_file_id: "",
          output_file_id: "",
          custom_id: "",
          model: creds.llmAuditModel,
          base_url: creds.llmAuditBaseUrl,
          post_ids: feedbackPosts.map((p) => p.id),
          feedback_snapshot: feedbackSnapshot,
          request_payload: {
            system: PROMPTS.auditGate.system,
            user: userPrompt,
            model: creds.llmAuditModel,
          },
          gate_result: gate,
          should_update: false,
          rationale: gate.rationale || "Feedback did not introduce new preferences.",
          resulting_profile_version: null,
          submitted_at: submittedAt,
          last_polled_at: submittedAt,
          completed_at: new Date().toISOString(),
          estimated_cost_usd: 0,
          error_message: "",
        })
        .catch((err) => { console.warn("[profile/recompile] failed to persist audit_runs record:", err instanceof Error ? err.message : String(err)); });
      return json({
        ok: true,
        mode: "incremental",
        skipped: true,
        reason: gate.rationale || "Feedback did not introduce new preferences.",
      });
    }

    const compiled = await llm.callStructured({
      slot: "strong",
      operation: "llm_incremental_patch",
      system: PROMPTS.incrementalPatch.system,
      user: PROMPTS.incrementalPatch.buildUser(
        active.human_summary,
        active.telegraphic_instructions,
        feedbackPosts,
      ),
      schema: llmProfileOutputSchema,
      temperature: 0.2,
      checkCnlField: (res) => res.telegraphic_instructions,
    });

    const nextProfile = await repo.createTasteProfileVersion({
      human_summary: compiled.human_summary,
      telegraphic_instructions: compiled.telegraphic_instructions,
      compile_mode: "incremental",
      audit_diff_note: compiled.audit_diff_note || gate.rationale,
    });
    const unchangedIds = await getUnchangedAuditedIds();
    if (unchangedIds.length > 0) {
      await repo.markPostsFeedbackAudited(unchangedIds);
    }
    await repo
      .createAuditRun({
        mode: "manual_recompile",
        status: "completed",
        batch_id: "",
        input_file_id: "",
        output_file_id: "",
        custom_id: "",
        model: creds.llmAuditModel,
        base_url: creds.llmAuditBaseUrl,
        post_ids: feedbackPosts.map((p) => p.id),
        feedback_snapshot: feedbackSnapshot,
        request_payload: {
          system: PROMPTS.auditGate.system,
          user: userPrompt,
          model: creds.llmAuditModel,
        },
        gate_result: gate,
        should_update: true,
        rationale: compiled.audit_diff_note || gate.rationale,
        resulting_profile_version: nextProfile.version,
        submitted_at: submittedAt,
        last_polled_at: submittedAt,
        completed_at: new Date().toISOString(),
        estimated_cost_usd: 0,
        error_message: "",
      })
      .catch((err) => { console.warn("[profile/recompile] failed to persist audit_runs record:", err instanceof Error ? err.message : String(err)); });

    return json({ ok: true, mode: "incremental", skipped: false, profile: nextProfile });
  } catch (err) {
    return json(
      { error: err instanceof Error ? err.message : "Incremental recompile failed." },
      { status: 500 },
    );
  } finally {
    recompileInFlight = false;
  }
};
