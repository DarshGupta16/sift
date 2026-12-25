<script lang="ts">
import CollectionIcon from "./CollectionIcon.svelte";
import { COLLECTION_COLOR_META } from "$lib/collections-meta";
import { collectionsStore } from "$lib/stores/collections.svelte";

interface Props {
  postId: string;
  compact?: boolean;
  onChange?: (collectionIds: string[]) => void;
}

let { postId, compact = false, onChange }: Props = $props();

let open = $state(false);
let busyId = $state<string | null>(null);
let newName = $state("");
let creating = $state(false);
let rootEl = $state<HTMLDivElement | null>(null);

let collections = $derived(collectionsStore.getAllCollections());
let savedIds = $derived(collectionsStore.getCollectionIdsForPost(postId));
let isSaved = $derived(savedIds.length > 0);

async function toggle(collectionId: string) {
  busyId = collectionId;
  try {
    await collectionsStore.togglePostInCollection(collectionId, postId);
    onChange?.(collectionsStore.getCollectionIdsForPost(postId));
  } finally {
    busyId = null;
  }
}

async function createAndSave(event: SubmitEvent) {
  event.preventDefault();
  const trimmed = newName.trim();
  if (!trimmed || creating) return;
  creating = true;
  try {
    const created = await collectionsStore.createCollection({
      name: trimmed,
      color: "blue",
      icon: "bookmark",
    });
    if (created) {
      newName = "";
      await collectionsStore.togglePostInCollection(created.id, postId);
      onChange?.(collectionsStore.getCollectionIdsForPost(postId));
    }
  } finally {
    creating = false;
  }
}

function handleWindowClick(event: MouseEvent) {
  if (!open || !rootEl) return;
  if (!rootEl.contains(event.target as Node)) {
    open = false;
  }
}

function handleKeydown(event: KeyboardEvent) {
  if (open && event.key === "Escape") {
    open = false;
    event.stopPropagation();
  }
}
</script>

<svelte:window onclick={handleWindowClick} onkeydown={handleKeydown} />

<div class="col-picker" bind:this={rootEl}>
  <button
    type="button"
    class="chip-btn col-trigger {isSaved ? 'active' : ''} {compact ? 'is-compact' : ''}"
    aria-expanded={open}
    aria-haspopup="menu"
    onclick={() => (open = !open)}
    title={isSaved ? `Saved in ${savedIds.length} collection${savedIds.length === 1 ? "" : "s"}` : "Save to collection"}
  >
    <CollectionIcon name="bookmark" size={13} />
    <span>{isSaved ? (compact ? `${savedIds.length}` : `Saved · ${savedIds.length}`) : "Save"}</span>
  </button>

  {#if open}
    <div class="col-popover" role="menu" aria-label="Save to collections">
      <div class="col-pop-head">
        <span>Collections</span>
        <a href="/collections" class="col-manage-link" onclick={() => (open = false)}>Manage</a>
      </div>

      {#if collections.length === 0}
        <p class="col-empty">No collections yet. Create one below.</p>
      {:else}
        <ul class="col-list">
          {#each collections as col (col.id)}
            {@const checked = savedIds.includes(col.id)}
            {@const meta = COLLECTION_COLOR_META[col.color] ?? COLLECTION_COLOR_META.slate}
            <li>
              <button
                type="button"
                class="col-option {checked ? 'is-checked' : ''}"
                role="menuitemcheckbox"
                aria-checked={checked}
                disabled={busyId === col.id}
                onclick={() => void toggle(col.id)}
              >
                <span class="col-swatch" style="color: {meta.dot}; background: {meta.softBg};">
                  <CollectionIcon name={col.icon} size={13} />
                </span>
                <span class="col-option-name">{col.name}</span>
                <span class="col-check" aria-hidden="true">{checked ? "✓" : ""}</span>
              </button>
            </li>
          {/each}
        </ul>
      {/if}

      <form class="col-create" onsubmit={createAndSave}>
        <input
          type="text"
          bind:value={newName}
          placeholder="New collection…"
          maxlength="80"
          aria-label="New collection name"
        />
        <button type="submit" disabled={!newName.trim() || creating}>Add</button>
      </form>
    </div>
  {/if}
</div>

<style>
  .col-picker {
    position: relative;
    display: inline-flex;
  }

  .col-trigger {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
  }

  .col-trigger.active {
    color: var(--sift-accent);
    border-color: var(--sift-accent);
  }

  .col-popover {
    position: absolute;
    top: calc(100% + 6px);
    left: 0;
    z-index: 60;
    width: 240px;
    background: var(--sift-surface);
    border: 1px solid var(--sift-border);
    border-radius: 10px;
    box-shadow: 0 12px 28px rgba(0, 0, 0, 0.22);
    padding: 0.5rem;
  }

  .col-pop-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0.2rem 0.4rem 0.4rem;
    font-size: 0.72rem;
    font-weight: 600;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: var(--sift-muted);
  }

  .col-manage-link {
    font-size: 0.72rem;
    text-transform: none;
    letter-spacing: 0;
    color: var(--sift-accent);
    text-decoration: none;
  }

  .col-manage-link:hover {
    text-decoration: underline;
  }

  .col-empty {
    margin: 0.4rem;
    font-size: 0.8rem;
    color: var(--sift-muted);
  }

  .col-list {
    list-style: none;
    margin: 0;
    padding: 0;
    max-height: 210px;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .col-option {
    width: 100%;
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.4rem 0.45rem;
    border: none;
    border-radius: 7px;
    background: transparent;
    color: var(--sift-text);
    font: inherit;
    font-size: 0.84rem;
    text-align: left;
    cursor: pointer;
  }

  .col-option:hover:not(:disabled) {
    background: var(--sift-surface-2, rgba(128, 128, 128, 0.1));
  }

  .col-option.is-checked {
    font-weight: 500;
  }

  .col-swatch {
    width: 22px;
    height: 22px;
    border-radius: 6px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .col-option-name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .col-check {
    color: var(--sift-accent);
    font-size: 0.82rem;
    font-weight: 700;
    width: 14px;
    text-align: center;
  }

  .col-create {
    margin-top: 0.45rem;
    padding-top: 0.45rem;
    border-top: 1px solid var(--sift-border);
    display: flex;
    gap: 0.35rem;
  }

  .col-create input {
    flex: 1;
    min-width: 0;
    padding: 0.32rem 0.5rem;
    border-radius: 6px;
    border: 1px solid var(--sift-border);
    background: var(--sift-bg);
    color: var(--sift-text);
    font: inherit;
    font-size: 0.8rem;
  }

  .col-create button {
    padding: 0.32rem 0.6rem;
    border-radius: 6px;
    border: 1px solid var(--sift-border);
    background: var(--sift-surface);
    color: var(--sift-text);
    font: inherit;
    font-size: 0.78rem;
    font-weight: 500;
    cursor: pointer;
  }

  .col-create button:disabled {
    opacity: 0.5;
    cursor: default;
  }
</style>
