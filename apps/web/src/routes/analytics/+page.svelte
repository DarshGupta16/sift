<script lang="ts">
import type { UsageSummary, UsageTimeframe } from "@sift/core";
import UsageChart from "$lib/components/UsageChart.svelte";
import { formatCompactNumber, formatUsd } from "$lib/format";

let { data } = $props();

let summary = $state<UsageSummary | null>(null);
let activeTimeframe = $state<UsageTimeframe>("daily");
let loading = $state(false);
let errorMsg = $state("");
let initialized = false;
let abortController: AbortController | null = null;
let fetchSeq = 0;

$effect(() => {
  if (!initialized) {
    initialized = true;
    summary = data.summary;
    activeTimeframe = data.timeframe;
    return;
  }
  if (activeTimeframe === data.timeframe) {
    summary = data.summary;
  }
});

async function selectTimeframe(tf: UsageTimeframe) {
  if (tf === activeTimeframe) return;
  abortController?.abort();
  const controller = new AbortController();
  abortController = controller;
  const seq = ++fetchSeq;
  loading = true;
  errorMsg = "";
  try {
    const res = await fetch(`/api/analytics?timeframe=${tf}`, {
      signal: controller.signal,
    });
    if (seq !== fetchSeq || controller.signal.aborted) return;
    if (!res.ok) {
      errorMsg = "Failed to load usage analytics.";
      return;
    }
    const nextSummary = (await res.json()) as UsageSummary;
    if (seq !== fetchSeq || controller.signal.aborted) return;
    activeTimeframe = tf;
    summary = nextSummary;
  } catch (err) {
    if (controller.signal.aborted || seq !== fetchSeq) return;
    errorMsg = err instanceof Error ? err.message : "Failed to load usage analytics.";
  } finally {
    if (seq === fetchSeq) {
      loading = false;
    }
  }
}
</script>

<div class="mx-auto max-w-5xl px-5 py-8 sm:px-8 sm:py-10 space-y-10">
  <header class="flex flex-wrap items-end justify-between gap-4 border-b sift-rule pb-5">
    <div>
      <p class="font-mono text-xs uppercase tracking-widest mb-1" style="color: var(--sift-muted);">
        Append-Only Usage Ledger
      </p>
      <h1 class="font-serif text-4xl font-medium tracking-tight">Usage & Cost</h1>
    </div>

    <div class="inline-flex rounded border sift-rule overflow-hidden font-mono text-xs">
      {#each [
        { id: "daily", label: "Daily" },
        { id: "weekly", label: "Weekly" },
        { id: "monthly", label: "Monthly" },
      ] as opt}
        <button
          type="button"
          onclick={() => void selectTimeframe(opt.id as UsageTimeframe)}
          class="px-3.5 py-1.5 transition-colors"
          style={activeTimeframe === opt.id
            ? "background-color: var(--sift-ink); color: var(--sift-canvas);"
            : "background-color: transparent; color: var(--sift-muted);"}
        >
          {opt.label}
        </button>
      {/each}
    </div>
  </header>

  {#if errorMsg}
    <p class="text-sm rounded border px-4 py-2" style="color: var(--sift-accent); border-color: var(--sift-accent); background-color: var(--sift-accent-soft);">
      {errorMsg}
    </p>
  {/if}

  {#if summary}
    {#if summary.unpriced_models.length > 0}
      <div
        class="rounded border px-4 py-2.5 text-sm flex flex-wrap items-center justify-between gap-2"
        style="background-color: var(--sift-amber-soft); border-color: var(--sift-amber); color: var(--sift-amber);"
      >
        <span>
          <strong>Unpriced model{summary.unpriced_models.length > 1 ? "s" : ""}:</strong>
          {summary.unpriced_models.join(", ")}
        </span>
        <a href="/settings" class="underline underline-offset-2 font-medium">
          Set pricing in Settings →
        </a>
      </div>
    {/if}

    <section class="grid gap-6 sm:grid-cols-4 border-b sift-rule pb-8">
      <div>
        <div class="font-mono text-[11px] uppercase tracking-wider" style="color: var(--sift-muted);">
          Lifetime Cost
        </div>
        <div class="font-serif text-3xl font-medium mt-1">
          {formatUsd(summary.lifetime.estimated_cost_usd)}
        </div>
      </div>
      <div>
        <div class="font-mono text-[11px] uppercase tracking-wider" style="color: var(--sift-muted);">
          Lifetime Tokens
        </div>
        <div class="font-serif text-3xl font-medium mt-1">
          {formatCompactNumber(summary.lifetime.total_tokens)}
        </div>
      </div>
      <div>
        <div class="font-mono text-[11px] uppercase tracking-wider" style="color: var(--sift-muted);">
          Input / Output
        </div>
        <div class="font-mono text-sm mt-2.5">
          {formatCompactNumber(summary.lifetime.input_tokens)} / {formatCompactNumber(summary.lifetime.output_tokens)}
        </div>
      </div>
      <div>
        <div class="font-mono text-[11px] uppercase tracking-wider" style="color: var(--sift-muted);">
          API Calls
        </div>
        <div class="font-serif text-3xl font-medium mt-1">
          {summary.lifetime.calls}
        </div>
      </div>
    </section>

    <div class={loading ? "opacity-60 transition-opacity space-y-10" : "space-y-10"}>
      <UsageChart
        title={`${activeTimeframe[0].toUpperCase()}${activeTimeframe.slice(1)} Spend`}
        items={summary.buckets.map((b) => ({
          label: b.bucket,
          tokens: b.total_tokens,
          cost: b.estimated_cost_usd,
          calls: b.calls,
        }))}
        mode="cost"
      />

      <div class="grid gap-10 md:grid-cols-2">
        <UsageChart
          title="By Operation"
          items={summary.by_operation.map((o) => ({
            label: o.key,
            tokens: o.total_tokens,
            cost: o.estimated_cost_usd,
            calls: o.calls,
          }))}
          mode="cost"
        />

        <UsageChart
          title="By Model"
          items={summary.by_model.map((m) => ({
            label: m.key,
            tokens: m.total_tokens,
            cost: m.estimated_cost_usd,
            calls: m.calls,
          }))}
          mode="tokens"
        />
      </div>
    </div>
  {/if}
</div>
