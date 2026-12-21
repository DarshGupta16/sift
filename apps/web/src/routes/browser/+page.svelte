<script lang="ts">
import type { FeedMode } from "@sift/core";
import { invalidateAll } from "$app/navigation";
import NoVncViewer from "$lib/components/NoVncViewer.svelte";
import { formatShortDate } from "$lib/format";

let { data } = $props();

let feedMode = $state<FeedMode>("for_you");
let postCap = $state(40);
let busy = $state(false);
let actionError = $state("");

let initialized = false;
$effect(() => {
  if (initialized) return;
  initialized = true;
  feedMode = data.feedMode;
  postCap = data.postCap;
});

let isRunning = $derived(Boolean(data.runningSession));

async function runNow() {
  busy = true;
  actionError = "";
  try {
    const res = await fetch("/api/sessions/run", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ feed_mode: feedMode, session_post_cap: postCap }),
    });
    const body = (await res.json()) as { error?: string };
    if (!res.ok) {
      actionError = body.error || "Could not start session.";
      return;
    }
    await invalidateAll();
  } finally {
    busy = false;
  }
}

async function abortSession() {
  busy = true;
  actionError = "";
  try {
    const res = await fetch("/api/sessions/abort", { method: "POST" });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      actionError = body.error || "Could not abort session.";
      return;
    }
    await invalidateAll();
  } catch (err) {
    actionError = err instanceof Error ? err.message : "Network error.";
  } finally {
    busy = false;
  }
}
</script>

<div class="mx-auto max-w-6xl px-5 py-8 sm:px-8 sm:py-10 space-y-8">
  <header class="flex flex-wrap items-end justify-between gap-4 border-b sift-rule pb-5">
    <div>
      <p class="font-mono text-xs uppercase tracking-widest mb-1" style="color: var(--sift-muted);">
        Live Embedded Chromium
      </p>
      <h1 class="font-serif text-4xl font-medium tracking-tight">Browser</h1>
    </div>

    <div class="flex flex-wrap items-center gap-3">
      <select
        aria-label="Feed mode"
        bind:value={feedMode}
        disabled={isRunning}
        class="sift-input rounded px-3 py-1.5 text-xs font-mono"
      >
        <option value="for_you">For You</option>
        <option value="both">For You + Following</option>
      </select>

      <label class="flex items-center gap-1.5 text-xs font-mono" style="color: var(--sift-muted);">
        <span>Cap</span>
        <input
          type="number"
          min="1"
          max="300"
          bind:value={postCap}
          disabled={isRunning}
          class="sift-input rounded px-2 py-1.5 w-16 text-center"
        />
      </label>

      {#if isRunning}
        <button
          type="button"
          disabled={busy}
          onclick={abortSession}
          class="sift-btn-secondary rounded px-4 py-1.5 text-xs font-mono uppercase tracking-wider"
          style="border-color: var(--sift-accent); color: var(--sift-accent);"
        >
          Abort
        </button>
      {:else}
        <button
          type="button"
          disabled={busy}
          onclick={runNow}
          class="sift-btn-primary rounded px-4 py-1.5 text-xs font-mono uppercase tracking-wider"
        >
          Run Now
        </button>
      {/if}
    </div>
  </header>

  {#if actionError}
    <p class="text-sm rounded border px-4 py-2" style="color: var(--sift-accent); border-color: var(--sift-accent); background-color: var(--sift-accent-soft);">
      {actionError}
    </p>
  {/if}

  <NoVncViewer viewOnly={isRunning} />

  <section class="space-y-3">
    <h2 class="font-serif text-xl font-medium border-b sift-rule pb-2">Recent Sessions</h2>
    {#if data.recentSessions.length === 0}
      <p class="text-sm" style="color: var(--sift-muted);">No sessions recorded yet.</p>
    {:else}
      <div class="overflow-x-auto">
        <table class="w-full text-left text-xs font-mono">
          <thead>
            <tr class="border-b sift-rule" style="color: var(--sift-muted);">
              <th class="py-2 pr-4 font-normal uppercase tracking-wider">Window</th>
              <th class="py-2 pr-4 font-normal uppercase tracking-wider">Status</th>
              <th class="py-2 pr-4 font-normal uppercase tracking-wider">Feed</th>
              <th class="py-2 pr-4 font-normal uppercase tracking-wider">Harvested</th>
              <th class="py-2 pr-4 font-normal uppercase tracking-wider">Scored</th>
              <th class="py-2 font-normal uppercase tracking-wider">Started</th>
            </tr>
          </thead>
          <tbody class="divide-y sift-rule">
            {#each data.recentSessions as s (s.id)}
              <tr>
                <td class="py-2.5 pr-4">{s.window_label}</td>
                <td class="py-2.5 pr-4">
                  <span
                    class="px-1.5 py-0.5 rounded uppercase text-[10px] tracking-wider"
                    style="background-color: {s.status === 'completed' ? 'var(--sift-green-soft)' : s.status === 'running' ? 'var(--sift-amber-soft)' : 'var(--sift-accent-soft)'}; color: {s.status === 'completed' ? 'var(--sift-green)' : s.status === 'running' ? 'var(--sift-amber)' : 'var(--sift-accent)'};"
                  >
                    {s.status}
                  </span>
                </td>
                <td class="py-2.5 pr-4">{s.feed_mode}</td>
                <td class="py-2.5 pr-4">{s.posts_harvested}</td>
                <td class="py-2.5 pr-4">{s.posts_scored}</td>
                <td class="py-2.5" style="color: var(--sift-muted);">
                  {formatShortDate(s.started_at, data.timeZone)}
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    {/if}
  </section>
</div>
