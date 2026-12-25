<script lang="ts">
import type { CollectionColor, CollectionIconName, PostRecord } from "@sift/core";
import { goto, invalidateAll } from "$app/navigation";
import CollectionFormModal from "$lib/components/CollectionFormModal.svelte";
import CollectionIcon from "$lib/components/CollectionIcon.svelte";
import CollectionPicker from "$lib/components/CollectionPicker.svelte";
import { COLLECTION_COLOR_META } from "$lib/collections-meta";
import { formatShortDate, safeHref } from "$lib/format";
import { renderSafeMarkdown } from "$lib/markdown";
import { outboxStore } from "$lib/offline/outbox.svelte";
import { collectionsStore } from "$lib/stores/collections.svelte";
import { toastStore } from "$lib/stores/toast.svelte";

let { data } = $props();

let editingMeta = $state(false);
let metaSaving = $state(false);
let removedPostIds = $state<Record<string, true>>({});
let editingNotePostId = $state<string | null>(null);
let noteDraft = $state("");
let noteSaving = $state(false);

let collection = $derived(collectionsStore.getCollection(data.collection.id) ?? data.collection);
let meta = $derived(COLLECTION_COLOR_META[collection.color] ?? COLLECTION_COLOR_META.slate);

let visiblePosts = $derived(
  data.posts
    .filter((p) => !removedPostIds[p.id])
    .filter((p) => collectionsStore.isPostInCollection(p.id, collection.id) || !(p.id in (outboxStore.collectionMembershipDeltas ?? {})))
    .map((p) => outboxStore.applyPostOverlay(p)),
);

function startEditNote(post: PostRecord) {
  editingNotePostId = post.id;
  noteDraft = post.saved_note ?? "";
}

async function saveNote(postId: string) {
  noteSaving = true;
  const trimmed = noteDraft.trim();
  try {
    const res = await outboxStore.executeOrQueue({
      kind: "post_patch",
      url: `/api/posts/${postId}`,
      method: "PATCH",
      recordId: postId,
      patch: { saved_note: trimmed.length > 0 ? trimmed : null },
    });
    if (!res.ok) {
      toastStore.show(res.error || "Could not save note.", "error");
      return;
    }
    editingNotePostId = null;
    if (!res.queued) {
      await invalidateAll();
    }
  } finally {
    noteSaving = false;
  }
}

async function removePost(postId: string) {
  const ok = await collectionsStore.togglePostInCollection(collection.id, postId);
  if (ok) {
    removedPostIds = { ...removedPostIds, [postId]: true };
    await invalidateAll();
  }
}

async function handleEditMeta(values: {
  name: string;
  description: string;
  color: CollectionColor;
  icon: CollectionIconName;
}) {
  metaSaving = true;
  try {
    const ok = await collectionsStore.updateCollection(collection.id, values);
    if (ok) {
      editingMeta = false;
      await invalidateAll();
    }
  } finally {
    metaSaving = false;
  }
}

async function handleDeleteCollection() {
  if (!confirm(`Delete "${collection.name}"? Saved tweets and their notes will be kept.`)) return;
  const ok = await collectionsStore.deleteCollection(collection.id);
  if (ok) {
    await goto("/collections");
  }
}
</script>

<svelte:head>
  <title>{collection.name} — Collections — Sift</title>
</svelte:head>

<section class="page-wrap">
  <a href="/collections" class="back-link">← All collections</a>

  <header class="col-header" style="--accent: {meta.dot}; --accent-bg: {meta.softBg}; --accent-border: {meta.border};">
    <div class="col-header-main">
      <span class="col-icon-badge">
        <CollectionIcon name={collection.icon} size={22} />
      </span>
      <div>
        <h1>{collection.name}</h1>
        {#if collection.description}
          <p class="col-desc">{collection.description}</p>
        {/if}
        <span class="col-meta">
          {visiblePosts.length} {visiblePosts.length === 1 ? "saved tweet" : "saved tweets"}
        </span>
      </div>
    </div>

    <div class="col-header-actions">
      <button type="button" class="chip-btn" onclick={() => (editingMeta = true)}>Edit</button>
      <button type="button" class="chip-btn danger" onclick={() => void handleDeleteCollection()}>
        Delete
      </button>
    </div>
  </header>

  {#if visiblePosts.length === 0}
    <div class="card empty-state">
      <h2>No tweets saved here yet</h2>
      <p>Use the <strong>Save</strong> button on any post in your <a href="/feed">Feed</a> or <a href="/">Edition</a> to add it to this collection.</p>
    </div>
  {:else}
    <div class="saved-list">
      {#each visiblePosts as post (post.id)}
        {@const postHref = safeHref(post.url)}
        {@const hasNote = Boolean(post.saved_note?.trim())}
        <article class="card saved-card">
          <div class="saved-top">
            <div class="author-line">
              <span class="author-name">{post.author_name || post.author_handle}</span>
              <span class="author-handle">@{post.author_handle}</span>
              {#if post.posted_at}
                <span class="author-date">· {formatShortDate(post.posted_at, data.timeZone)}</span>
              {/if}
            </div>
            {#if postHref}
              <a href={postHref} target="_blank" rel="noopener noreferrer" class="linkish">
                Original ↗
              </a>
            {/if}
          </div>

          <p class="saved-text">{post.text}</p>

          {#if post.quoted_text}
            <blockquote class="quoted">
              <span class="label">Quoted post</span>
              <p>{post.quoted_text}</p>
            </blockquote>
          {/if}

          <div class="saved-note-section">
            <div class="saved-note-head">
              <span class="note-label">Notes <small>(Markdown)</small></span>
              {#if editingNotePostId !== post.id}
                <button type="button" class="linkish" onclick={() => startEditNote(post)}>
                  {hasNote ? "Edit" : "+ Add note"}
                </button>
              {/if}
            </div>

            {#if editingNotePostId === post.id}
              <textarea
                bind:value={noteDraft}
                rows="4"
                placeholder="Write notes in Markdown…"
                class="note-textarea"
              ></textarea>
              <div class="note-actions">
                <button
                  type="button"
                  class="chip-btn"
                  disabled={noteSaving}
                  onclick={() => void saveNote(post.id)}
                >
                  {noteSaving ? "Saving…" : "Save note"}
                </button>
                <button
                  type="button"
                  class="linkish"
                  onclick={() => (editingNotePostId = null)}
                >
                  Cancel
                </button>
              </div>
            {:else if hasNote}
              <div class="markdown-note">
                {@html renderSafeMarkdown(post.saved_note ?? "")}
              </div>
            {:else}
              <p class="note-empty">No notes yet.</p>
            {/if}
          </div>

          <div class="saved-foot">
            <CollectionPicker postId={post.id} compact />
            <button
              type="button"
              class="linkish remove-btn"
              onclick={() => void removePost(post.id)}
            >
              Remove from collection
            </button>
          </div>
        </article>
      {/each}
    </div>
  {/if}
</section>

{#if editingMeta}
  <CollectionFormModal
    title="Edit collection"
    submitLabel="Save changes"
    initial={{
      name: collection.name,
      description: collection.description,
      color: collection.color,
      icon: collection.icon,
    }}
    saving={metaSaving}
    onCancel={() => (editingMeta = false)}
    onSubmit={handleEditMeta}
  />
{/if}

<style>
  .page-wrap {
    max-width: 900px;
    margin: 0 auto;
    padding: 1.75rem 1.25rem 4rem;
  }

  .back-link {
    display: inline-block;
    margin-bottom: 1rem;
    font-size: 0.84rem;
    color: var(--sift-muted);
    text-decoration: none;
  }

  .back-link:hover {
    color: var(--sift-text);
  }

  .col-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 1rem;
    flex-wrap: wrap;
    padding-bottom: 1.25rem;
    margin-bottom: 1.5rem;
    border-bottom: 1px solid var(--sift-border);
  }

  .col-header-main {
    display: flex;
    align-items: flex-start;
    gap: 0.9rem;
  }

  .col-icon-badge {
    width: 46px;
    height: 46px;
    border-radius: 12px;
    background: var(--accent-bg);
    color: var(--accent);
    border: 1px solid var(--accent-border);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .col-header h1 {
    margin: 0;
    font-size: 1.5rem;
  }

  .col-desc {
    margin: 0.3rem 0 0.4rem;
    color: var(--sift-muted);
    font-size: 0.92rem;
  }

  .col-meta {
    font-size: 0.8rem;
    color: var(--sift-muted);
  }

  .col-header-actions {
    display: flex;
    gap: 0.5rem;
  }

  .chip-btn.danger:hover {
    color: #e11d48;
    border-color: rgba(225, 29, 72, 0.4);
  }

  .empty-state {
    padding: 2.5rem 1.5rem;
    text-align: center;
  }

  .empty-state h2 {
    margin: 0 0 0.4rem;
    font-size: 1.1rem;
  }

  .empty-state p {
    margin: 0;
    color: var(--sift-muted);
    font-size: 0.9rem;
  }

  .saved-list {
    display: flex;
    flex-direction: column;
    gap: 1rem;
  }

  .saved-card {
    padding: 1.15rem 1.25rem;
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }

  .saved-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
  }

  .saved-text {
    margin: 0;
    white-space: pre-wrap;
    line-height: 1.55;
  }

  .saved-note-section {
    padding: 0.75rem 0.9rem;
    border-radius: 9px;
    background: var(--sift-surface-2, rgba(128, 128, 128, 0.08));
    border: 1px solid var(--sift-border);
  }

  .saved-note-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 0.4rem;
  }

  .note-label {
    font-size: 0.76rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: var(--sift-muted);
  }

  .note-label small {
    text-transform: none;
    letter-spacing: 0;
    font-weight: 400;
  }

  .note-textarea {
    width: 100%;
    padding: 0.5rem 0.65rem;
    border-radius: 7px;
    border: 1px solid var(--sift-border);
    background: var(--sift-bg);
    color: var(--sift-text);
    font: inherit;
    font-size: 0.88rem;
    resize: vertical;
  }

  .note-actions {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    margin-top: 0.45rem;
  }

  .note-empty {
    margin: 0;
    font-size: 0.84rem;
    color: var(--sift-muted);
  }

  .markdown-note {
    font-size: 0.9rem;
    line-height: 1.55;
  }

  .markdown-note :global(p) {
    margin: 0 0 0.45rem;
  }

  .markdown-note :global(p:last-child) {
    margin-bottom: 0;
  }

  .markdown-note :global(a) {
    color: var(--sift-accent);
  }

  .saved-foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    padding-top: 0.25rem;
  }

  .remove-btn:hover {
    color: #e11d48;
  }
</style>
