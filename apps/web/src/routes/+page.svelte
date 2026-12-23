<script lang="ts">
import { invalidateAll } from "$app/navigation";
import FocusCarousel from "$lib/components/FocusCarousel.svelte";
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

<div class="layout layout-a mx-auto max-w-6xl px-5 py-8 sm:px-8 sm:py-10">
  <header class="page-head">
    <div>
      <p class="eyebrow">Daily Edition · {data.briefDateLabel}</p>
      <h1 class="title">Today's Edition</h1>
    </div>

    <div class="head-actions">
      {#if data.brief?.updated}
        <span class="updated">Updated {formatShortDate(data.brief.updated, data.timeZone)}</span>
      {/if}
      <button
        type="button"
        disabled={regenerating}
        onclick={regenerateBrief}
        class="btn-secondary"
      >
        {regenerating ? "Synthesizing…" : "Regenerate Brief"}
      </button>
    </div>
  </header>

  {#if regenError}
    <p
      class="text-sm rounded border px-4 py-2.5 mb-8"
      style="color: var(--sift-accent); border-color: var(--sift-accent); background-color: var(--sift-accent-soft);"
    >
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
    <div class="grid-12">
      <div class="col-8">
        {#if data.briefHtml}
          <section aria-labelledby="brief-title">
            <div class="section-head brief-head">
              <div class="head-left">
                <h2 id="brief-title">Daily Brief</h2>
                {#if data.brief?.corpus_count}
                  <span class="section-sub">{data.brief.corpus_count} posts in today's corpus</span>
                {/if}
              </div>
            </div>
            <div class="sift-prose">
              {@html data.briefHtml}
            </div>
            <div class="brief-foot">
              <span>{data.focusPosts.length} focus posts selected</span>
              <span>·</span>
              <span>Compiled from today's harvest</span>
            </div>
          </section>
        {/if}
      </div>

      <aside class="col-4">
        {#if data.focusPosts.length > 0}
          <FocusCarousel entries={data.focusPosts} timeZone={data.timeZone} />
        {/if}

        <section class="watchlist" aria-labelledby="watchlist-title">
          <div class="watchlist-head">
            <h2 id="watchlist-title">Watchlist Highlights</h2>
            <a href="/watchlist" class="view-all">View all →</a>
          </div>

          {#if (data.brief?.watchlist_highlights?.length ?? 0) === 0}
            <p class="text-sm mt-4" style="color: var(--sift-muted);">
              No watchlist triggers surfaced in today's brief.
            </p>
          {:else}
            <ul class="watch-list">
              {#each data.brief?.watchlist_highlights ?? [] as item}
                <li>
                  <p class="w-title">{item.title}</p>
                  {#if item.deadline}
                    <p class="w-deadline">Deadline: {item.deadline}</p>
                  {/if}
                  {#if safeHref(item.signup_url)}
                    <a
                      class="w-link"
                      href={safeHref(item.signup_url)}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Signup link ↗
                    </a>
                  {/if}
                </li>
              {/each}
            </ul>
          {/if}
        </section>
      </aside>
    </div>
  {/if}
</div>
