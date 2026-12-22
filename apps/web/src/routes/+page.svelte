<script lang="ts">
import { invalidateAll } from "$app/navigation";
import PostCard from "$lib/components/PostCard.svelte";
import { formatShortDate, safeHref } from "$lib/format";

let { data } = $props();

let regenerating = $state(false);
let regenError = $state("");

async function regenerateBrief() {
  regenerating = true;
  regenError = "";
  try {
    const res = await fetch("/api/brief/regenerate", { method: "POST" });
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      regenError = body.error || "Failed to regenerate brief.";
      return;
    }
    await invalidateAll();
  } catch (err) {
    regenError = err instanceof Error ? err.message : "Network error.";
  } finally {
    regenerating = false;
  }
}
</script>

<div class="mx-auto max-w-6xl px-5 py-8 sm:px-8 sm:py-10 space-y-10">
  <header class="flex flex-wrap items-end justify-between gap-4 border-b sift-rule pb-5">
    <div>
      <p class="font-mono text-xs uppercase tracking-widest mb-1" style="color: var(--sift-muted);">
        Daily Edition · {data.briefDate}
      </p>
      <h1 class="font-serif text-4xl font-medium tracking-tight">Main Focus</h1>
    </div>

    <div class="flex items-center gap-3">
      {#if data.brief?.updated}
        <span class="font-mono text-xs" style="color: var(--sift-muted);">
          Updated {formatShortDate(data.brief.updated, data.timeZone)}
        </span>
      {/if}
      <button
        type="button"
        disabled={regenerating}
        onclick={regenerateBrief}
        class="sift-btn-secondary rounded px-3.5 py-1.5 text-xs font-mono uppercase tracking-wider"
      >
        {regenerating ? "Synthesizing…" : "Regenerate Brief"}
      </button>
    </div>
  </header>

  {#if regenError}
    <p class="text-sm rounded border px-4 py-2.5" style="color: var(--sift-accent); border-color: var(--sift-accent); background-color: var(--sift-accent-soft);">
      {regenError}
    </p>
  {/if}

  {#if data.focusPosts.length === 0 && !data.brief}
    <section class="max-w-2xl py-10 space-y-3">
      <h2 class="font-serif text-2xl font-medium">No edition published yet today.</h2>
      <p class="text-sm leading-relaxed" style="color: var(--sift-muted);">
        Once a harvest session completes, Sift selects up to four standout posts for Main Focus and synthesizes the day's corpus into a calm editorial brief.
      </p>
      <div class="pt-2 flex gap-3">
        <a href="/browser" class="sift-btn-primary rounded px-4 py-2 text-sm font-medium">
          Run First Session
        </a>
        <a href="/feed" class="sift-btn-secondary rounded px-4 py-2 text-sm">
          Browse Feed ({data.postCount})
        </a>
      </div>
    </section>
  {:else}
    <div class="grid gap-10 lg:grid-cols-12">
      <div class="lg:col-span-8 space-y-10">
        {#if data.focusPosts.length > 0}
          <section>
            <div>
              {#each data.focusPosts as entry (entry.post_id)}
                <PostCard
                  post={entry.post}
                  timeZone={data.timeZone}
                  highlightReason={`${entry.category} — ${entry.reason}`}
                  onUpdate={() => void invalidateAll()}
                />
              {/each}
            </div>
          </section>
        {/if}

        {#if data.briefHtml}
          <section class="max-w-3xl pt-2">
            <h2 class="font-serif text-3xl font-medium border-b sift-rule pb-3 mb-5">
              Daily Brief
            </h2>
            <div class="sift-prose">
              {@html data.briefHtml}
            </div>
          </section>
        {/if}
      </div>

      <aside class="lg:col-span-4 space-y-6">
        <div class="border-t-2 pt-4 space-y-4" style="border-color: var(--sift-accent);">
          <div class="flex items-baseline justify-between">
            <h2 class="font-serif text-xl font-medium">Watchlist Highlights</h2>
            <a href="/watchlist" class="font-mono text-xs underline underline-offset-2" style="color: var(--sift-muted);">
              View all →
            </a>
          </div>

          {#if (data.brief?.watchlist_highlights?.length ?? 0) === 0}
            <p class="text-sm" style="color: var(--sift-muted);">
              No watchlist triggers surfaced in today's brief.
            </p>
          {:else}
            <ul class="divide-y sift-rule">
              {#each data.brief?.watchlist_highlights ?? [] as item}
                <li class="py-3 space-y-1">
                  <p class="text-sm font-medium leading-snug">{item.title}</p>
                  {#if item.deadline}
                    <p class="font-mono text-xs" style="color: var(--sift-amber);">
                      Deadline: {item.deadline}
                    </p>
                  {/if}
                  {#if safeHref(item.signup_url)}
                    <a
                      href={safeHref(item.signup_url)}
                      target="_blank"
                      rel="noopener noreferrer"
                      class="font-mono text-xs underline underline-offset-2 inline-block"
                      style="color: var(--sift-accent);"
                    >
                      Signup link ↗
                    </a>
                  {/if}
                </li>
              {/each}
            </ul>
          {/if}
        </div>
      </aside>
    </div>
  {/if}
</div>
