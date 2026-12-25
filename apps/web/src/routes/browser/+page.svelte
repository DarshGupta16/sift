<script lang="ts">
import type { FeedMode, PostRecord, SessionRecord } from "@sift/core";
import { onMount } from "svelte";
import { invalidateAll } from "$app/navigation";
import LiveDoomscrollPanel from "$lib/components/LiveDoomscrollPanel.svelte";
import NoVncViewer from "$lib/components/NoVncViewer.svelte";
import { formatShortDate } from "$lib/format";
import { liveStore } from "$lib/stores/live.svelte";
import { networkStore } from "$lib/stores/network.svelte";

let { data } = $props();

let feedMode = $state<FeedMode>("for_you");
let postCap = $state(40);
let busy = $state(false);
let actionError = $state("");
let workerPaused = $state(false);
let loadingPosts = $state(false);

let inspectedSession = $state<SessionRecord | null>(null);
let sessionPosts = $state<PostRecord[]>([]);
let recentSessions = $state<SessionRecord[]>([]);

let initialized = false;
$effect(() => {
  if (initialized) return;
  initialized = true;
  feedMode = data.feedMode;
  postCap = data.postCap;
  workerPaused = Boolean(data.workerStatus?.session_paused);
  inspectedSession = data.initialSession ?? null;
  sessionPosts = data.initialPosts ?? [];
  recentSessions = data.recentSessions ?? [];
});

// Keep server-refreshed sessions in sync when no newer live override occurred.
$effect(() => {
  const incomingRecent = data.recentSessions ?? [];
  if (incomingRecent.length > 0 && recentSessions.length === 0) {
    recentSessions = incomingRecent;
  }
});

let runningSession = $derived.by(() => {
  if (inspectedSession?.status === "running") return inspectedSession;
  return recentSessions.find((s) => s.status === "running") ?? data.runningSession ?? null;
});

let isRunning = $derived(Boolean(runningSession));

let postsFetchSeq = 0;
let postsAbortController: AbortController | null = null;

async function fetchPostsForSession(sessionId: string) {
  postsAbortController?.abort();
  const controller = new AbortController();
  postsAbortController = controller;
  const seq = ++postsFetchSeq;
  loadingPosts = true;
  try {
    const res = await fetch(`/api/posts?session_id=${encodeURIComponent(sessionId)}&limit=150`, {
      signal: controller.signal,
    });
    if (seq !== postsFetchSeq || controller.signal.aborted || !res.ok) return;
    const body = (await res.json()) as { posts?: PostRecord[] };
    if (
      seq === postsFetchSeq &&
      !controller.signal.aborted &&
      inspectedSession?.id === sessionId &&
      Array.isArray(body.posts)
    ) {
      sessionPosts = body.posts;
    }
  } catch {
    // Keep existing posts visible on abort or transient fetch failure.
  } finally {
    if (seq === postsFetchSeq) {
      loadingPosts = false;
    }
  }
}

async function selectSession(session: SessionRecord) {
  inspectedSession = session;
  await fetchPostsForSession(session.id);
}

async function syncWorkerStatus() {
  try {
    const res = await fetch("/api/sessions/status");
    if (!res.ok) return;
    const body = (await res.json()) as { session_paused?: boolean };
    workerPaused = Boolean(body.session_paused);
  } catch {
    // Ignore transient status poll errors.
  }
}

function upsertPost(list: PostRecord[], next: PostRecord): PostRecord[] {
  const idx = list.findIndex((p) => p.id === next.id);
  if (idx >= 0) {
    const copy = list.slice();
    copy[idx] = next;
    return copy;
  }
  return [next, ...list];
}

function upsertSession(list: SessionRecord[], next: SessionRecord): SessionRecord[] {
  const idx = list.findIndex((s) => s.id === next.id);
  if (idx >= 0) {
    const copy = list.slice();
    copy[idx] = next;
    return copy;
  }
  return [next, ...list].slice(0, 8);
}

onMount(() => {
  const unsub = liveStore.subscribe((event) => {
    const record = event.record;
    if (!record) return;

    if (event.collection === "sessions") {
      const s = record as unknown as SessionRecord;
      if (!s.id) return;
      recentSessions = upsertSession(recentSessions, s);

      if (inspectedSession?.id === s.id) {
        inspectedSession = s;
      } else if (event.action === "create" || s.status === "running") {
        const wasDifferent = inspectedSession?.id !== s.id;
        inspectedSession = s;
        if (wasDifferent) {
          sessionPosts = [];
          void fetchPostsForSession(s.id);
        }
      }

      if (s.status !== "running" && workerPaused) {
        workerPaused = false;
      }
      return;
    }

    if (event.collection === "posts") {
      const p = record as unknown as PostRecord;
      if (!p.id) return;
      if (event.action === "delete") {
        sessionPosts = sessionPosts.filter((existing) => existing.id !== p.id);
        return;
      }
      if (!inspectedSession || p.session_id === inspectedSession.id) {
        sessionPosts = upsertPost(sessionPosts, p);
      }
    }
  });

  const statusInterval = setInterval(() => {
    if (isRunning) {
      void syncWorkerStatus();
    }
  }, 5000);

  return () => {
    unsub();
    clearInterval(statusInterval);
    postsAbortController?.abort();
  };
});

async function runNow() {
  if (!networkStore.requireOnline("control the harvester")) return;
  busy = true;
  actionError = "";
  try {
    const res = await fetch("/api/sessions/run", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ feed_mode: feedMode, session_post_cap: postCap }),
    });
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      actionError = body.error || "Could not start session.";
      return;
    }
    workerPaused = false;
    await invalidateAll();
  } catch (err) {
    actionError = err instanceof Error ? err.message : "Network error.";
  } finally {
    busy = false;
  }
}

async function togglePause() {
  if (!networkStore.requireOnline("control the harvester")) return;
  busy = true;
  actionError = "";
  const endpoint = workerPaused ? "/api/sessions/resume" : "/api/sessions/pause";
  try {
    const res = await fetch(endpoint, { method: "POST" });
    const body = (await res.json().catch(() => ({}))) as { error?: string; paused?: boolean };
    if (!res.ok) {
      actionError = body.error || `Could not ${workerPaused ? "resume" : "pause"} session.`;
      return;
    }
    workerPaused = Boolean(body.paused);
  } catch (err) {
    actionError = err instanceof Error ? err.message : "Network error.";
  } finally {
    busy = false;
  }
}

async function stopSession() {
  if (!networkStore.requireOnline("control the harvester")) return;
  busy = true;
  actionError = "";
  try {
    const res = await fetch("/api/sessions/abort", { method: "POST" });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      actionError = body.error || "Could not stop session.";
      return;
    }
    workerPaused = false;
    await invalidateAll();
  } catch (err) {
    actionError = err instanceof Error ? err.message : "Network error.";
  } finally {
    busy = false;
  }
}
</script>

<div class="mx-auto max-w-7xl px-5 py-8 sm:px-8 sm:py-10 space-y-8">
  <header class="flex flex-wrap items-end justify-between gap-4 border-b sift-rule pb-5">
    <div>
      <p class="font-mono text-xs uppercase tracking-widest mb-1" style="color: var(--sift-muted);">
        Live Embedded Chromium & Realtime Harvest
      </p>
      <h1 class="font-serif text-4xl font-medium tracking-tight">Browser</h1>
    </div>

    <div class="flex flex-wrap items-center gap-2.5">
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
          onclick={togglePause}
          class="sift-btn-secondary rounded px-4 py-1.5 text-xs font-mono uppercase tracking-wider"
          style={workerPaused
            ? "border-color: var(--sift-green); color: var(--sift-green); background-color: var(--sift-green-soft);"
            : "border-color: var(--sift-amber); color: var(--sift-amber); background-color: var(--sift-amber-soft);"}
        >
          {workerPaused ? "Resume" : "Pause"}
        </button>

        <button
          type="button"
          disabled={busy}
          onclick={stopSession}
          class="sift-btn-secondary rounded px-4 py-1.5 text-xs font-mono uppercase tracking-wider"
          style="border-color: var(--sift-accent); color: var(--sift-accent); background-color: var(--sift-accent-soft);"
        >
          Stop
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

  <div class="grid gap-6 xl:grid-cols-12 items-start">
    <div class="xl:col-span-7">
      <NoVncViewer viewOnly={isRunning} />
    </div>
    <div class="xl:col-span-5">
      <LiveDoomscrollPanel
        session={inspectedSession}
        posts={sessionPosts}
        recentEvents={liveStore.recentEvents}
        watchlistRules={data.watchlistRules}
        relevanceThreshold={data.relevanceThreshold}
        timeZone={data.timeZone}
        isPaused={workerPaused}
        liveConnected={liveStore.connected}
        {loadingPosts}
        onClearEvents={() => liveStore.clearEvents()}
      />
    </div>
  </div>

  <section class="space-y-3">
    <h2 class="font-serif text-xl font-medium border-b sift-rule pb-2">Recent Sessions</h2>
    {#if recentSessions.length === 0}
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
              <th class="py-2 pr-4 font-normal uppercase tracking-wider">Started</th>
              <th class="py-2 font-normal uppercase tracking-wider text-right">Inspect</th>
            </tr>
          </thead>
          <tbody class="divide-y sift-rule">
            {#each recentSessions as s (s.id)}
              <tr
                class="transition-colors cursor-pointer"
                style={inspectedSession?.id === s.id ? "background-color: var(--sift-tint);" : ""}
                onclick={() => void selectSession(s)}
              >
                <td class="py-2.5 pr-4">{s.window_label}</td>
                <td class="py-2.5 pr-4">
                  <span
                    class="px-1.5 py-0.5 rounded uppercase text-[10px] tracking-wider"
                    style="background-color: {s.status === 'completed' ? 'var(--sift-green-soft)' : s.status === 'running' ? 'var(--sift-amber-soft)' : 'var(--sift-accent-soft)'}; color: {s.status === 'completed' ? 'var(--sift-green)' : s.status === 'running' ? 'var(--sift-amber)' : 'var(--sift-accent)'};"
                  >
                    {s.status === "running" && workerPaused ? "paused" : s.status}
                  </span>
                </td>
                <td class="py-2.5 pr-4">{s.feed_mode}</td>
                <td class="py-2.5 pr-4">{s.posts_harvested}</td>
                <td class="py-2.5 pr-4">{s.posts_scored}</td>
                <td class="py-2.5 pr-4" style="color: var(--sift-muted);">
                  {formatShortDate(s.started_at, data.timeZone)}
                </td>
                <td class="py-2.5 text-right">
                  <button
                    type="button"
                    class="underline underline-offset-2"
                    style="color: {inspectedSession?.id === s.id ? 'var(--sift-accent)' : 'var(--sift-muted)'};"
                  >
                    {inspectedSession?.id === s.id ? "Viewing" : "View"}
                  </button>
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    {/if}
  </section>
</div>
