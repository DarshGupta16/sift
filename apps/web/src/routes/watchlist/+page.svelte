<script lang="ts">
import { invalidateAll } from "$app/navigation";
import PostCard from "$lib/components/PostCard.svelte";
import WatchlistForm from "$lib/components/WatchlistForm.svelte";
import { outboxStore } from "$lib/offline/outbox.svelte";

let { data } = $props();

let ruleError = $state("");
let busyRuleIds = $state<Record<string, boolean>>({});

async function toggleRule(id: string, enabled: boolean) {
  if (busyRuleIds[id]) return;
  ruleError = "";
  busyRuleIds = { ...busyRuleIds, [id]: true };
  try {
    const result = await outboxStore.executeOrQueue({ kind: "watchlist_patch", url: `/api/watchlist/${id}`, method: "PATCH", recordId: id, patch: { enabled } });
    if (!result.ok) { ruleError = result.error || "Failed to update watchlist rule."; return; }
    if (!result.queued) await invalidateAll();
  } catch (err) {
    ruleError = err instanceof Error ? err.message : "Network error.";
    await invalidateAll();
  } finally {
    busyRuleIds = { ...busyRuleIds, [id]: false };
  }
}

async function deleteRule(id: string) {
  if (busyRuleIds[id]) return;
  ruleError = "";
  busyRuleIds = { ...busyRuleIds, [id]: true };
  try {
    const result = await outboxStore.executeOrQueue({ kind: "watchlist_delete", url: `/api/watchlist/${id}`, method: "DELETE", recordId: id, patch: null });
    if (!result.ok) { ruleError = result.error || "Failed to delete watchlist rule."; return; }
    if (!result.queued) await invalidateAll();
  } catch (err) {
    ruleError = err instanceof Error ? err.message : "Network error.";
  } finally {
    busyRuleIds = { ...busyRuleIds, [id]: false };
  }
}
</script>

<div class="mx-auto max-w-6xl px-5 py-8 sm:px-8 sm:py-10 space-y-10">
  <header class="border-b sift-rule pb-5">
    <p class="font-mono text-xs uppercase tracking-widest mb-1" style="color: var(--sift-muted);">
      Parallel Radar Lane
    </p>
    <h1 class="font-serif text-4xl font-medium tracking-tight">Watchlist</h1>
    <p class="text-sm mt-2 max-w-2xl" style="color: var(--sift-muted);">
      Atomic rules evaluated on every post — including promoted announcements — bypassing the main relevance cutoff. Threshold changes recalculate matches retroactively.
    </p>
  </header>

  <div class="grid gap-10 lg:grid-cols-12">
    <section class="lg:col-span-7">
      <h2 class="font-serif text-2xl font-medium border-b sift-rule pb-2 mb-2">
          Matches ({data.matchedPosts.length})
      </h2>

      {#if data.matchedPosts.length === 0}
        <p class="text-sm py-8" style="color: var(--sift-muted);">
          No posts currently match your enabled Watchlist rules.
        </p>
      {:else}
        <div class="feed-list">
          {#each data.matchedPosts as entry (entry.post.id)}
            <PostCard
              post={entry.post}
              timeZone={data.timeZone}
              matchedRuleLabels={entry.matches.map((m) => `${m.slug} · ${Math.round(m.prob * 100)}%`)}
              onUpdate={() => void invalidateAll()}
            />
          {/each}
        </div>
      {/if}
    </section>

    <aside class="lg:col-span-5 space-y-8">
      <div class="sift-surface rounded p-5 space-y-4">
        <h2 class="font-serif text-xl font-medium">Add Radar Rule</h2>
        <WatchlistForm onCreated={() => void invalidateAll()} />
      </div>

      <div class="space-y-3">
        <h2 class="font-serif text-xl font-medium border-b sift-rule pb-2">
          Active Rules ({data.rules.length})
        </h2>
        {#if ruleError}
          <p class="text-xs rounded border px-3 py-2" style="color: var(--sift-accent); border-color: var(--sift-accent); background-color: var(--sift-accent-soft);">
            {ruleError}
          </p>
        {/if}
        {#if data.rules.length === 0}
          <p class="text-sm" style="color: var(--sift-muted);">No rules defined yet.</p>
        {:else}
          <ul class="divide-y sift-rule">
            {#each data.rules.filter((rule) => !outboxStore.deletedWatchlistIds[rule.id]) as rule (rule.id)}
              <li class="py-4 space-y-2">
                <div class="flex items-start justify-between gap-3">
                  <div class="min-w-0">
                    <p class="text-sm font-medium leading-snug">{rule.user_intent}</p>
                    <p class="font-mono text-[11px] mt-1" style="color: var(--sift-muted);">
                      watch_{rule.slug} · ≥{Math.round(rule.threshold * 100)}%
                      {rule.require_upcoming ? " · upcoming only" : ""}
                    </p>
                  </div>
                  <label class="flex items-center gap-1.5 text-xs shrink-0">
                    <input
                      type="checkbox"
                      aria-label={`Enable rule ${rule.slug}`}
                      disabled={Boolean(busyRuleIds[rule.id])}
                      checked={outboxStore.watchlistPatches[rule.id]?.enabled ?? rule.enabled}
                      onchange={(e) =>
                        void toggleRule(rule.id, (e.currentTarget as HTMLInputElement).checked)}
                      class="accent-[var(--sift-accent)]"
                    />
                  </label>
                </div>
                <p class="text-xs leading-relaxed" style="color: var(--sift-muted);">
                  {rule.jev_instructions}
                </p>
                <button
                  type="button"
                  disabled={Boolean(busyRuleIds[rule.id])}
                  onclick={() => void deleteRule(rule.id)}
                  class="font-mono text-[11px] underline underline-offset-2 disabled:opacity-50"
                  style="color: var(--sift-muted);"
                >
                  Delete rule
                </button>
              </li>
            {/each}
          </ul>
        {/if}
      </div>
    </aside>
  </div>
</div>
