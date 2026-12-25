<script lang="ts">
import { untrack } from "svelte";
import type { FeedMode, KinematicsConfig, ModelPricingMap, ScheduleWindow } from "@sift/core";
import WindowEditor from "$lib/components/WindowEditor.svelte";
import { outboxStore } from "$lib/offline/outbox.svelte";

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

interface ModelPricingRow {
  id: number;
  model: string;
  input: number | undefined;
  output: number | undefined;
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
let pricingRows = $state<ModelPricingRow[]>([]);
let nextPricingRowId = 0;
let settingsMsg = $state("");
let settingsError = $state("");
let savingSettings = $state(false);
let initialized = false;
let appliedOfflineOverlay = false;
let lastServerSnapshot: string | null = null;
let lastHydratedFormSnapshot: string | null = null;

function serializeSettingsData(values: GeneralSettingsData): string {
  const k = values.kinematics_config;
  const pricingEntries = Object.keys(values.model_pricing)
    .sort()
    .map((model) => [
      model,
      values.model_pricing[model].input_per_1m_usd,
      values.model_pricing[model].output_per_1m_usd,
    ]);
  return JSON.stringify({
    schedule_windows: values.schedule_windows,
    timezone: values.timezone,
    feed_mode: values.feed_mode,
    session_post_cap: values.session_post_cap,
    session_timeout_min: values.session_timeout_min,
    post_ttl_days: values.post_ttl_days,
    seen_ttl_days: values.seen_ttl_days,
    kinematics_config: [
      k.base_wpm,
      k.wpm_jitter_ratio,
      k.low_align_dwell_min_ms,
      k.low_align_dwell_max_ms,
      k.promoted_watchlist_max_dwell_ms,
      k.micro_scroll_step_min_px,
      k.micro_scroll_step_max_px,
      k.micro_scroll_pause_min_ms,
      k.micro_scroll_pause_max_ms,
    ],
    model_pricing: pricingEntries,
  });
}

function serializeCurrentForm(): string {
  const k = kinematics;
  return JSON.stringify({
    windows,
    timezone,
    feedMode,
    sessionPostCap,
    sessionTimeoutMin,
    postTtlDays,
    seenTtlDays,
    kinematics: k
      ? [
          k.base_wpm,
          k.wpm_jitter_ratio,
          k.low_align_dwell_min_ms,
          k.low_align_dwell_max_ms,
          k.promoted_watchlist_max_dwell_ms,
          k.micro_scroll_step_min_px,
          k.micro_scroll_step_max_px,
          k.micro_scroll_pause_min_ms,
          k.micro_scroll_pause_max_ms,
        ]
      : null,
    pricingRows: pricingRows.map((row) => [row.model, row.input ?? null, row.output ?? null]),
  });
}

function hydrateForm(
  patch: Partial<GeneralSettingsData> | null,
  base: GeneralSettingsData = settings,
) {
  const values = { ...base, ...(patch ?? {}) };
  windows = values.schedule_windows;
  timezone = values.timezone;
  feedMode = values.feed_mode;
  sessionPostCap = values.session_post_cap;
  sessionTimeoutMin = values.session_timeout_min;
  postTtlDays = values.post_ttl_days;
  seenTtlDays = values.seen_ttl_days;
  kinematics = { ...values.kinematics_config };
  pricingRows = Object.entries(values.model_pricing).map(([model, price]) => ({
    id: nextPricingRowId++,
    model,
    input: price.input_per_1m_usd,
    output: price.output_per_1m_usd,
  }));
  lastHydratedFormSnapshot = serializeCurrentForm();
}

$effect(() => {
  // @arch-flow-step Tracks server settings and offline overlay without reacting to keystrokes in the form.
  const serverSnapshot = serializeSettingsData(settings);
  const offlineReady = outboxStore.ready;
  const offlinePatch = outboxStore.settingsPatch as Partial<GeneralSettingsData> | null;

  untrack(() => {
    if (!initialized) {
      initialized = true;
      lastServerSnapshot = serverSnapshot;
      hydrateForm(offlinePatch);
      if (offlineReady) {
        appliedOfflineOverlay = true;
      }
      return;
    }

    const isDirty = serializeCurrentForm() !== lastHydratedFormSnapshot;
    const serverChanged = serverSnapshot !== lastServerSnapshot;
    if (serverChanged) {
      lastServerSnapshot = serverSnapshot;
    }

    if (!appliedOfflineOverlay && offlineReady) {
      appliedOfflineOverlay = true;
      if ((offlinePatch || serverChanged) && !isDirty) {
        hydrateForm(offlinePatch);
      }
      return;
    }

    // @arch-flow-step Re-hydrates clean forms when refreshed server settings arrive after mount.
    if (serverChanged && !isDirty) {
      hydrateForm(offlinePatch);
    }
  });
});

/**
 * @arch-archetype controller
 * @arch-rule Validate editable model rows before converting them to the persisted pricing map.
 * @arch-summary Saves the general settings form and validates each model's name and token prices.
 * @arch-assumes Model pricing is persisted as a map keyed by model name.
 */
async function saveGeneralSettings() {
  savingSettings = true;
  settingsMsg = "";
  settingsError = "";
  try {
    // @arch-flow-step Skips untouched add-row blanks while rejecting incomplete or duplicate model entries.
    const modelNames = new Set<string>();
    const pricingEntries: Array<[string, ModelPricingMap[string]]> = [];
    for (const row of pricingRows) {
      const model = row.model.trim();
      if (!model && row.input === undefined && row.output === undefined) continue;
      if (!model) {
        settingsError = "Enter a model name for every pricing row.";
        return;
      }
      if (modelNames.has(model)) {
        settingsError = `Model "${model}" appears more than once.`;
        return;
      }
      // @arch-flow-step Requires both numeric prices and rejects invalid or negative values before building the map.
      const input = row.input;
      const output = row.output;
      if (
        input === undefined ||
        output === undefined ||
        !Number.isFinite(input) ||
        !Number.isFinite(output) ||
        input < 0 ||
        output < 0
      ) {
        settingsError = `Enter valid non-negative input and output prices for "${model}".`;
        return;
      }
      modelNames.add(model);
      pricingEntries.push([model, { input_per_1m_usd: input, output_per_1m_usd: output }]);
    }
    const parsedPricing = Object.fromEntries(pricingEntries) as ModelPricingMap;

    // @arch-flow-step Sends validated pricing with the other general settings through the existing settings API.
    const result = await outboxStore.executeOrQueue({ kind: "settings_patch", url: "/api/settings", method: "PATCH", patch: {
        schedule_windows: windows,
        timezone,
        feed_mode: feedMode,
        session_post_cap: sessionPostCap,
        session_timeout_min: sessionTimeoutMin,
        post_ttl_days: postTtlDays,
        seen_ttl_days: seenTtlDays,
        kinematics_config: kinematics ?? undefined,
        model_pricing: parsedPricing,
      } });
    if (!result.ok) {
      settingsError = result.error || "Failed to save settings.";
      return;
    }
    if (result.queued) {
      settingsMsg = "Saved offline — will sync when back online.";
      return;
    }
    // @arch-flow-step Syncs the form baseline with the authoritative server response after save.
    const saved = result.data as GeneralSettingsData | null;
    if (saved?.kinematics_config && saved?.model_pricing && saved?.schedule_windows) {
      lastServerSnapshot = serializeSettingsData(saved);
      hydrateForm(outboxStore.settingsPatch as Partial<GeneralSettingsData> | null, saved);
    } else {
      lastHydratedFormSnapshot = serializeCurrentForm();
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
  const wasClean = serializeCurrentForm() === lastHydratedFormSnapshot;
  const previousValue = kinematics[field];
  kinematics[field] = value;
  savingSettings = true;
  settingsMsg = "";
  settingsError = "";
  try {
    // @arch-flow-step Persists the targeted reset without including other unsaved form edits.
    const result = await outboxStore.executeOrQueue({ kind: "settings_patch", url: "/api/settings", method: "PATCH", patch: { kinematics_config: kinematics } });
    if (!result.ok) {
      kinematics[field] = previousValue;
      settingsError = result.error || "Failed to reset setting.";
      return;
    }
    if (result.queued) { settingsMsg = "Saved offline — will sync when back online."; return; }
    // @arch-flow-step Re-syncs kinematics from the authoritative server response without wiping unrelated unsaved edits.
    const saved = result.data as Partial<GeneralSettingsData> | null;
    if (saved?.kinematics_config) {
      kinematics = { ...saved.kinematics_config };
      if (wasClean) {
        lastHydratedFormSnapshot = serializeCurrentForm();
      }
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

  <section class="space-y-3 border-t sift-rule pt-5" aria-labelledby="model-pricing-heading">
    <div class="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h3 id="model-pricing-heading" class="font-serif text-xl font-medium">Model pricing</h3>
        <p class="mt-1 text-xs" style="color: var(--sift-muted);">
          USD per 1 million tokens. Leave a new row blank to ignore it.
        </p>
      </div>
      <button
        type="button"
        class="sift-btn-secondary rounded px-3 py-2 font-mono text-xs"
        onclick={() =>
          (pricingRows = [
            ...pricingRows,
            { id: nextPricingRowId++, model: "", input: undefined, output: undefined },
          ])}
      >
        + Add model
      </button>
    </div>

    {#if pricingRows.length === 0}
      <p class="rounded border sift-rule px-4 py-5 text-center text-sm" style="color: var(--sift-muted);">
        No model prices configured yet.
      </p>
    {:else}
      <div class="space-y-2">
        {#each pricingRows as row (row.id)}
          <div class="grid gap-3 rounded border sift-rule p-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_auto] lg:items-end">
            <label class="block space-y-1">
              <span class="font-mono text-[10px] uppercase tracking-wider" style="color: var(--sift-muted);">
                Model name
              </span>
              <input
                type="text"
                bind:value={row.model}
                placeholder="e.g. gpt-4o-mini"
                autocomplete="off"
                class="sift-input w-full rounded px-3 py-2 font-mono text-xs"
              />
            </label>
            <label class="block space-y-1">
              <span class="font-mono text-[10px] uppercase tracking-wider" style="color: var(--sift-muted);">
                Input · $ / 1M
              </span>
              <input
                type="number"
                min="0"
                step="any"
                bind:value={row.input}
                class="sift-input w-full rounded px-3 py-2 font-mono text-xs"
              />
            </label>
            <label class="block space-y-1">
              <span class="font-mono text-[10px] uppercase tracking-wider" style="color: var(--sift-muted);">
                Output · $ / 1M
              </span>
              <input
                type="number"
                min="0"
                step="any"
                bind:value={row.output}
                class="sift-input w-full rounded px-3 py-2 font-mono text-xs"
              />
            </label>
            <button
              type="button"
              class="sift-btn-secondary rounded px-3 py-2 text-xs"
              aria-label={`Remove ${row.model || "model"} pricing`}
              title="Remove model"
              onclick={() => (pricingRows = pricingRows.filter((entry) => entry.id !== row.id))}
            >
              Remove
            </button>
          </div>
        {/each}
      </div>
    {/if}
  </section>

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
