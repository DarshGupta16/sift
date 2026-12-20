<script lang="ts">
import type { FeedMode, ScheduleWindow } from "@sift/core";
import { onDestroy, onMount } from "svelte";
import { goto, invalidateAll } from "$app/navigation";
import ApiCredentialsForm from "$lib/components/ApiCredentialsForm.svelte";
import NoVncViewer from "$lib/components/NoVncViewer.svelte";
import ThemeToggle from "$lib/components/ThemeToggle.svelte";
import WatchlistForm from "$lib/components/WatchlistForm.svelte";
import WindowEditor from "$lib/components/WindowEditor.svelte";

let { data } = $props();

const STEPS = [
  { id: "system", label: "1. Keys & Models" },
  { id: "auth", label: "2. Connect X" },
  { id: "profile", label: "3. Taste Profile" },
  { id: "watchlist", label: "4. Radar Rules" },
  { id: "schedule", label: "5. Schedule" },
] as const;

type StepId = (typeof STEPS)[number]["id"];

let step = $state<StepId>("system");
let timezone = $state("UTC");
let manualDesc = $state("");
let humanSummary = $state("");
let scoutInstructions = $state("");
let windows = $state<ScheduleWindow[]>([]);
let feedMode = $state<FeedMode>("for_you");
let postCap = $state(40);

let busy = $state(false);
let bootstrapRunning = $state(false);
let statusMsg = $state("");
let errorMsg = $state("");
let bootstrapPollTimer: ReturnType<typeof setInterval> | null = null;

function stopBootstrapPolling() {
  if (bootstrapPollTimer) {
    clearInterval(bootstrapPollTimer);
    bootstrapPollTimer = null;
  }
}

async function refreshProfileFromServer(): Promise<boolean> {
  const res = await fetch("/api/profile");
  if (!res.ok) return false;
  const body = (await res.json()) as {
    active?: {
      human_summary: string;
      telegraphic_instructions: string;
      audit_diff_note?: string;
    } | null;
  };
  if (body.active) {
    humanSummary = body.active.human_summary;
    scoutInstructions = body.active.telegraphic_instructions;
    return true;
  }
  return false;
}

function startBootstrapPolling() {
  stopBootstrapPolling();
  bootstrapRunning = true;
  bootstrapPollTimer = setInterval(async () => {
    try {
      const healthRes = await fetch("/api/health");
      if (!healthRes.ok) return;
      const health = (await healthRes.json()) as {
        worker?: { running_session_id?: string | null };
      };
      if (health.worker?.running_session_id) {
        bootstrapRunning = true;
        return;
      }
      stopBootstrapPolling();
      bootstrapRunning = false;
      const loaded = await refreshProfileFromServer();
      await invalidateAll();
      if (loaded) {
        statusMsg =
          "Bootstrap scrape finished. Review your draft profile below, edit if needed, and confirm.";
      } else {
        errorMsg =
          "Bootstrap finished without generating a profile draft. Try the manual fallback below.";
      }
    } catch {
      // Keep polling on transient network blips.
    }
  }, 2500);
}

onDestroy(() => {
  stopBootstrapPolling();
});

$effect(() => {
  timezone = data.settings.timezone || "UTC";
  windows = data.settings.schedule_windows;
  feedMode = data.settings.feed_mode;
  postCap = data.settings.session_post_cap;
  if (data.activeProfile && !humanSummary) {
    humanSummary = data.activeProfile.human_summary;
    scoutInstructions = data.activeProfile.telegraphic_instructions;
  }
});

onMount(() => {
  try {
    const detected = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (detected) timezone = detected;
  } catch {
    // Keep server default timezone.
  }
});

async function goToStep(next: StepId) {
  if (next !== "profile") stopBootstrapPolling();
  step = next;
  statusMsg = "";
  errorMsg = "";
  await fetch("/api/onboarding/step", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ step: next }),
  });
}

async function openXLogin() {
  busy = true;
  errorMsg = "";
  statusMsg = "";
  try {
    const res = await fetch("/api/browser/open-login", { method: "POST" });
    const body = (await res.json()) as { error?: string };
    if (!res.ok) {
      errorMsg = body.error || "Could not open X login page.";
    } else {
      statusMsg = "Sign into X inside the viewer below, then click Verify Login.";
    }
  } finally {
    busy = false;
  }
}

async function verifyLogin() {
  busy = true;
  errorMsg = "";
  statusMsg = "";
  try {
    const res = await fetch("/api/browser/verify-auth", { method: "POST" });
    const body = (await res.json()) as {
      authenticated?: boolean;
      reason?: string;
      error?: string;
    };
    if (body.authenticated) {
      statusMsg = "Authenticated with X. You can continue.";
      await invalidateAll();
    } else {
      errorMsg =
        body.reason || body.error || "Login not detected yet. Complete sign-in and try again.";
    }
  } finally {
    busy = false;
  }
}

async function startBootstrapScrape() {
  busy = true;
  errorMsg = "";
  statusMsg = "";
  try {
    const res = await fetch("/api/sessions/bootstrap", { method: "POST" });
    const body = (await res.json()) as { error?: string };
    if (!res.ok) {
      errorMsg = body.error || "Could not start bootstrap scrape.";
      if (res.status === 409) {
        startBootstrapPolling();
      }
    } else {
      statusMsg =
        "Bootstrap scrape running. Watch the live browser below — your draft will populate automatically when done.";
      startBootstrapPolling();
    }
  } finally {
    busy = false;
  }
}

async function compileManualProfile() {
  busy = true;
  errorMsg = "";
  statusMsg = "";
  try {
    const res = await fetch("/api/profile/bootstrap-manual", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ description: manualDesc }),
    });
    const body = (await res.json()) as {
      profile?: { human_summary: string; telegraphic_instructions: string };
      error?: string;
    };
    if (!res.ok || !body.profile) {
      errorMsg = body.error || "Manual profile compilation failed.";
      return;
    }
    humanSummary = body.profile.human_summary;
    scoutInstructions = body.profile.telegraphic_instructions;
    statusMsg = "Draft compiled. Review, edit if needed, and confirm.";
    await invalidateAll();
  } finally {
    busy = false;
  }
}

async function confirmProfile() {
  busy = true;
  errorMsg = "";
  try {
    const res = await fetch("/api/profile", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        human_summary: humanSummary,
        telegraphic_instructions: scoutInstructions,
        audit_diff_note: "Confirmed during onboarding",
      }),
    });
    if (!res.ok) {
      errorMsg = "Both summary and scout instructions are required.";
      return;
    }
    await invalidateAll();
    await goToStep("watchlist");
  } finally {
    busy = false;
  }
}

async function finish(runFirstSession: boolean) {
  busy = true;
  errorMsg = "";
  try {
    await fetch("/api/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        timezone,
        schedule_windows: windows,
        feed_mode: feedMode,
        session_post_cap: postCap,
      }),
    });

    const res = await fetch("/api/onboarding/complete", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ run_first_session: runFirstSession }),
    });
    if (!res.ok) {
      errorMsg = "Failed to finalize onboarding.";
      return;
    }
    await goto(runFirstSession ? "/browser" : "/");
  } finally {
    busy = false;
  }
}
</script>

<div class="mx-auto max-w-4xl px-5 py-8 sm:px-8 sm:py-12 space-y-8">
  <header class="flex items-center justify-between border-b sift-rule pb-5">
    <div>
      <p class="font-mono text-xs uppercase tracking-widest" style="color: var(--sift-muted);">
        First-Run Setup
      </p>
      <h1 class="font-serif text-4xl font-medium tracking-tight">
        Sift<span style="color: var(--sift-accent);">.</span>
      </h1>
    </div>
    <ThemeToggle />
  </header>

  <nav class="flex flex-wrap gap-2 border-b sift-rule pb-4" aria-label="Onboarding steps">
    {#each STEPS as s}
      <button
        type="button"
        onclick={() => void goToStep(s.id)}
        class="font-mono text-xs px-3 py-1.5 rounded border transition-colors"
        style={step === s.id
          ? "background-color: var(--sift-ink); color: var(--sift-canvas); border-color: var(--sift-ink);"
          : "border-color: var(--sift-hairline); color: var(--sift-muted);"}
      >
        {s.label}
      </button>
    {/each}
  </nav>

  {#if errorMsg}
    <p class="text-sm rounded border px-4 py-2.5" style="color: var(--sift-accent); border-color: var(--sift-accent); background-color: var(--sift-accent-soft);">
      {errorMsg}
    </p>
  {/if}
  {#if statusMsg}
    <p class="text-sm rounded border px-4 py-2.5" style="color: var(--sift-green); border-color: var(--sift-green); background-color: var(--sift-green-soft);">
      {statusMsg}
    </p>
  {/if}

  {#if step === "system"}
    <section class="space-y-6">
      <div class="flex flex-wrap gap-3 font-mono text-xs">
        <span
          class="px-2.5 py-1 rounded border"
          style="border-color: {data.pbHealth.ok ? 'var(--sift-green)' : 'var(--sift-accent)'}; color: {data.pbHealth.ok ? 'var(--sift-green)' : 'var(--sift-accent)'};"
        >
          PocketBase: {data.pbHealth.ok ? "OK" : "Down"}
        </span>
        <span
          class="px-2.5 py-1 rounded border"
          style="border-color: {data.workerStatus.ok ? 'var(--sift-green)' : 'var(--sift-accent)'}; color: {data.workerStatus.ok ? 'var(--sift-green)' : 'var(--sift-accent)'};"
        >
          Worker: {data.workerStatus.ok ? "OK" : "Down"}
        </span>
        <span
          class="px-2.5 py-1 rounded border"
          style="border-color: {data.workerStatus.novnc_ready ? 'var(--sift-green)' : 'var(--sift-amber)'}; color: {data.workerStatus.novnc_ready ? 'var(--sift-green)' : 'var(--sift-amber)'};"
        >
          Chromium / noVNC: {data.workerStatus.novnc_ready ? "Ready" : "Pending"}
        </span>
      </div>

      <label class="block max-w-xs space-y-1">
        <span class="font-mono text-xs uppercase tracking-wider" style="color: var(--sift-muted);">
          Timezone (governs schedule & brief date)
        </span>
        <input type="text" bind:value={timezone} class="sift-input w-full rounded px-3 py-2 font-mono text-xs" />
      </label>

      <div class="sift-surface rounded p-6">
        <ApiCredentialsForm
          credentials={data.credentials}
          hasEncryptionKey={data.hasEncryptionKey}
          onSaved={() => void invalidateAll()}
        />
      </div>

      <div class="flex justify-end">
        <button type="button" onclick={() => void goToStep("auth")} class="sift-btn-primary rounded px-5 py-2 text-sm font-medium">
          Continue to X Login →
        </button>
      </div>
    </section>
  {:else if step === "auth"}
    <section class="space-y-5">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <p class="text-sm max-w-xl" style="color: var(--sift-muted);">
          Log into <code>x.com</code> directly inside the embedded browser below. Your session stays inside your self-hosted Docker volume.
        </p>
        <div class="flex gap-2">
          <button type="button" disabled={busy} onclick={openXLogin} class="sift-btn-secondary rounded px-3.5 py-1.5 text-xs font-mono">
            Open X Login
          </button>
          <button type="button" disabled={busy} onclick={verifyLogin} class="sift-btn-primary rounded px-3.5 py-1.5 text-xs font-mono">
            Verify Login
          </button>
        </div>
      </div>

      <NoVncViewer viewOnly={false} heightClass="h-[480px]" />

      <div class="flex justify-between">
        <button type="button" onclick={() => void goToStep("system")} class="sift-btn-secondary rounded px-4 py-2 text-sm">
          ← Back
        </button>
        <button type="button" onclick={() => void goToStep("profile")} class="sift-btn-primary rounded px-5 py-2 text-sm font-medium">
          Continue to Taste Profile →
        </button>
      </div>
    </section>
  {:else if step === "profile"}
    <section class="space-y-6">
      <div class="grid gap-6 md:grid-cols-2">
        <div class="sift-surface rounded p-5 space-y-3">
          <h2 class="font-serif text-xl font-medium">Recommended: Scrape History</h2>
          <p class="text-sm" style="color: var(--sift-muted);">
            Read-only pass over up to ~150 Likes, Bookmarks, and Reposts to infer what you value.
          </p>
          <button type="button" disabled={busy || bootstrapRunning} onclick={startBootstrapScrape} class="sift-btn-secondary rounded px-4 py-2 text-sm">
            {bootstrapRunning ? "Scraping..." : "Start Bootstrap Scrape"}
          </button>
        </div>

        <div class="sift-surface rounded p-5 space-y-3">
          <h2 class="font-serif text-xl font-medium">Fallback: Describe Interests</h2>
          <textarea
            bind:value={manualDesc}
            rows={3}
            placeholder="e.g., Distributed systems, databases, open-weight ML research, compiler engineering. Skip engagement bait and generic crypto hype."
            class="sift-input w-full rounded px-3 py-2 text-sm"
          ></textarea>
          <button
            type="button"
            disabled={busy || manualDesc.trim().length < 10}
            onclick={compileManualProfile}
            class="sift-btn-primary rounded px-4 py-2 text-sm"
          >
            Compile Draft
          </button>
        </div>
      </div>

      <div class="space-y-2">
        <div class="flex items-center justify-between">
          <p class="font-mono text-xs uppercase tracking-wider" style="color: var(--sift-muted);">
            Live Browser View (read-only)
          </p>
          {#if bootstrapRunning}
            <span class="font-mono text-xs" style="color: var(--sift-amber);">
              Session running…
            </span>
          {/if}
        </div>
        <NoVncViewer viewOnly={true} heightClass="h-[420px]" />
      </div>

      <div class="space-y-4 border-t sift-rule pt-6">
        <h3 class="font-serif text-xl font-medium">Review & Confirm Profile</h3>
        <label class="block space-y-1">
          <span class="font-mono text-xs uppercase tracking-wider" style="color: var(--sift-muted);">
            Human Summary
          </span>
          <textarea bind:value={humanSummary} rows={3} class="sift-input w-full rounded px-3 py-2 text-sm"></textarea>
        </label>
        <label class="block space-y-1">
          <span class="font-mono text-xs uppercase tracking-wider" style="color: var(--sift-muted);">
            Scout Instructions (CNL)
          </span>
          <textarea bind:value={scoutInstructions} rows={5} class="sift-input w-full rounded px-3 py-2 font-mono text-xs"></textarea>
        </label>
      </div>

      <div class="flex justify-between">
        <button type="button" onclick={() => void goToStep("auth")} class="sift-btn-secondary rounded px-4 py-2 text-sm">
          ← Back
        </button>
        <button
          type="button"
          disabled={busy || !humanSummary.trim() || !scoutInstructions.trim()}
          onclick={confirmProfile}
          class="sift-btn-primary rounded px-5 py-2 text-sm font-medium"
        >
          Confirm Profile & Continue →
        </button>
      </div>
    </section>
  {:else if step === "watchlist"}
    <section class="space-y-6">
      <p class="text-sm" style="color: var(--sift-muted);">
        Optional: add plain-English radar rules for time-sensitive opportunities, events, or releases. These bypass the main relevance cutoff.
      </p>

      <div class="sift-surface rounded p-5">
        <WatchlistForm compact onCreated={() => void invalidateAll()} />
      </div>

      {#if data.rules.length > 0}
        <ul class="divide-y sift-rule">
          {#each data.rules as rule (rule.id)}
            <li class="py-3 text-sm">
              <strong>{rule.user_intent}</strong>
              <span class="font-mono text-xs ml-2" style="color: var(--sift-muted);">
                watch_{rule.slug}
              </span>
            </li>
          {/each}
        </ul>
      {/if}

      <div class="flex justify-between">
        <button type="button" onclick={() => void goToStep("profile")} class="sift-btn-secondary rounded px-4 py-2 text-sm">
          ← Back
        </button>
        <button type="button" onclick={() => void goToStep("schedule")} class="sift-btn-primary rounded px-5 py-2 text-sm font-medium">
          {data.rules.length > 0 ? "Continue to Schedule →" : "Skip for now →"}
        </button>
      </div>
    </section>
  {:else}
    <section class="space-y-6">
      <WindowEditor windows={windows} onchange={(next) => (windows = next)} />

      <div class="flex flex-wrap gap-6 text-sm">
        <label class="block space-y-1">
          <span class="font-mono text-xs uppercase tracking-wider" style="color: var(--sift-muted);">Feed Mode</span>
          <select bind:value={feedMode} class="sift-input rounded px-3 py-2 font-mono text-xs">
            <option value="for_you">For You</option>
            <option value="both">For You + Following</option>
          </select>
        </label>
        <label class="block space-y-1">
          <span class="font-mono text-xs uppercase tracking-wider" style="color: var(--sift-muted);">Post Cap / Session</span>
          <input type="number" min="1" max="300" bind:value={postCap} class="sift-input rounded px-3 py-2 font-mono text-xs w-24" />
        </label>
      </div>

      <div class="flex flex-wrap items-center justify-between gap-3 border-t sift-rule pt-6">
        <button type="button" onclick={() => void goToStep("watchlist")} class="sift-btn-secondary rounded px-4 py-2 text-sm">
          ← Back
        </button>
        <div class="flex flex-wrap gap-3">
          <button
            type="button"
            disabled={busy}
            onclick={() => void finish(false)}
            class="sift-btn-secondary rounded px-4 py-2 text-sm font-medium"
          >
            Finish & Wait for Schedule
          </button>
          <button
            type="button"
            disabled={busy}
            onclick={() => void finish(true)}
            class="sift-btn-primary rounded px-5 py-2 text-sm font-medium"
          >
            Finish & Run First Session
          </button>
        </div>
      </div>
    </section>
  {/if}
</div>
