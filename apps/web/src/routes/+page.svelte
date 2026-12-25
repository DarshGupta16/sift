<script lang="ts">
import { onMount } from "svelte";
import { invalidateAll } from "$app/navigation";
import FocusCarousel from "$lib/components/FocusCarousel.svelte";
import { formatShortDate, safeHref } from "$lib/format";
import { networkStore } from "$lib/stores/network.svelte";

let { data } = $props();

let regenerating = $state(false);
let regenError = $state("");

interface TweetPreview {
  author_name: string;
  author_handle: string;
  text: string;
  posted_at: string;
}

interface ActivePreview extends TweetPreview {
  top: number;
  left: number;
  above: boolean;
}

let tweetPreview = $state<ActivePreview | null>(null);

function previewAnchor(event: Event): HTMLAnchorElement | null {
  const target = event.target;
  if (!(target instanceof Element)) return null;
  const anchor = target.closest("a");
  if (!(anchor instanceof HTMLAnchorElement)) return null;
  if (!anchor.closest(".sift-prose")) return null;
  return anchor;
}

function tweetIdFromHref(href: string): string | null {
  const match = href.match(/(?:x|twitter)\.com\/[^/]+\/status\/(\d+)/i);
  return match ? match[1] : null;
}

function showTweetPreview(event: Event) {
  const anchor = previewAnchor(event);
  if (!anchor) return;
  const id = tweetIdFromHref(anchor.href);
  const post = id ? data.tweetPreviews[id] : undefined;
  if (!post) {
    tweetPreview = null;
    return;
  }
  const rect = anchor.getBoundingClientRect();
  const boxWidth = Math.min(340, window.innerWidth - 24);
  const left = Math.min(Math.max(12, rect.left), window.innerWidth - boxWidth - 12);
  const estimatedHeight = 140;
  const above =
    rect.bottom + 8 + estimatedHeight > window.innerHeight && rect.top - 8 - estimatedHeight > 0;
  tweetPreview = {
    ...post,
    above,
    left,
    top: above ? rect.top - 8 : rect.bottom + 8,
  };
}

function hideTweetPreview(event: Event) {
  const anchor = previewAnchor(event);
  const related = event instanceof MouseEvent || event instanceof FocusEvent ? event.relatedTarget : null;
  if (anchor && related instanceof Node && anchor.contains(related)) return;
  tweetPreview = null;
}

function attachProseHover(node: Element) {
  const onOver = (event: Event) => showTweetPreview(event);
  const onOut = (event: Event) => hideTweetPreview(event);
  const onFocus = (event: Event) => showTweetPreview(event);
  const onBlur = (event: Event) => hideTweetPreview(event);
  node.addEventListener("mouseover", onOver);
  node.addEventListener("mouseout", onOut);
  node.addEventListener("focusin", onFocus);
  node.addEventListener("focusout", onBlur);
  return () => {
    node.removeEventListener("mouseover", onOver);
    node.removeEventListener("mouseout", onOut);
    node.removeEventListener("focusin", onFocus);
    node.removeEventListener("focusout", onBlur);
  };
}

onMount(() => {
  const clear = () => {
    tweetPreview = null;
  };
  window.addEventListener("scroll", clear, true);
  window.addEventListener("resize", clear);
  return () => {
    window.removeEventListener("scroll", clear, true);
    window.removeEventListener("resize", clear);
  };
});

async function regenerateBrief() {
  if (!networkStore.requireOnline("regenerate today's brief")) return;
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
      <h1 class="title">{data.editionTitle}</h1>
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
      <h2 class="font-serif text-2xl font-medium">No edition published for {data.editionDayLabel}.</h2>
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
                  <span class="section-sub">
                    {data.brief.corpus_count} posts · ~{data.briefReadMinutes} min read
                  </span>
                {/if}
              </div>
            </div>
            <div class="sift-prose" {@attach attachProseHover}>
              {@html data.briefHtml}
            </div>
            {#if tweetPreview}
              <div
                class="tweet-preview {tweetPreview.above ? 'above' : ''}"
                role="tooltip"
                style="top: {tweetPreview.top}px; left: {tweetPreview.left}px;"
              >
                <div class="tweet-preview-head">
                  <span class="tweet-preview-author">{tweetPreview.author_name}</span>
                  <span class="tweet-preview-handle">@{tweetPreview.author_handle}</span>
                </div>
                <p class="tweet-preview-text">{tweetPreview.text}</p>
                <p class="tweet-preview-foot">
                  {formatShortDate(tweetPreview.posted_at, data.timeZone)}
                </p>
              </div>
            {/if}
            <div class="brief-foot">
              <span>{data.focusPosts.length} focus posts selected</span>
              <span>·</span>
              <span>Compiled from {data.editionDayLabel} harvest</span>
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
              No watchlist triggers surfaced in {data.editionDayLabel} brief.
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
