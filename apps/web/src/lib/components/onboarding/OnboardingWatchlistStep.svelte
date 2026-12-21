<script lang="ts">
import type { WatchlistRuleRecord } from "@sift/core";
import WatchlistForm from "$lib/components/WatchlistForm.svelte";

interface Props {
  rules: WatchlistRuleRecord[];
  onCreated: () => void;
  onBack: () => void;
  onNext: () => void;
}

let { rules, onCreated, onBack, onNext }: Props = $props();
</script>

<section class="space-y-6">
  <p class="text-sm" style="color: var(--sift-muted);">
    Optional: add plain-English radar rules for time-sensitive opportunities, events, or releases. These bypass the main relevance cutoff.
  </p>

  <div class="sift-surface rounded p-5">
    <WatchlistForm compact {onCreated} />
  </div>

  {#if rules.length > 0}
    <ul class="divide-y sift-rule">
      {#each rules as rule (rule.id)}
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
    <button type="button" onclick={onBack} class="sift-btn-secondary rounded px-4 py-2 text-sm">
      ← Back
    </button>
    <button type="button" onclick={onNext} class="sift-btn-primary rounded px-5 py-2 text-sm font-medium">
      {rules.length > 0 ? "Continue to Schedule →" : "Skip for now →"}
    </button>
  </div>
</section>
