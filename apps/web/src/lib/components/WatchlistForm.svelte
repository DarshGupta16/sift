<script lang="ts">
import { networkStore } from "$lib/stores/network.svelte";
import type { WatchlistRuleRecord } from "@sift/core";

interface Props {
  onCreated?: (rule: WatchlistRuleRecord) => void;
  compact?: boolean;
}

let { onCreated, compact = false }: Props = $props();

let userIntent = $state("");
let threshold = $state(0.7);
let requireUpcoming = $state(true);
let busy = $state(false);
let errorMsg = $state("");

async function submit(e: SubmitEvent) {
  e.preventDefault();
  if (!networkStore.requireOnline("add a watchlist rule")) return;
  if (!userIntent.trim()) return;
  busy = true;
  errorMsg = "";

  try {
    const res = await fetch("/api/watchlist", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        user_intent: userIntent.trim(),
        threshold,
        require_upcoming: requireUpcoming,
        enabled: true,
      }),
    });
    const data = (await res.json()) as WatchlistRuleRecord & { error?: string };
    if (!res.ok) {
      errorMsg = data.error || "Failed to compile Watchlist rule.";
      return;
    }
    userIntent = "";
    threshold = 0.7;
    requireUpcoming = true;
    onCreated?.(data);
  } catch (err) {
    errorMsg = err instanceof Error ? err.message : "Network error.";
  } finally {
    busy = false;
  }
}
</script>

<form onsubmit={submit} class="space-y-4">
  <label class="block space-y-1.5">
    <span class="text-xs font-mono uppercase tracking-wider" style="color: var(--sift-muted);">
      What should Sift watch for?
    </span>
    <textarea
      bind:value={userIntent}
      rows={compact ? 2 : 3}
      required
      placeholder="e.g., Upcoming AI hackathons in Bengaluru with open registration, or major open-weight LLM releases."
      class="sift-input w-full rounded px-3 py-2 text-sm"
    ></textarea>
  </label>

  <div class="flex flex-wrap items-center justify-between gap-4">
    <label class="flex items-center gap-3 text-xs font-mono">
      <span style="color: var(--sift-muted);">Threshold</span>
      <input
        type="range"
        min="0.3"
        max="0.95"
        step="0.05"
        bind:value={threshold}
        class="w-28 accent-[var(--sift-accent)]"
      />
      <span>{Math.round(threshold * 100)}%</span>
    </label>

    <label class="flex items-center gap-2 text-xs">
      <input type="checkbox" bind:checked={requireUpcoming} class="accent-[var(--sift-accent)]" />
      <span>Require open / upcoming only</span>
    </label>

    <button
      type="submit"
      disabled={busy || !userIntent.trim()}
      class="sift-btn-primary rounded px-4 py-1.5 text-sm font-medium"
    >
      {busy ? "Compiling…" : "Add Rule"}
    </button>
  </div>

  {#if errorMsg}
    <p class="text-xs" style="color: var(--sift-accent);">{errorMsg}</p>
  {/if}
</form>
