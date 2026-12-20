<script lang="ts">
import { formatCompactNumber, formatUsd } from "$lib/format";

interface Datum {
  label: string;
  tokens: number;
  cost: number;
  calls: number;
}

interface Props {
  title: string;
  items: Datum[];
  mode?: "cost" | "tokens";
  emptyText?: string;
}

let { title, items, mode = "cost", emptyText = "No usage recorded yet." }: Props = $props();

let maxVal = $derived(
  Math.max(1e-9, ...items.map((item) => (mode === "cost" ? item.cost : item.tokens))),
);
</script>

<section class="space-y-3">
  <div class="flex items-baseline justify-between border-b sift-rule pb-2">
    <h2 class="font-serif text-lg font-medium">{title}</h2>
    <span class="font-mono text-[11px] uppercase tracking-wider" style="color: var(--sift-muted);">
      {mode === "cost" ? "Estimated USD" : "Total Tokens"}
    </span>
  </div>

  {#if items.length === 0}
    <p class="text-sm py-4" style="color: var(--sift-muted);">{emptyText}</p>
  {:else}
    <div class="space-y-2.5">
      {#each items as item}
        <div class="space-y-1">
          <div class="flex items-baseline justify-between gap-3 text-xs font-mono">
            <span class="truncate" style="color: var(--sift-ink);">{item.label}</span>
            <span class="shrink-0" style="color: var(--sift-muted);">
              {formatUsd(item.cost)} · {formatCompactNumber(item.tokens)} tok · {item.calls}×
            </span>
          </div>
          <div class="h-2 w-full rounded-sm overflow-hidden sift-tint">
            <div
              class="h-full rounded-sm transition-all duration-300"
              style="width: {Math.max(2, ((mode === 'cost' ? item.cost : item.tokens) / maxVal) * 100)}%; background-color: var(--sift-accent);"
            ></div>
          </div>
        </div>
      {/each}
    </div>
  {/if}
</section>
