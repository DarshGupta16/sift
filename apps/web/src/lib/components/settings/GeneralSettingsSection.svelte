<script lang="ts">
import type {
  FeedMode,
  KinematicsConfig,
  ModelPricingMap,
  ScheduleWindow,
} from "@sift/core";
import WindowEditor from "$lib/components/WindowEditor.svelte";

// Local copy avoids pulling @sift/core's barrel (which re-exports node:crypto) into the browser bundle.
const DEFAULT_KINEMATICS_DEFAULTS = {
  base_wpm: 400,
  wpm_jitter_ratio: 0.18,
} as const;

interface GeneralSettingsData {
  schedule_windows: ScheduleWindow[];
  timezone: string;
  feed_mode: FeedMode;
  session_post_cap: number;
  session_timeout_min: number;
  post_ttl_days: number;
  seen_ttl_days: number;
  kinematics_config: KinematicsConfig;
  model_pricing: ModelPricingMap;
}

interface Props {
  settings: GeneralSettingsData;
  onSaved: () => Promise<void>;
}

let { settings, onSaved }: Props = $props();

let windows = $state<ScheduleWindow[]>([]);
let timezone = $state("");
let feedMode = $state<FeedMode>("for_you");
let sessionPostCap = $state(40);
let sessionTimeoutMin = $state(25);
let postTtlDays = $state(14);
let seenTtlDays = $state(30);
let kinematics = $state<KinematicsConfig | null>(null);
let pricingJson = $state("");
let settingsMsg = $state("");
let settingsError = $state("");
let savingSettings = $state(false);
let initialized = false;

$effect(() => {
  if (initialized) return;
  initialized = true;
  windows = settings.schedule_windows;
  timezone = settings.timezone;
  feedMode = settings.feed_mode;
  sessionPostCap = settings.session_post_cap;
  sessionTimeoutMin = settings.session_timeout_min;
  postTtlDays = settings.post_ttl_days;
  seenTtlDays = settings.seen_ttl_days;
  kinematics = { ...settings.kinematics_config };
  pricingJson = JSON.stringify(settings.model_pricing, null, 2);
});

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
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      settingsError = body.error || "Failed to save settings.";
      return;
    }
    settingsMsg = "Settings updated.";
    await onSaved();
  } catch (err) {
    settingsError = err instanceof Error ? err.message : "Network error.";
  } finally {
    savingSettings = false;
  }
}

async function resetKinematicsField(field: keyof KinematicsConfig, value: number) {
  if (!kinematics) return;
  const previousValue = kinematics[field];
  kinematics[field] = value;
  savingSettings = true;
  settingsMsg = "";
  settingsError = "";
  try {
    // @arch-flow-step Persists the targeted reset without including other unsaved form edits.
    const res = await fetch("/api/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kinematics_config: kinematics }),
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      kinematics[field] = previousValue;
      settingsError = body.error || "Failed to reset setting.";
      return;
    }
    settingsMsg = "Setting reset and saved.";
    await onSaved();
  } catch (err) {
    kinematics[field] = previousValue;
    settingsError = err instanceof Error ? err.message : "Network error.";
  } finally {
    savingSettings = false;
  }
}
</script>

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
    {@const baseWpmModified = kinematics.base_wpm !== DEFAULT_KINEMATICS_DEFAULTS.base_wpm}
    {@const jitterModified = kinematics.wpm_jitter_ratio !== DEFAULT_KINEMATICS_DEFAULTS.wpm_jitter_ratio}
    <div class="grid gap-4 sm:grid-cols-2 text-sm pt-2">
      <div
        class="space-y-1 transition-colors"
        style={baseWpmModified ? "border-left: 2px solid var(--sift-accent); padding-left: 0.625rem;" : ""}
      >
        <div class="flex items-center justify-between gap-2">
          <span class="font-mono text-xs uppercase tracking-wider" style="color: var(--sift-muted);">
            Base Reading Speed (WPM)
          </span>
          {#if baseWpmModified}
            <button
              type="button"
              disabled={savingSettings}
              onclick={() => resetKinematicsField("base_wpm", DEFAULT_KINEMATICS_DEFAULTS.base_wpm)}
              class="font-mono text-[10px] underline underline-offset-2"
              style="color: var(--sift-accent);"
              title="Reset to default ({DEFAULT_KINEMATICS_DEFAULTS.base_wpm})"
            >
              Modified · Reset ({DEFAULT_KINEMATICS_DEFAULTS.base_wpm})
            </button>
          {/if}
        </div>
        <input type="number" min="80" max="600" bind:value={kinematics.base_wpm} class="sift-input w-full rounded px-3 py-2 font-mono text-xs" />
      </div>
      <div
        class="space-y-1 transition-colors"
        style={jitterModified ? "border-left: 2px solid var(--sift-accent); padding-left: 0.625rem;" : ""}
      >
        <div class="flex items-center justify-between gap-2">
          <span class="font-mono text-xs uppercase tracking-wider" style="color: var(--sift-muted);">
            WPM Jitter Ratio
          </span>
          {#if jitterModified}
            <button
              type="button"
              disabled={savingSettings}
              onclick={() => resetKinematicsField("wpm_jitter_ratio", DEFAULT_KINEMATICS_DEFAULTS.wpm_jitter_ratio)}
              class="font-mono text-[10px] underline underline-offset-2"
              style="color: var(--sift-accent);"
              title="Reset to default ({DEFAULT_KINEMATICS_DEFAULTS.wpm_jitter_ratio})"
            >
              Modified · Reset ({DEFAULT_KINEMATICS_DEFAULTS.wpm_jitter_ratio})
            </button>
          {/if}
        </div>
        <input type="number" min="0" max="0.6" step="0.02" bind:value={kinematics.wpm_jitter_ratio} class="sift-input w-full rounded px-3 py-2 font-mono text-xs" />
      </div>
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
