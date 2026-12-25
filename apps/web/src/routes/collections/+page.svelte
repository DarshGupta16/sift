<script lang="ts">
import type { CollectionColor, CollectionIconName, CollectionWithCount } from "@sift/core";
import { invalidateAll } from "$app/navigation";
import CollectionFormModal from "$lib/components/CollectionFormModal.svelte";
import CollectionIcon from "$lib/components/CollectionIcon.svelte";
import { COLLECTION_COLOR_META } from "$lib/collections-meta";
import { collectionsStore } from "$lib/stores/collections.svelte";

let { data } = $props();

let createOpen = $state(false);
let editing = $state<CollectionWithCount | null>(null);
let modalSaving = $state(false);

let collections = $derived(
  collectionsStore.collections.length > 0
    ? collectionsStore.getAllCollections()
    : data.collections,
);

async function handleCreate(values: {
  name: string;
  description: string;
  color: CollectionColor;
  icon: CollectionIconName;
}) {
  modalSaving = true;
  try {
    const created = await collectionsStore.createCollection(values);
    if (created) {
      createOpen = false;
      await invalidateAll();
    }
  } finally {
    modalSaving = false;
  }
}

async function handleEdit(values: {
  name: string;
  description: string;
  color: CollectionColor;
  icon: CollectionIconName;
}) {
  if (!editing) return;
  modalSaving = true;
  try {
    const ok = await collectionsStore.updateCollection(editing.id, values);
    if (ok) {
      editing = null;
      await invalidateAll();
    }
  } finally {
    modalSaving = false;
  }
}

async function handleDelete(col: CollectionWithCount) {
  if (!confirm(`Delete "${col.name}"? Saved tweets and their notes will be kept.`)) return;
  const ok = await collectionsStore.deleteCollection(col.id);
  if (ok) {
    await invalidateAll();
  }
}
</script>

<svelte:head>
  <title>Collections — Sift</title>
</svelte:head>

<section class="page-wrap">
  <header class="page-head">
    <div>
      <p class="eyebrow">Library</p>
      <h1>Collections</h1>
      <p class="subtitle">Organize saved tweets with your own Markdown notes. Saved posts are never auto-pruned.</p>
    </div>
    <button type="button" class="btn-primary" onclick={() => (createOpen = true)}>
      + New collection
    </button>
  </header>

  {#if collections.length === 0}
    <div class="empty-state card">
      <div class="empty-icon">
        <CollectionIcon name="bookmark" size={24} />
      </div>
      <h2>No collections yet</h2>
      <p>Create your first collection to start saving tweets and taking notes.</p>
      <button type="button" class="btn-primary" onclick={() => (createOpen = true)}>
        Create collection
      </button>
    </div>
  {:else}
    <div class="col-grid">
      {#each collections as col (col.id)}
        {@const meta = COLLECTION_COLOR_META[col.color] ?? COLLECTION_COLOR_META.slate}
        <article class="card col-card" style="--accent: {meta.dot}; --accent-bg: {meta.softBg}; --accent-border: {meta.border};">
          <div class="col-card-top">
            <a href="/collections/{col.id}" class="col-card-link">
              <span class="col-icon-badge">
                <CollectionIcon name={col.icon} size={18} />
              </span>
              <div class="col-card-title-wrap">
                <h2>{col.name}</h2>
                <span class="col-count">
                  {col.item_count} {col.item_count === 1 ? "tweet" : "tweets"}
                </span>
              </div>
            </a>
            <div class="col-card-actions">
              <button
                type="button"
                class="icon-action"
                title="Edit collection"
                aria-label="Edit {col.name}"
                onclick={() => (editing = col)}
              >
                Edit
              </button>
              <button
                type="button"
                class="icon-action is-danger"
                title="Delete collection"
                aria-label="Delete {col.name}"
                onclick={() => void handleDelete(col)}
              >
                Delete
              </button>
            </div>
          </div>

          {#if col.description}
            <p class="col-desc">{col.description}</p>
          {/if}

          <div class="col-card-foot">
            <a href="/collections/{col.id}" class="open-link">Open collection →</a>
          </div>
        </article>
      {/each}
    </div>
  {/if}
</section>

{#if createOpen}
  <CollectionFormModal
    title="New collection"
    submitLabel="Create"
    saving={modalSaving}
    onCancel={() => (createOpen = false)}
    onSubmit={handleCreate}
  />
{/if}

{#if editing}
  <CollectionFormModal
    title="Edit collection"
    submitLabel="Save changes"
    initial={{
      name: editing.name,
      description: editing.description,
      color: editing.color,
      icon: editing.icon,
    }}
    saving={modalSaving}
    onCancel={() => (editing = null)}
    onSubmit={handleEdit}
  />
{/if}

<style>
  .page-wrap {
    max-width: 1080px;
    margin: 0 auto;
    padding: 2rem 1.25rem 4rem;
  }

  .page-head {
    display: flex;
    align-items: flex-end;
    justify-content: space-between;
    gap: 1rem;
    flex-wrap: wrap;
    margin-bottom: 1.75rem;
  }

  .page-head h1 {
    margin: 0.15rem 0 0.35rem;
  }

  .subtitle {
    margin: 0;
    color: var(--sift-muted);
    font-size: 0.92rem;
  }

  .btn-primary {
    padding: 0.5rem 0.95rem;
    border-radius: 8px;
    border: 1px solid var(--sift-accent);
    background: var(--sift-accent);
    color: #fff;
    font: inherit;
    font-size: 0.86rem;
    font-weight: 500;
    cursor: pointer;
    white-space: nowrap;
  }

  .empty-state {
    text-align: center;
    padding: 3rem 1.5rem;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.65rem;
  }

  .empty-icon {
    width: 48px;
    height: 48px;
    border-radius: 12px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    background: var(--sift-surface-2, rgba(128, 128, 128, 0.12));
    color: var(--sift-muted);
  }

  .empty-state h2 {
    margin: 0;
    font-size: 1.1rem;
  }

  .empty-state p {
    margin: 0 0 0.5rem;
    color: var(--sift-muted);
    font-size: 0.9rem;
  }

  .col-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(290px, 1fr));
    gap: 1rem;
  }

  .col-card {
    padding: 1.15rem;
    border-left: 3px solid var(--accent);
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }

  .col-card-top {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.5rem;
  }

  .col-card-link {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    text-decoration: none;
    color: inherit;
    min-width: 0;
    flex: 1;
  }

  .col-icon-badge {
    width: 38px;
    height: 38px;
    border-radius: 10px;
    background: var(--accent-bg);
    color: var(--accent);
    border: 1px solid var(--accent-border);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .col-card-title-wrap {
    min-width: 0;
  }

  .col-card-title-wrap h2 {
    margin: 0;
    font-size: 1rem;
    line-height: 1.3;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .col-count {
    font-size: 0.8rem;
    color: var(--sift-muted);
  }

  .col-card-actions {
    display: flex;
    gap: 0.35rem;
    flex-shrink: 0;
  }

  .icon-action {
    border: none;
    background: transparent;
    color: var(--sift-muted);
    font: inherit;
    font-size: 0.76rem;
    cursor: pointer;
    padding: 0.2rem 0.35rem;
    border-radius: 5px;
  }

  .icon-action:hover {
    color: var(--sift-text);
    background: var(--sift-surface-2, rgba(128, 128, 128, 0.12));
  }

  .icon-action.is-danger:hover {
    color: #e11d48;
  }

  .col-desc {
    margin: 0;
    font-size: 0.88rem;
    color: var(--sift-muted);
    line-height: 1.45;
  }

  .col-card-foot {
    margin-top: auto;
    padding-top: 0.35rem;
  }

  .open-link {
    font-size: 0.83rem;
    font-weight: 500;
    color: var(--accent);
    text-decoration: none;
  }

  .open-link:hover {
    text-decoration: underline;
  }
</style>
