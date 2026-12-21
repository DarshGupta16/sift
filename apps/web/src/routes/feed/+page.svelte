<script lang="ts">
import { invalidateAll } from "$app/navigation";
import PostCard from "$lib/components/PostCard.svelte";

let { data } = $props();

let threshold = $state(0.75);
let limit = $state(25);
let pinnedOnly = $state(false);
let initialized = false;

$effect(() => {
  if (initialized) return;
  initialized = true;
  threshold = data.defaultThreshold;
  limit = data.defaultLimit;
});

let filteredPosts = $derived(
  data.posts
    .filter((p) => (pinnedOnly ? p.pinned : p.relevance >= threshold || p.pinned))
    .sort((a, b) => b.relevance - a.relevance)
    .slice(0, limit),
);
</script>

<div class="mx-auto max-w-3xl px-5 py-8 sm:px-8 sm:py-10 space-y-6">
  <header class="border-b sift-rule pb-5 space-y-4">
    <div>
      <p class="font-mono text-xs uppercase tracking-widest mb-1" style="color: var(--sift-muted);">
        Curated Reading Stream
      </p>
      <h1 class="font-serif text-4xl font-medium tracking-tight">Feed</h1>
    </div>

    <div class="flex flex-wrap items-center gap-6 text-xs font-mono">
      <label class="flex items-center gap-2.5">
        <span style="color: var(--sift-muted);">Min relevance</span>
        <input
          type="range"
          min="0"
          max="0.95"
          step="0.05"
          bind:value={threshold}
          class="w-28 accent-[var(--sift-accent)]"
        />
        <span class="w-9">{Math.round(threshold * 100)}%</span>
      </label>

      <label class="flex items-center gap-2.5">
        <span style="color: var(--sift-muted);">Max items</span>
        <input
          type="range"
          min="5"
          max="150"
          step="5"
          bind:value={limit}
          class="w-28 accent-[var(--sift-accent)]"
        />
        <span class="w-7">{limit}</span>
      </label>

      <label class="flex items-center gap-1.5">
        <input type="checkbox" bind:checked={pinnedOnly} class="accent-[var(--sift-accent)]" />
        <span>Pinned only</span>
      </label>

      <span class="ml-auto" style="color: var(--sift-muted);">
        {filteredPosts.length} of {data.posts.length}
      </span>
    </div>
  </header>

  {#if filteredPosts.length === 0}
    <p class="text-sm py-10" style="color: var(--sift-muted);">
      No posts match the current relevance filter. Lower the threshold slider or run a new session.
    </p>
  {:else}
    <div>
      {#each filteredPosts as post (post.id)}
        <PostCard post={post} timeZone={data.timeZone} onUpdate={() => void invalidateAll()} />
      {/each}
    </div>
  {/if}
</div>
