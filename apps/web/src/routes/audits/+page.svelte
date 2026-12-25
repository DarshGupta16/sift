<script lang="ts">
import type { AuditRunMode, AuditRunRecord, AuditRunStatus } from "@sift/core";
import { invalidateAll } from "$app/navigation";
import { formatShortDate, formatUsd, safeHref } from "$lib/format";
import type { AuditOverviewPayload } from "$lib/server/audits";
import { networkStore } from "$lib/stores/network.svelte";

let { data }: { data: { overview: AuditOverviewPayload } } = $props();

let busy = $state(false);
let statusMessage = $state("");
let errorMessage = $state("");
let expandedRunId = $state<string | null>(null);

const overview = $derived(data.overview);
const activeBatch = $derived(overview.pending_batch);
const activeRun = $derived(overview.active_run);
const queuedPosts = $derived(overview.queued_posts);

const noteCount = $derived(queuedPosts.filter((p) => Boolean(p.user_note?.trim())).length);
const downCount = $derived(queuedPosts.filter((p) => p.feedback === "down").length);
const bothCount = $derived(
  queuedPosts.filter((p) => p.feedback === "down" && Boolean(p.user_note?.trim())).length,
);

const currentState = $derived.by(() => {
  if (activeBatch) {
    if (activeBatch.parsedGate) {
      return { label: "Completed · Applying", tone: "var(--sift-green)", bg: "var(--sift-green-soft, transparent)" };
    }
    const status = activeRun?.status ?? "in_progress";
    const labelMap: Record<string, string> = {
      validating: "Batch Validating",
      in_progress: "Batch In Progress",
      finalizing: "Batch Finalizing",
      completed: "Batch Completed",
    };
    return {
      label: labelMap[status] ?? "Batch Pending",
      tone: "var(--sift-amber)",
      bg: "var(--sift-amber-soft)",
    };
  }
  if (queuedPosts.length > 0) {
    return {
      label: overview.batch_supported ? "Queued for 03:30" : "Queued (Direct Sync)",
      tone: "var(--sift-accent)",
      bg: "var(--sift-accent-soft)",
    };
  }
  return {
    label: "Idle",
    tone: "var(--sift-muted)",
    bg: "transparent",
  };
});

function elapsedInfo(submittedAt: string | undefined): { label: string; pct: number } {
  if (!submittedAt) return { label: "—", pct: 0 };
  const startMs = Date.parse(submittedAt);
  if (Number.isNaN(startMs)) return { label: "—", pct: 0 };
  const elapsedMs = Math.max(0, Date.now() - startMs);
  const totalMinutes = Math.floor(elapsedMs / 60_000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  const pct = Math.min(100, (elapsedMs / (24 * 3_600_000)) * 100);
  return {
    label: hours > 0 ? `${hours}h ${minutes}m elapsed` : `${minutes}m elapsed`,
    pct,
  };
}

const batchElapsed = $derived(elapsedInfo(activeBatch?.submittedAt ?? activeRun?.submitted_at));

function modeLabel(mode: AuditRunMode): string {
  if (mode === "batch") return "OpenAI Batch";
  if (mode === "manual_recompile") return "Manual Recompile";
  return "Direct Sync";
}

function statusBadgeStyle(status: AuditRunStatus): string {
  switch (status) {
    case "completed":
      return "color: var(--sift-green); border-color: var(--sift-green);";
    case "validating":
    case "in_progress":
    case "finalizing":
      return "color: var(--sift-amber); border-color: var(--sift-amber); background-color: var(--sift-amber-soft);";
    case "failed":
    case "expired":
    case "cancelled":
      return "color: var(--sift-accent); border-color: var(--sift-accent); background-color: var(--sift-accent-soft);";
    default:
      return "color: var(--sift-muted);";
  }
}

function toggleRun(id: string) {
  expandedRunId = expandedRunId === id ? null : id;
}

function outcomeText(run: AuditRunRecord): string {
  if (run.status === "validating" || run.status === "in_progress" || run.status === "finalizing") {
    return "Waiting for OpenAI";
  }
  if (run.status === "failed" || run.status === "expired" || run.status === "cancelled") {
    return run.error_message || `Ended: ${run.status}`;
  }
  if (run.resulting_profile_version) {
    return `Updated -> v${run.resulting_profile_version}`;
  }
  return "Skipped";
}

async function triggerAudit() {
  if (!networkStore.requireOnline("run an audit")) return;
  busy = true;
  statusMessage = "";
  errorMessage = "";
  try {
    const res = await fetch("/api/audits/run", { method: "POST" });
    const body = (await res.json().catch(() => ({}))) as {
      rationale?: string;
      updatedProfile?: boolean;
      newVersion?: number | null;
      error?: string;
    };
    if (!res.ok) {
      errorMessage = body.error || "Failed to run audit job.";
    } else if (body.updatedProfile && body.newVersion) {
      statusMessage = `Audit updated taste profile to v${body.newVersion}. ${body.rationale ?? ""}`.trim();
    } else {
      statusMessage = body.rationale || "Audit job completed.";
    }
    await invalidateAll();
  } catch (err) {
    errorMessage = err instanceof Error ? err.message : "Network error.";
  } finally {
    busy = false;
  }
}
</script>

<div class="mx-auto max-w-5xl px-5 py-8 sm:px-8 sm:py-10 space-y-10">
  <header class="flex flex-wrap items-end justify-between gap-4 border-b sift-rule pb-5">
    <div>
      <p class="font-mono text-xs uppercase tracking-widest mb-1" style="color: var(--sift-muted);">
        Taste Profile Audit Pipeline
      </p>
      <h1 class="font-serif text-4xl font-medium tracking-tight">Audits</h1>
    </div>

    <div class="flex flex-wrap items-center gap-2">
      <button
        type="button"
        disabled={busy || !overview.worker_reachable}
        onclick={() => void triggerAudit()}
        class="sift-btn-primary rounded px-4 py-1.5 text-sm font-medium disabled:opacity-50"
      >
        {busy ? "Working…" : activeBatch ? "Check Batch Now" : "Run Audit Now"}
      </button>
      <a
        href="/settings"
        class="sift-btn-secondary rounded px-3 py-1.5 text-xs font-mono"
      >
        Taste Profile ->
      </a>
    </div>
  </header>

  {#if !overview.worker_reachable}
    <div
      class="rounded border px-4 py-2.5 text-sm"
      style="background-color: var(--sift-amber-soft); border-color: var(--sift-amber); color: var(--sift-amber);"
    >
      Worker control server is currently unreachable. Queued posts and saved history remain visible, but live batch polling and manual triggers are unavailable.
    </div>
  {/if}

  {#if statusMessage}
    <div class="rounded border sift-rule px-4 py-2.5 text-sm" style="background-color: var(--sift-surface);">
      {statusMessage}
    </div>
  {/if}

  {#if errorMessage}
    <div
      class="rounded border px-4 py-2.5 text-sm"
      style="color: var(--sift-accent); border-color: var(--sift-accent); background-color: var(--sift-accent-soft);"
    >
      {errorMessage}
    </div>
  {/if}

  <!-- Status Strip -->
  <section class="sift-surface rounded p-5 space-y-5 border sift-rule">
    <div class="grid gap-6 sm:grid-cols-4">
      <div class="space-y-1">
        <div class="font-mono text-[11px] uppercase tracking-wider" style="color: var(--sift-muted);">
          Status
        </div>
        <div>
          <span
            class="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-xs"
            style="color: {currentState.tone}; border-color: {currentState.tone}; background-color: {currentState.bg};"
          >
            <span class="h-1.5 w-1.5 rounded-full" style="background-color: {currentState.tone};"></span>
            {currentState.label}
          </span>
        </div>
      </div>

      <div class="space-y-1">
        <div class="font-mono text-[11px] uppercase tracking-wider" style="color: var(--sift-muted);">
          Next Nightly Run
        </div>
        <div class="text-sm font-medium">
          {formatShortDate(overview.next_nightly_run_iso, overview.timezone)}
        </div>
        <div class="font-mono text-[11px]" style="color: var(--sift-muted);">
          03:30 {overview.timezone}
        </div>
      </div>

      <div class="space-y-1">
        <div class="font-mono text-[11px] uppercase tracking-wider" style="color: var(--sift-muted);">
          Audit Mode
        </div>
        <div class="text-sm font-medium">
          {overview.batch_supported ? "OpenAI Batch (24h · 50% off)" : "Direct Sync Fallback"}
        </div>
        <div class="font-mono text-[11px] truncate" style="color: var(--sift-muted);" title={overview.audit_base_url}>
          {overview.audit_model || "Unconfigured"}
        </div>
      </div>

      <div class="space-y-1">
        <div class="font-mono text-[11px] uppercase tracking-wider" style="color: var(--sift-muted);">
          Queued Feedback
        </div>
        <div class="font-serif text-2xl font-medium leading-tight">
          {queuedPosts.length}
        </div>
        <div class="font-mono text-[11px]" style="color: var(--sift-muted);">
          {noteCount} note{noteCount === 1 ? "" : "s"} · {downCount} down{bothCount > 0 ? ` · ${bothCount} both` : ""}
        </div>
      </div>
    </div>

    {#if activeBatch}
      <div class="border-t sift-rule pt-4 space-y-3">
        <div class="flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
          <div class="space-x-3">
            <span><strong>Batch:</strong> {activeBatch.batchId}</span>
            <span style="color: var(--sift-muted);">model: {activeBatch.model}</span>
            <span style="color: var(--sift-muted);">posts: {activeBatch.postIds.length}</span>
          </div>
          <span style="color: var(--sift-muted);">
            {batchElapsed.label} of 24h window · polled every 15m
          </span>
        </div>

        <div class="h-1.5 w-full rounded-full overflow-hidden" style="background-color: var(--sift-rule);">
          <div
            class="h-full rounded-full transition-all"
            style="width: {batchElapsed.pct.toFixed(1)}%; background-color: var(--sift-amber);"
          ></div>
        </div>

        <div class="flex flex-wrap gap-x-5 gap-y-1 font-mono text-[11px]" style="color: var(--sift-muted);">
          <span>Submitted: {formatShortDate(activeBatch.submittedAt, overview.timezone)}</span>
          <span>Input file: {activeBatch.inputFileId}</span>
          <span>Custom ID: {activeBatch.customId}</span>
          {#if activeRun?.last_polled_at}
            <span>Last polled: {formatShortDate(activeRun.last_polled_at, overview.timezone)}</span>
          {/if}
        </div>

        {#if activeRun?.request_payload}
          <details class="rounded border sift-rule p-3 text-xs">
            <summary class="cursor-pointer font-mono" style="color: var(--sift-muted);">
              Inspect submitted batch request payload
            </summary>
            <pre class="mt-3 max-h-96 overflow-auto whitespace-pre-wrap break-words font-mono text-[11px] leading-relaxed">{JSON.stringify(activeRun.request_payload, null, 2)}</pre>
          </details>
        {/if}
      </div>
    {/if}
  </section>

  <!-- Queued Feedback -->
  <section class="space-y-4">
    <div class="flex flex-wrap items-baseline justify-between gap-2 border-b sift-rule pb-2">
      <h2 class="font-serif text-2xl font-medium">Queued Feedback (Next Batch)</h2>
      <span class="font-mono text-xs" style="color: var(--sift-muted);">
        {queuedPosts.length} unaudited item{queuedPosts.length === 1 ? "" : "s"}
      </span>
    </div>

    {#if queuedPosts.length === 0}
      <p class="text-sm py-4" style="color: var(--sift-muted);">
        Nothing queued for audit. Thumbs-down ratings and notes you add to tweets in Edition or Feed will appear here until the next audit runs.
      </p>
    {:else}
      <div class="divide-y sift-rule border rounded sift-rule">
        {#each queuedPosts as post (post.id)}
          <article class="p-4 space-y-2.5" style="background-color: var(--sift-surface);">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="flex flex-wrap items-center gap-2 text-xs">
                <span class="font-mono font-medium">@{post.author_handle}</span>
                {#if post.feedback === "down"}
                  <span
                    class="rounded border px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider"
                    style="color: var(--sift-accent); border-color: var(--sift-accent); background-color: var(--sift-accent-soft);"
                  >
                    Thumbs Down
                  </span>
                {/if}
                {#if post.user_note?.trim()}
                  <span
                    class="rounded border px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider"
                    style="color: var(--sift-amber); border-color: var(--sift-amber); background-color: var(--sift-amber-soft);"
                  >
                    Note
                  </span>
                {/if}
              </div>

              <div class="flex items-center gap-3 font-mono text-[11px]" style="color: var(--sift-muted);">
                <span>{formatShortDate(post.harvested_at, overview.timezone)}</span>
                {#if safeHref(post.url)}
                  <a href={safeHref(post.url)} target="_blank" rel="noopener noreferrer" class="underline underline-offset-2">
                    Tweet
                  </a>
                {/if}
              </div>
            </div>

            {#if post.user_note?.trim()}
              <div
                class="rounded border-l-2 px-3 py-2 text-sm"
                style="border-color: var(--sift-accent); background-color: var(--sift-canvas);"
              >
                <span class="font-mono text-[10px] uppercase tracking-wider mr-2" style="color: var(--sift-muted);">
                  Your note
                </span>
                {post.user_note}
              </div>
            {/if}

            <p class="text-sm leading-relaxed" style="color: var(--sift-muted);">
              {post.text.length > 320 ? `${post.text.slice(0, 320)}…` : post.text}
            </p>
          </article>
        {/each}
      </div>
    {/if}

    {#if overview.preview_payload}
      <details class="rounded border sift-rule p-4 text-xs" style="background-color: var(--sift-surface);">
        <summary class="cursor-pointer font-mono font-medium">
          Preview next audit request payload ({overview.preview_payload.mode === "batch" ? "OpenAI Batch 24h" : "Direct Sync"} · {overview.preview_payload.model})
        </summary>
        <div class="mt-4 space-y-4">
          <div>
            <div class="font-mono text-[10px] uppercase tracking-wider mb-1" style="color: var(--sift-muted);">
              System Prompt
            </div>
            <pre class="whitespace-pre-wrap break-words rounded border sift-rule p-3 font-mono text-[11px] leading-relaxed" style="background-color: var(--sift-canvas);">{overview.preview_payload.system}</pre>
          </div>
          <div>
            <div class="font-mono text-[10px] uppercase tracking-wider mb-1" style="color: var(--sift-muted);">
              User Prompt
            </div>
            <pre class="max-h-96 overflow-auto whitespace-pre-wrap break-words rounded border sift-rule p-3 font-mono text-[11px] leading-relaxed" style="background-color: var(--sift-canvas);">{overview.preview_payload.user}</pre>
          </div>
        </div>
      </details>
    {:else if queuedPosts.length > 0 && !overview.has_active_profile}
      <p class="text-xs" style="color: var(--sift-amber);">
        An active taste profile is required before audits can compile a request.
      </p>
    {/if}
  </section>

  <!-- History -->
  <section class="space-y-4">
    <div class="flex flex-wrap items-baseline justify-between gap-2 border-b sift-rule pb-2">
      <h2 class="font-serif text-2xl font-medium">Audit History</h2>
      <span class="font-mono text-xs" style="color: var(--sift-muted);">
        {overview.history.length} recorded run{overview.history.length === 1 ? "" : "s"}
      </span>
    </div>

    {#if overview.history.length === 0}
      <p class="text-sm py-4" style="color: var(--sift-muted);">
        No audit runs have been recorded yet. Future nightly batches, direct audits, and manual incremental recompiles will be logged here with their payloads and gate rationales.
      </p>
    {:else}
      <div class="divide-y sift-rule border rounded sift-rule overflow-hidden">
        {#each overview.history as run (run.id)}
          <div style="background-color: var(--sift-surface);">
            <button
              type="button"
              onclick={() => toggleRun(run.id)}
              class="w-full px-4 py-3 text-left flex flex-wrap items-center justify-between gap-3 hover:opacity-90 transition-opacity"
            >
              <div class="flex flex-wrap items-center gap-2.5 min-w-0">
                <span
                  class="rounded border px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider shrink-0"
                  style={statusBadgeStyle(run.status)}
                >
                  {run.status}
                </span>
                <span class="font-mono text-xs shrink-0" style="color: var(--sift-muted);">
                  {modeLabel(run.mode)}
                </span>
                <span class="text-sm font-medium truncate">
                  {outcomeText(run)}
                </span>
                <span class="font-mono text-[11px]" style="color: var(--sift-muted);">
                  ({run.post_ids?.length ?? 0} post{(run.post_ids?.length ?? 0) === 1 ? "" : "s"})
                </span>
              </div>

              <div class="flex items-center gap-4 font-mono text-[11px] shrink-0" style="color: var(--sift-muted);">
                {#if run.estimated_cost_usd > 0}
                  <span>{formatUsd(run.estimated_cost_usd)}</span>
                {/if}
                <span>{formatShortDate(run.submitted_at || run.created, overview.timezone)}</span>
                <span>{expandedRunId === run.id ? "−" : "+"}</span>
              </div>
            </button>

            {#if expandedRunId === run.id}
              <div class="border-t sift-rule px-4 py-4 space-y-4 text-xs" style="background-color: var(--sift-canvas);">
                {#if run.rationale}
                  <div>
                    <div class="font-mono text-[10px] uppercase tracking-wider mb-1" style="color: var(--sift-muted);">
                      Gate Rationale
                    </div>
                    <p class="text-sm leading-relaxed">{run.rationale}</p>
                  </div>
                {/if}

                {#if run.error_message}
                  <div style="color: var(--sift-accent);">
                    <div class="font-mono text-[10px] uppercase tracking-wider mb-1">Error</div>
                    <p class="font-mono text-xs">{run.error_message}</p>
                  </div>
                {/if}

                <div class="flex flex-wrap gap-x-5 gap-y-1 font-mono text-[11px]" style="color: var(--sift-muted);">
                  <span>Model: {run.model || "—"}</span>
                  {#if run.batch_id}
                    <span>Batch ID: {run.batch_id}</span>
                  {/if}
                  {#if run.input_file_id}
                    <span>Input File: {run.input_file_id}</span>
                  {/if}
                  {#if run.output_file_id}
                    <span>Output File: {run.output_file_id}</span>
                  {/if}
                  {#if run.completed_at}
                    <span>Completed: {formatShortDate(run.completed_at, overview.timezone)}</span>
                  {/if}
                </div>

                {#if run.feedback_snapshot?.length > 0}
                  <div class="space-y-2">
                    <div class="font-mono text-[10px] uppercase tracking-wider" style="color: var(--sift-muted);">
                      Feedback Snapshot ({run.feedback_snapshot.length})
                    </div>
                    <div class="space-y-2">
                      {#each run.feedback_snapshot as item (item.post_id)}
                        <div class="rounded border sift-rule p-2.5 space-y-1" style="background-color: var(--sift-surface);">
                          <div class="flex flex-wrap items-center gap-2 font-mono text-[11px]">
                            <span>@{item.author_handle}</span>
                            <span style="color: var(--sift-muted);">feedback={item.feedback}</span>
                          </div>
                          {#if item.user_note}
                            <div class="text-xs font-medium">Note: {item.user_note}</div>
                          {/if}
                          <div class="text-xs" style="color: var(--sift-muted);">{item.text}</div>
                        </div>
                      {/each}
                    </div>
                  </div>
                {/if}

                {#if run.request_payload}
                  <details class="rounded border sift-rule p-3">
                    <summary class="cursor-pointer font-mono" style="color: var(--sift-muted);">
                      Raw request payload
                    </summary>
                    <pre class="mt-2 max-h-80 overflow-auto whitespace-pre-wrap break-words font-mono text-[11px]">{JSON.stringify(run.request_payload, null, 2)}</pre>
                  </details>
                {/if}

                {#if run.gate_result}
                  <details class="rounded border sift-rule p-3">
                    <summary class="cursor-pointer font-mono" style="color: var(--sift-muted);">
                      Raw gate response
                    </summary>
                    <pre class="mt-2 overflow-auto whitespace-pre-wrap break-words font-mono text-[11px]">{JSON.stringify(run.gate_result, null, 2)}</pre>
                  </details>
                {/if}
              </div>
            {/if}
          </div>
        {/each}
      </div>
    {/if}
  </section>
</div>
