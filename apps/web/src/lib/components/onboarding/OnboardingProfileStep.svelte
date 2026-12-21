<script lang="ts">
import NoVncViewer from "$lib/components/NoVncViewer.svelte";

interface Props {
  busy: boolean;
  bootstrapRunning: boolean;
  manualDesc: string;
  humanSummary: string;
  scoutInstructions: string;
  onManualDescChange: (value: string) => void;
  onHumanSummaryChange: (value: string) => void;
  onScoutInstructionsChange: (value: string) => void;
  onStartBootstrap: () => void;
  onCompileManual: () => void;
  onConfirm: () => void;
  onBack: () => void;
}

let {
  busy,
  bootstrapRunning,
  manualDesc,
  humanSummary,
  scoutInstructions,
  onManualDescChange,
  onHumanSummaryChange,
  onScoutInstructionsChange,
  onStartBootstrap,
  onCompileManual,
  onConfirm,
  onBack,
}: Props = $props();
</script>

<section class="space-y-6">
  <div class="grid gap-6 md:grid-cols-2">
    <div class="sift-surface rounded p-5 space-y-3">
      <h2 class="font-serif text-xl font-medium">Recommended: Scrape History</h2>
      <p class="text-sm" style="color: var(--sift-muted);">
        Read-only pass over up to ~150 Likes, Bookmarks, and Reposts to infer what you value.
      </p>
      <button
        type="button"
        disabled={busy || bootstrapRunning}
        onclick={onStartBootstrap}
        class="sift-btn-secondary rounded px-4 py-2 text-sm"
      >
        {bootstrapRunning ? "Scraping..." : "Start Bootstrap Scrape"}
      </button>
    </div>

    <div class="sift-surface rounded p-5 space-y-3">
      <h2 class="font-serif text-xl font-medium">Fallback: Describe Interests</h2>
      <textarea
        value={manualDesc}
        oninput={(e) => onManualDescChange((e.currentTarget as HTMLTextAreaElement).value)}
        rows={3}
        placeholder="e.g., Distributed systems, databases, open-weight ML research, compiler engineering. Skip engagement bait and generic crypto hype."
        class="sift-input w-full rounded px-3 py-2 text-sm"
      ></textarea>
      <button
        type="button"
        disabled={busy || manualDesc.trim().length < 10}
        onclick={onCompileManual}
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
      <textarea
        value={humanSummary}
        oninput={(e) => onHumanSummaryChange((e.currentTarget as HTMLTextAreaElement).value)}
        rows={3}
        class="sift-input w-full rounded px-3 py-2 text-sm"
      ></textarea>
    </label>
    <label class="block space-y-1">
      <span class="font-mono text-xs uppercase tracking-wider" style="color: var(--sift-muted);">
        Scout Instructions (CNL)
      </span>
      <textarea
        value={scoutInstructions}
        oninput={(e) => onScoutInstructionsChange((e.currentTarget as HTMLTextAreaElement).value)}
        rows={5}
        class="sift-input w-full rounded px-3 py-2 font-mono text-xs"
      ></textarea>
    </label>
  </div>

  <div class="flex justify-between">
    <button type="button" onclick={onBack} class="sift-btn-secondary rounded px-4 py-2 text-sm">
      ← Back
    </button>
    <button
      type="button"
      disabled={busy || !humanSummary.trim() || !scoutInstructions.trim()}
      onclick={onConfirm}
      class="sift-btn-primary rounded px-5 py-2 text-sm font-medium"
    >
      Confirm Profile & Continue →
    </button>
  </div>
</section>
