<script lang="ts">
import type { KinematicsConfig, ModelPricingMap, ScheduleWindow } from "@sift/core";
import { invalidateAll } from "$app/navigation";
import ApiCredentialsForm from "$lib/components/ApiCredentialsForm.svelte";
import WindowEditor from "$lib/components/WindowEditor.svelte";
import { formatShortDate } from "$lib/format";

let { data } = $props();

let humanSummary = $state("");
let scoutInstructions = $state("");
let profileMsg = $state("");
let profileBusy = $state(false);

let windows = $state<ScheduleWindow[]>([]);
let timezone = $state("");
let feedMode = $state<"for_you" | "both">("for_you");
let sessionPostCap = $state(40);
let sessionTimeoutMin = $state(25);
let postTtlDays = $state(14);
let seenTtlDays = $state(30);
let kinematics = $state<KinematicsConfig | null>(null);
let pricingJson = $state("");
let settingsMsg = $state("");
let settingsError = $state("");
let savingSettings = $state(false);

$effect(() => {
  humanSummary = data.activeProfile?.human_summary ?? "";
  scoutInstructions = data.activeProfile?.telegraphic_instructions ?? "";
  windows = data.settings.schedule_windows;
  timezone = data.settings.timezone;
  feedMode = data.settings.feed_mode;
  sessionPostCap = data.settings.session_post_cap;
  sessionTimeoutMin = data.settings.session_timeout_min;
  postTtlDays = data.settings.post_ttl_days;
  seenTtlDays = data.settings.seen_ttl_days;
  kinematics = { ...data.settings.kinematics_config };
  pricingJson = JSON.stringify(data.settings.model_pricing, null, 2);
});

async function saveProfile() {
  profileBusy = true;
  profileMsg = "";
  try {
    const res = await fetch("/api/profile", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        human_summary: humanSummary,
        telegraphic_instructions: scoutInstructions,
        audit_diff_note: "Edited in Settings",
      }),
    });
    if (res.ok) {
      profileMsg = "Saved new active taste profile version.";
      await invalidateAll();
    } else {
      const body = (await res.json()) as { error?: string };
      profileMsg = body.error || "Failed to save profile.";
    }
  } finally {
    profileBusy = false;
  }
}

async function recompile(mode: "incremental" | "full") {
  profileBusy = true;
  profileMsg = "";
  try {
    const res = await fetch("/api/profile/recompile", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode }),
    });
    const body = (await res.json()) as { skipped?: boolean; reason?: string; error?: string };
    if (!res.ok) {
      profileMsg = body.error || `Failed to run ${mode} recompile.`;
    } else if (body.skipped) {
      profileMsg = body.reason || "Audit Gate skipped compilation (no new preferences).";
    } else {
      profileMsg =
        mode === "full"
          ? "Full bootstrap scrape started in the Browser tab."
          : "Incremental profile patch compiled.";
    }
    await invalidateAll();
  } finally {
    profileBusy = false;
  }
}

async function saveGeneralSettings() {
  savingSettings = true;
  settingsMsg = "";
  settingsError = "";
  try {
    let parsedPricing: ModelPricingMap | undefined;
    try {
      parsedPricing = JSON.parse(pricingJson) as ModelPricingMap;
    } catch {
      settingsError = "Model pricing must be valid JSON.";
      return;
    }

    const res = await fetch("/api/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        schedule_windows: windows,
        timezone,
        feed_mode: feedMode,
        session_post_cap: sessionPostCap,
        session_timeout_min: sessionTimeoutMin,
        post_ttl_days: postTtlDays,
        seen_ttl_days: seenTtlDays,
        kinematics_config: kinematics ?? undefined,
        model_pricing: parsedPricing,
      }),
    });
    if (!res.ok) {
      const body = (await res.json()) as { error?: string };
      settingsError = body.error || "Failed to save settings.";
      return;
    }
    settingsMsg = "Settings updated.";
    await invalidateAll();
  } finally {
    savingSettings = false;
  }
}
</script>

<div class="mx-auto max-w-4xl px-5 py-8 sm:px-8 sm:py-10 space-y-12">
  <header class="border-b sift-rule pb-5">
    <p class="font-mono text-xs uppercase tracking-widest mb-1" style="color: var(--sift-muted);">
      Configuration & Governance
    </p>
    <h1 class="font-serif text-4xl font-medium tracking-tight">Settings</h1>
  </header>

  <section class="space-y-4">
    <div class="flex flex-wrap items-baseline justify-between gap-2 border-b sift-rule pb-2">
      <h2 class="font-serif text-2xl font-medium">Taste Profile</h2>
      <div class="flex gap-2">
        <button
          type="button"
          disabled={profileBusy}
          onclick={() => void recompile("incremental")}
          class="sift-btn-secondary rounded px-3 py-1 text-xs font-mono"
        >
          Incremental Recompile
        </button>
        <button
          type="button"
          disabled={profileBusy}
          onclick={() => void recompile("full")}
          class="sift-btn-secondary rounded px-3 py-1 text-xs font-mono"
        >
          Full Bootstrap
        </button>
      </div>
    </div>

    <div class="space-y-4">
      <label class="block space-y-1">
        <span class="font-mono text-xs uppercase tracking-wider" style="color: var(--sift-muted);">
          Human Summary (v{data.activeProfile?.version ?? 0})
        </span>
        <textarea
          bind:value={humanSummary}
          rows={3}
          class="sift-input w-full rounded px-3 py-2 text-sm"
        ></textarea>
      </label>

      <label class="block space-y-1">
        <span class="font-mono text-xs uppercase tracking-wider" style="color: var(--sift-muted);">
          Scout Instructions (CNL / E-Prime)
        </span>
        <textarea
          bind:value={scoutInstructions}
          rows={6}
          class="sift-input w-full rounded px-3 py-2 text-xs font-mono"
        ></textarea>
      </label>

      <div class="flex items-center justify-between gap-3">
        <span class="text-xs" style="color: var(--sift-muted);">{profileMsg}</span>
        <button
          type="button"
          disabled={profileBusy}
          onclick={saveProfile}
          class="sift-btn-primary rounded px-4 py-1.5 text-sm font-medium"
        >
          Save New Version
        </button>
      </div>

      {#if data.profileHistory.length > 1}
        <details class="rounded border sift-rule p-3 text-xs">
          <summary class="cursor-pointer font-mono" style="color: var(--sift-muted);">
            Version history ({data.profileHistory.length})
          </summary>
          <ul class="mt-3 divide-y sift-rule">
            {#each data.profileHistory as p (p.id)}
              <li class="py-2 flex flex-wrap justify-between gap-2">
                <span>
                  <strong>v{p.version}</strong> ({p.compile_mode}) — {p.audit_diff_note || "—"}
                </span>
                <span class="font-mono" style="color: var(--sift-muted);">
                  {formatShortDate(p.created, data.settings.timezone)}
                </span>
              </li>
            {/each}
          </ul>
        </details>
      {/if}
    </div>
  </section>

  <section class="space-y-4">
    <h2 class="font-serif text-2xl font-medium border-b sift-rule pb-2">
      API Keys & Model Slots
    </h2>
    <div class="sift-surface rounded p-5">
      <ApiCredentialsForm
        credentials={data.credentials}
        hasEncryptionKey={data.hasEncryptionKey}
        onSaved={() => void invalidateAll()}
      />
    </div>
  </section>

  <section class="space-y-6">
    <h2 class="font-serif text-2xl font-medium border-b sift-rule pb-2">
      Schedule, Caps & Retention
    </h2>

    <WindowEditor windows={windows} onchange={(next) => (windows = next)} />

    <div class="grid gap-4 sm:grid-cols-3 text-sm">
      <label class="block space-y-1">
        <span class="font-mono text-xs uppercase tracking-wider" style="color: var(--sift-muted);">Timezone</span>
        <input type="text" bind:value={timezone} class="sift-input w-full rounded px-3 py-2 font-mono text-xs" />
      </label>
      <label class="block space-y-1">
        <span class="font-mono text-xs uppercase tracking-wider" style="color: var(--sift-muted);">Feed Mode</span>
        <select bind:value={feedMode} class="sift-input w-full rounded px-3 py-2 font-mono text-xs">
          <option value="for_you">For You</option>
          <option value="both">For You + Following</option>
        </select>
      </label>
      <label class="block space-y-1">
        <span class="font-mono text-xs uppercase tracking-wider" style="color: var(--sift-muted);">Post Cap / Session</span>
        <input type="number" min="1" max="500" bind:value={sessionPostCap} class="sift-input w-full rounded px-3 py-2 font-mono text-xs" />
      </label>
      <label class="block space-y-1">
        <span class="font-mono text-xs uppercase tracking-wider" style="color: var(--sift-muted);">Timeout (min)</span>
        <input type="number" min="1" max="180" bind:value={sessionTimeoutMin} class="sift-input w-full rounded px-3 py-2 font-mono text-xs" />
      </label>
      <label class="block space-y-1">
        <span class="font-mono text-xs uppercase tracking-wider" style="color: var(--sift-muted);">Post TTL (days)</span>
        <input type="number" min="1" max="365" bind:value={postTtlDays} class="sift-input w-full rounded px-3 py-2 font-mono text-xs" />
      </label>
      <label class="block space-y-1">
        <span class="font-mono text-xs uppercase tracking-wider" style="color: var(--sift-muted);">Seen TTL (days)</span>
        <input type="number" min="1" max="365" bind:value={seenTtlDays} class="sift-input w-full rounded px-3 py-2 font-mono text-xs" />
      </label>
    </div>

    {#if kinematics}
      <div class="grid gap-4 sm:grid-cols-2 text-sm pt-2">
        <label class="block space-y-1">
          <span class="font-mono text-xs uppercase tracking-wider" style="color: var(--sift-muted);">Base Reading Speed (WPM)</span>
          <input type="number" min="100" max="600" bind:value={kinematics.base_wpm} class="sift-input w-full rounded px-3 py-2 font-mono text-xs" />
        </label>
        <label class="block space-y-1">
          <span class="font-mono text-xs uppercase tracking-wider" style="color: var(--sift-muted);">WPM Jitter Ratio</span>
          <input type="number" min="0" max="0.8" step="0.02" bind:value={kinematics.wpm_jitter_ratio} class="sift-input w-full rounded px-3 py-2 font-mono text-xs" />
        </label>
      </div>
    {/if}

    <label class="block space-y-1">
      <span class="font-mono text-xs uppercase tracking-wider" style="color: var(--sift-muted);">
        Model Pricing (USD per 1M tokens)
      </span>
      <textarea
        bind:value={pricingJson}
        rows={6}
        class="sift-input w-full rounded px-3 py-2 font-mono text-xs"
      ></textarea>
    </label>

    {#if settingsError}
      <p class="text-xs" style="color: var(--sift-accent);">{settingsError}</p>
    {/if}
    {#if settingsMsg}
      <p class="text-xs" style="color: var(--sift-green);">{settingsMsg}</p>
    {/if}

    <div class="flex justify-end">
      <button
        type="button"
        disabled={savingSettings}
        onclick={saveGeneralSettings}
        class="sift-btn-primary rounded px-5 py-2 text-sm font-medium"
      >
        {savingSettings ? "Saving…" : "Save Settings"}
      </button>
    </div>
  </section>

  <section class="space-y-3">
    <h2 class="font-serif text-2xl font-medium border-b sift-rule pb-2">Parser Mappings</h2>
    {#if data.parserMappings.length === 0}
      <p class="text-sm" style="color: var(--sift-muted);">No parser mappings stored yet.</p>
    {:else}
      <div class="space-y-2">
        {#each data.parserMappings as m (m.id)}
          <details class="rounded border sift-rule p-3 text-xs font-mono">
            <summary class="cursor-pointer flex items-center justify-between gap-2">
              <span>
                {m.target_endpoint} · v{m.version} · {m.repair_source}
                {m.is_active ? " (active)" : ""}
              </span>
              <span style="color: var(--sift-muted);">{formatShortDate(m.created, data.settings.timezone)}</span>
            </summary>
            <pre class="mt-3 overflow-x-auto p-3 rounded sift-tint">{JSON.stringify(m.mapping_json, null, 2)}</pre>
          </details>
        {/each}
      </div>
    {/if}
  </section>
</div>
