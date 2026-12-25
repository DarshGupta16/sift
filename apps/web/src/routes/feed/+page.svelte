<script lang="ts">
import { goto, invalidateAll } from "$app/navigation";
import PostCard from "$lib/components/PostCard.svelte";

let { data } = $props();

let thresholdPct = $state(75);
let limit = $state(25);
let pinnedOnly = $state(false);
let sort = $state<"relevance" | "newest">("relevance");
let searchQuery = $state("");
let initialized = false;

$effect(() => {
  if (initialized) return;
  initialized = true;
  thresholdPct = Math.round(data.defaultThreshold * 100);
  limit = data.defaultLimit;
});

$effect(() => {
  searchQuery = data.searchQuery;
});

function postTimestamp(iso: string | null | undefined): number {
  if (!iso) return 0;
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? 0 : ms;
}

function rangeFill(value: number, min: number, max: number): string {
  if (max === min) return "0%";
  const pct = ((value - min) / (max - min)) * 100;
  return `${Math.max(0, Math.min(100, pct))}%`;
}

function resetFilters() {
  thresholdPct = Math.round(data.defaultThreshold * 100);
  limit = data.defaultLimit;
  pinnedOnly = false;
  sort = "relevance";
  clearSearch();
}

function clearSearch() {
  searchQuery = "";
  if (data.searchQuery) void goto("/feed");
}

function submitSearch(event: SubmitEvent) {
  event.preventDefault();
  const query = searchQuery.trim().slice(0, 200);
  void goto(query ? `/feed?q=${encodeURIComponent(query)}` : "/feed");
}

let pinnedCount = $derived(data.posts.filter((post) => post.pinned).length);

let harvestStats = $derived([
  { label: "Posts harvested", value: data.posts.length },
  {
    label: `Above ${Math.round(data.defaultThreshold * 100)}% relevance`,
    value: data.posts.filter((post) => post.relevance >= data.defaultThreshold).length,
  },
  {
    label: "Breaking signals",
    value: data.posts.filter((post) => post.is_breaking_news >= 0.7).length,
  },
  { label: "Pinned for later", value: pinnedCount },
]);

let matchingPosts = $derived.by(() => {
  const threshold = thresholdPct / 100;
  const posts = data.searchResults ?? data.posts;
  const matched = posts.filter((post) => {
    if (pinnedOnly) return post.pinned;
    if (data.searchQuery) return true;
    return post.relevance >= threshold || post.pinned;
  });

  if (sort === "newest") {
    matched.sort((a, b) => postTimestamp(b.posted_at) - postTimestamp(a.posted_at));
  } else {
    matched.sort((a, b) => b.relevance - a.relevance);
  }

  return matched;
});

let filteredPosts = $derived(matchingPosts.slice(0, limit));
</script>

<div class="layout layout-a mx-auto max-w-6xl px-5 py-8 sm:px-8 sm:py-10">
  <header class="page-head">
    <div>
      <p class="eyebrow">Curated Reading Stream</p>
      <h1 class="title">Feed</h1>
    </div>

    <div class="head-actions">
      <span class="updated">{data.posts.length} harvested · {pinnedCount} pinned</span>
      <button type="button" onclick={resetFilters} class="btn-secondary">
        Reset Filters
      </button>
    </div>
  </header>

  <div class="grid-12">
    <section class="col-8 feed-stream" aria-labelledby="stream-title">
      <div class="section-head accent">
        <div class="head-left">
          <h2 id="stream-title">Latest Reading</h2>
          <span class="section-sub">
            {#if data.searchQuery}
              All posts · relevance cutoff paused
            {:else}
              Ranked by {sort === "newest" ? "recency" : "relevance"}
            {/if}
          </span>
        </div>
        <span class="feed-count">
          Showing {filteredPosts.length} of {matchingPosts.length}
        </span>
      </div>

      <form class="feed-search" role="search" onsubmit={submitSearch}>
        <label class="sr-only" for="postSearch">Search all posts</label>
        <input
          id="postSearch"
          type="search"
          name="q"
          class="sift-input"
          placeholder="Search posts, authors, notes…"
          autocomplete="off"
          maxlength="200"
          bind:value={searchQuery}
        />
        {#if data.searchQuery}
          <button type="button" class="search-clear" onclick={clearSearch}>Clear</button>
        {/if}
        <button type="submit" class="search-submit">Search</button>
      </form>

      {#if filteredPosts.length === 0}
        <div class="sift-surface feed-empty">
          {#if data.searchQuery && data.searchResults?.length === 0}
            <p class="eyebrow">No search results</p>
            <h3>Nothing found for “{data.searchQuery}”.</h3>
            <p>
              Try another word or phrase. Search checks post text, articles, quotes, authors, and your
              notes.
            </p>
            <button type="button" onclick={resetFilters} class="btn-secondary">Clear search</button>
          {:else}
            <p class="eyebrow">No matches</p>
            <h3>Nothing clears this bar.</h3>
            <p>
              No posts match these controls. Ease the relevance threshold, widen the item limit, or
              switch off pinned-only.
            </p>
            <button type="button" onclick={resetFilters} class="btn-secondary">
              Reset Filters
            </button>
          {/if}
        </div>
      {:else}
        <div class="feed-list">
          {#each filteredPosts as post (post.id)}
            <PostCard post={post} timeZone={data.timeZone} onUpdate={() => void invalidateAll()} />
          {/each}
        </div>
      {/if}

      <footer class="brief-foot">
        <span>{data.posts.length} posts in the latest feed</span>
        <span>·</span>
        <span>{pinnedCount} pinned</span>
        <span>·</span>
        <span>Ranked by compiled taste profile</span>
      </footer>
    </section>

    <aside class="col-4 feed-rail">
      <section class="sift-surface filter-panel" aria-labelledby="filters-title">
        <div class="filter-panel-head">
          <p class="eyebrow">Reading Controls</p>
          <h2 id="filters-title">Refine the Stream</h2>
        </div>

        <div class="control-group">
          <div class="control-head">
            <label for="feedThreshold">Min relevance</label>
            <output class="control-value" for="feedThreshold">{thresholdPct}%</output>
          </div>
          <input
            id="feedThreshold"
            class="range"
            type="range"
            min="0"
            max="95"
            step="5"
            bind:value={thresholdPct}
            style="--fill: {rangeFill(thresholdPct, 0, 95)}"
          />
        </div>

        <div class="control-group">
          <div class="control-head">
            <label for="feedLimit">Max items</label>
            <output class="control-value" for="feedLimit">{limit}</output>
          </div>
          <input
            id="feedLimit"
            class="range"
            type="range"
            min="5"
            max="200"
            step="5"
            bind:value={limit}
            style="--fill: {rangeFill(limit, 5, 200)}"
          />
        </div>

        <div class="control-divider"></div>

        <div class="control-group">
          <span class="control-label">View</span>
          <div class="chip-row">
            <button
              type="button"
              class="chip-btn pin {pinnedOnly ? 'active' : ''}"
              onclick={() => (pinnedOnly = !pinnedOnly)}
              aria-pressed={pinnedOnly}
            >
              Pinned only ({pinnedCount})
            </button>
          </div>
        </div>

        <div class="control-group">
          <span class="control-label">Sort</span>
          <div class="chip-row" role="group" aria-label="Sort order">
            <button
              type="button"
              class="chip-btn {sort === 'relevance' ? 'active' : ''}"
              onclick={() => (sort = "relevance")}
              aria-pressed={sort === "relevance"}
            >
              Relevance
            </button>
            <button
              type="button"
              class="chip-btn {sort === 'newest' ? 'active' : ''}"
              onclick={() => (sort = "newest")}
              aria-pressed={sort === "newest"}
            >
              Newest
            </button>
          </div>
        </div>

        <div class="control-divider"></div>

        <p class="panel-note">
          Cutoffs start from <a href="/settings">Settings</a>. Adjustments here only affect this view.
        </p>
      </section>

      <section class="watchlist harvest-panel" aria-labelledby="harvest-title">
        <div class="watchlist-head">
          <h2 id="harvest-title">Today's Harvest</h2>
          <a href="/" class="view-all">Edition →</a>
        </div>

        <ul class="feed-stat-list">
          {#each harvestStats as stat}
            <li class="feed-stat-row">
              <span class="feed-stat-label">{stat.label}</span>
              <span class="feed-stat-value">{stat.value}</span>
            </li>
          {/each}
        </ul>
        <p class="feed-rail-note">Pinned posts bypass the relevance cutoff automatically.</p>
      </section>
    </aside>
  </div>
</div>
