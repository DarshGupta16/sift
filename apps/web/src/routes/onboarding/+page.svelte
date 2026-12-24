<script lang="ts">
import type { FeedMode, ScheduleWindow } from "@sift/core";
import { onDestroy, onMount } from "svelte";
import { goto, invalidateAll } from "$app/navigation";
import OnboardingAuthStep from "$lib/components/onboarding/OnboardingAuthStep.svelte";
import OnboardingProfileStep from "$lib/components/onboarding/OnboardingProfileStep.svelte";
import OnboardingScheduleStep from "$lib/components/onboarding/OnboardingScheduleStep.svelte";
import OnboardingSystemStep from "$lib/components/onboarding/OnboardingSystemStep.svelte";
import OnboardingWatchlistStep from "$lib/components/onboarding/OnboardingWatchlistStep.svelte";
import ThemeToggle from "$lib/components/ThemeToggle.svelte";

let { data } = $props();

const STEPS = [
  { id: "system", label: "1. Keys & Models" },
  { id: "auth", label: "2. Connect X" },
  { id: "profile", label: "3. Taste Profile" },
  { id: "watchlist", label: "4. Radar Rules" },
  { id: "schedule", label: "5. Schedule" },
] as const;

type StepId = (typeof STEPS)[number]["id"];
const VALID_STEP_IDS = new Set<string>(STEPS.map((s) => s.id));

function parseStep(value: unknown): StepId {
  return typeof value === "string" && VALID_STEP_IDS.has(value) ? (value as StepId) : "system";
}

let step = $state<StepId>("system");
let timezone = $state("UTC");
let manualDesc = $state("");
let humanSummary = $state("");
let scoutInstructions = $state("");
let windows = $state<ScheduleWindow[]>([]);
let feedMode = $state<FeedMode>("for_you");
let postCap = $state(40);
let initialized = false;

let busy = $state(false);
let bootstrapRunning = $state(false);
let statusMsg = $state("");
let errorMsg = $state("");
let bootstrapPollTimer: ReturnType<typeof setTimeout> | null = null;
let pollToken = 0;
let destroyed = false;
let stepAbortController: AbortController | null = null;
const MAX_POLL_ATTEMPTS = 240;

function stopBootstrapPolling() {
  pollToken += 1;
  if (bootstrapPollTimer) {
    clearTimeout(bootstrapPollTimer);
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
  const token = pollToken;
  let attempts = 0;
  bootstrapRunning = true;

  const tick = async () => {
    if (destroyed || token !== pollToken) return;
    attempts += 1;
    if (attempts > MAX_POLL_ATTEMPTS) {
      stopBootstrapPolling();
      bootstrapRunning = false;
      errorMsg = "Bootstrap polling timed out. Check the Browser tab or retry.";
      return;
    }

    try {
      const healthRes = await fetch("/api/health");
      if (destroyed || token !== pollToken) return;
      const health = (await healthRes.json().catch(() => null)) as {
        worker?: { running_session_id?: string | null };
      } | null;
      if (health?.worker?.running_session_id) {
        bootstrapRunning = true;
      } else if (health) {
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
        return;
      }
    } catch {
      // Keep polling on transient network blips.
    }

    if (!destroyed && token === pollToken) {
      bootstrapPollTimer = setTimeout(() => void tick(), 2500);
    }
  };

  bootstrapPollTimer = setTimeout(() => void tick(), 2500);
}

onDestroy(() => {
  destroyed = true;
  stopBootstrapPolling();
  stepAbortController?.abort();
});

$effect(() => {
  if (initialized || !data.settings) return;
  initialized = true;
  step = parseStep(data.settings.onboarding_step);
  timezone = data.settings.timezone || "UTC";
  windows = data.settings.schedule_windows;
  feedMode = data.settings.feed_mode;
  postCap = data.settings.session_post_cap;
  if (data.activeProfile) {
    humanSummary = data.activeProfile.human_summary;
    scoutInstructions = data.activeProfile.telegraphic_instructions;
  }
});

onMount(() => {
  if (!data.settings?.timezone || data.settings.timezone === "UTC") {
    try {
      const detected = Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (detected) timezone = detected;
    } catch {
      // Keep server default timezone.
    }
  }
});

async function goToStep(next: StepId) {
  if (next !== "profile") stopBootstrapPolling();
  step = next;
  statusMsg = "";
  errorMsg = "";
  stepAbortController?.abort();
  const controller = new AbortController();
  stepAbortController = controller;
  try {
    const res = await fetch("/api/onboarding/step", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ step: next }),
      signal: controller.signal,
    });
    if (!res.ok && !controller.signal.aborted) {
      errorMsg = "Could not persist onboarding progress.";
    }
  } catch (err) {
    if (controller.signal.aborted) return;
    errorMsg = err instanceof Error ? err.message : "Could not persist onboarding progress.";
  }
}

async function openXLogin() {
  busy = true;
  errorMsg = "";
  statusMsg = "";
  try {
    const res = await fetch("/api/browser/open-login", { method: "POST" });
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      errorMsg = body.error || "Could not open X login page.";
    } else {
      statusMsg = "Sign into X inside the viewer below, then click Verify Login.";
    }
  } catch (err) {
    errorMsg = err instanceof Error ? err.message : "Could not open X login page.";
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
    const body = (await res.json().catch(() => ({}))) as {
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
  } catch (err) {
    errorMsg = err instanceof Error ? err.message : "Login verification failed.";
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
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      if (res.status === 409) {
        errorMsg =
          body.error ||
          "Another browser session is currently running. Wait for it to finish or stop it on the Browser tab, then retry.";
      } else {
        errorMsg = body.error || "Could not start bootstrap scrape.";
      }
    } else {
      statusMsg =
        "Bootstrap scrape running. Watch the live browser below — your draft will populate automatically when done.";
      startBootstrapPolling();
    }
  } catch (err) {
    errorMsg = err instanceof Error ? err.message : "Could not start bootstrap scrape.";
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
    const body = (await res.json().catch(() => ({}))) as {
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
  } catch (err) {
    errorMsg = err instanceof Error ? err.message : "Manual profile compilation failed.";
  } finally {
    busy = false;
  }
}

async function confirmProfile() {
  busy = true;
  errorMsg = "";
  try {
    const unchanged =
      data.activeProfile &&
      humanSummary === data.activeProfile.human_summary &&
      scoutInstructions === data.activeProfile.telegraphic_instructions;
    if (!unchanged) {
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
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        errorMsg = body.error || "Both summary and scout instructions are required.";
        return;
      }
      await invalidateAll();
    }
    await goToStep("watchlist");
  } catch (err) {
    errorMsg = err instanceof Error ? err.message : "Failed to save profile.";
  } finally {
    busy = false;
  }
}

async function finish(runFirstSession: boolean) {
  busy = true;
  errorMsg = "";
  try {
    const settingsRes = await fetch("/api/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        timezone,
        schedule_windows: windows,
        feed_mode: feedMode,
        session_post_cap: postCap,
      }),
    });
    if (!settingsRes.ok) {
      const body = (await settingsRes.json().catch(() => ({}))) as { error?: string };
      errorMsg = body.error || "Failed to save schedule settings.";
      return;
    }

    const res = await fetch("/api/onboarding/complete", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ run_first_session: runFirstSession }),
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      errorMsg = body.error || "Failed to finalize onboarding.";
      return;
    }
    await goto(runFirstSession ? "/browser" : "/");
  } catch (err) {
    errorMsg = err instanceof Error ? err.message : "Failed to finalize onboarding.";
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
    <OnboardingSystemStep
      pbOk={data.pbHealth.ok}
      workerOk={data.workerStatus.ok}
      novncReady={Boolean(data.workerStatus.novnc_ready)}
      {timezone}
      credentials={data.credentials}
      hasEncryptionKey={data.hasEncryptionKey}
      onTimezoneChange={(v) => (timezone = v)}
      onCredentialsSaved={() => void invalidateAll()}
      onNext={() => void goToStep("auth")}
    />
  {:else if step === "auth"}
    <OnboardingAuthStep
      {busy}
      onOpenLogin={openXLogin}
      onVerifyLogin={verifyLogin}
      onBack={() => void goToStep("system")}
      onNext={() => void goToStep("profile")}
    />
  {:else if step === "profile"}
    <OnboardingProfileStep
      {busy}
      {bootstrapRunning}
      {manualDesc}
      {humanSummary}
      {scoutInstructions}
      onManualDescChange={(v) => (manualDesc = v)}
      onHumanSummaryChange={(v) => (humanSummary = v)}
      onScoutInstructionsChange={(v) => (scoutInstructions = v)}
      onStartBootstrap={startBootstrapScrape}
      onCompileManual={compileManualProfile}
      onConfirm={confirmProfile}
      onBack={() => void goToStep("auth")}
    />
  {:else if step === "watchlist"}
    <OnboardingWatchlistStep
      rules={data.rules}
      onCreated={() => void invalidateAll()}
      onBack={() => void goToStep("profile")}
      onNext={() => void goToStep("schedule")}
    />
  {:else}
    <OnboardingScheduleStep
      {windows}
      {feedMode}
      {postCap}
      {busy}
      onWindowsChange={(next) => (windows = next)}
      onFeedModeChange={(next) => (feedMode = next)}
      onPostCapChange={(next) => (postCap = next)}
      onBack={() => void goToStep("watchlist")}
      onFinish={(runFirst) => void finish(runFirst)}
    />
  {/if}
</div>
