<script module lang="ts">
let openDrawerCount = 0;
let nextDrawerUid = 0;
</script>

<script lang="ts">
import type { PostRecord } from "@sift/core";
import CollectionPicker from "./CollectionPicker.svelte";
import { formatPct, formatShortDate, safeHref } from "$lib/format";
import { renderSafeMarkdown } from "$lib/markdown";
import { outboxStore } from "$lib/offline/outbox.svelte";
import { toastStore } from "$lib/stores/toast.svelte";

interface Props {
  post: PostRecord;
  category: string;
  reason: string;
  timeZone?: string;
  index: number;
  total: number;
  focusNoteOnOpen?: boolean;
  saving?: boolean;
  onClose: () => void;
  onFeedback?: (direction: "up" | "down") => void;
  onPin?: () => void;
  onSaveNote?: (text: string) => boolean | Promise<boolean>;
  onSaveSavedNote?: (text: string) => boolean | Promise<boolean>;
}

let {
  post,
  category,
  reason,
  timeZone,
  index,
  total,
  focusNoteOnOpen = false,
  saving = false,
  onClose,
  onFeedback,
  onPin,
  onSaveNote,
  onSaveSavedNote,
}: Props = $props();

// Feedback note (user_note) state — only shown after clicking Keep/Less or clicking Feedback chip
// svelte-ignore state_referenced_locally
let feedbackDraft = $state(post.user_note ?? "");
let feedbackOpen = $state(false);
let feedbackSaving = $state(false);

// Saved/collection markdown note (saved_note) state — completely separate from feedback
// svelte-ignore state_referenced_locally
let savedDraft = $state(post.saved_note ?? "");
let savedEditing = $state(false);
let savedNoteSaving = $state(false);
let savedTextarea = $state<HTMLTextAreaElement | null>(null);

let lastPostId = $state("");
$effect(() => {
  if (post.id !== lastPostId) {
    lastPostId = post.id;
    feedbackDraft = post.user_note ?? "";
    savedDraft = post.saved_note ?? "";
    feedbackOpen = false;
    savedEditing = focusNoteOnOpen || false;
  }
});

let postHref = $derived(safeHref(post.url));
let externalLinks = $derived(
  post.external_urls
    .map((url) => ({ url, href: safeHref(url) }))
    .filter((link): link is { url: string; href: string } => link.href !== null),
);
let renderedSavedNote = $derived(renderSafeMarkdown(savedDraft));
const savedNoteId = `drawerSavedNote-${++nextDrawerUid}`;

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

function handleFeedbackClick(direction: "up" | "down") {
  const willUnset = post.feedback === direction;
  onFeedback?.(direction);
  if (willUnset) {
    feedbackOpen = false;
  } else {
    feedbackDraft = post.user_note ?? "";
    feedbackOpen = true;
  }
}

async function submitFeedbackNote() {
  if (!onSaveNote) return;
  feedbackSaving = true;
  try {
    const value = feedbackDraft.trim();
    const ok = await onSaveNote(value);
    if (ok !== false) {
      feedbackDraft = value;
      feedbackOpen = false;
    }
  } finally {
    feedbackSaving = false;
  }
}

async function submitSavedNote() {
  savedNoteSaving = true;
  const trimmed = savedDraft.trim();
  try {
    if (onSaveSavedNote) {
      const ok = await onSaveSavedNote(trimmed);
      if (ok !== false) {
        savedDraft = trimmed;
        savedEditing = false;
      }
      return;
    }
    const res = await outboxStore.executeOrQueue({
      kind: "post_patch",
      url: `/api/posts/${post.id}`,
      method: "PATCH",
      recordId: post.id,
      patch: { saved_note: trimmed.length > 0 ? trimmed : null },
    });
    if (!res.ok) {
      toastStore.show(res.error || "Could not save note.", "error");
      return;
    }
    savedDraft = trimmed;
    savedEditing = false;
  } finally {
    savedNoteSaving = false;
  }
}

function onWindowKeydown(event: KeyboardEvent) {
  if (event.key === "Escape") onClose();
}

$effect(() => {
  openDrawerCount += 1;
  document.body.classList.add("drawer-open");
  return () => {
    openDrawerCount = Math.max(0, openDrawerCount - 1);
    if (openDrawerCount === 0) {
      document.body.classList.remove("drawer-open");
    }
  };
});

$effect(() => {
  if ((focusNoteOnOpen || savedEditing) && savedTextarea) {
    savedTextarea.focus();
  }
});
</script>

<svelte:window onkeydown={onWindowKeydown} />

<button type="button" class="drawer-overlay" aria-label="Close details" tabindex="-1" onclick={onClose}></button>

<div class="drawer" role="dialog" aria-modal="true" aria-label="Post details">
  <div class="drawer-head">
    <span class="eyebrow">Main Focus · {pad(index + 1)} / {pad(total)}</span>
    <button type="button" class="drawer-close" onclick={onClose} aria-label="Close details">✕</button>
  </div>
  <div class="drawer-body">
    {#if category || reason}
      <p class="reason">{category}{category && reason ? " — " : ""}{reason}</p>
    {/if}

    <div class="author-line">
      <span class="author-name">{post.author_name || post.author_handle}</span>
      <span class="author-handle">@{post.author_handle}</span>
      <span class="author-date">· {formatShortDate(post.posted_at, timeZone)}</span>
    </div>

    <div class="badges">
      {#if post.is_promoted}
        <span class="badge promoted">Promoted</span>
      {/if}
      {#if post.is_breaking_news >= 0.7}
        <span class="badge breaking">Breaking</span>
      {/if}
      {#if post.is_thread}
        <span class="badge thread">
          Thread{post.thread_post_count > 1 ? ` · ${post.thread_post_count}` : ""}
        </span>
      {/if}
      <span class="score" title="Relevance score">{formatPct(post.relevance)} relevance</span>
      <span class="score" title="Substance score (0–2)">S{post.substance_score.toFixed(1)}</span>
    </div>

    <p class="drawer-text">{post.text}</p>

    {#if post.quoted_text}
      <blockquote class="quoted">
        <span class="label">Quoted post</span>
        <p>{post.quoted_text}</p>
      </blockquote>
    {/if}

    {#if post.article_text}
      <div class="article-box">
        <span class="label">Extracted article</span>
        <p>{post.article_text.slice(0, 3200)}</p>
      </div>
    {/if}

    {#if externalLinks.length > 0}
      <div class="drawer-links">
        {#each externalLinks as link (link.href)}
          <a href={link.href} target="_blank" rel="noopener noreferrer">
            {link.url.replace(/^https?:\/\//, "")} ↗
          </a>
        {/each}
      </div>
    {/if}

    <div class="drawer-actions">
      <button
        type="button"
        class="chip-btn keep {post.feedback === 'up' ? 'active' : ''}"
        disabled={saving}
        onclick={() => handleFeedbackClick("up")}
        aria-pressed={post.feedback === "up"}
      >
        ↑ Keep
      </button>
      <button
        type="button"
        class="chip-btn less {post.feedback === 'down' ? 'active' : ''}"
        disabled={saving}
        onclick={() => handleFeedbackClick("down")}
        aria-pressed={post.feedback === "down"}
      >
        ↓ Less
      </button>
      {#if post.feedback !== "none"}
        <button
          type="button"
          class="chip-btn note {post.user_note ? 'has-note' : ''}"
          onclick={() => (feedbackOpen = !feedbackOpen)}
          aria-expanded={feedbackOpen}
          title="View or edit feedback note"
        >
          Feedback
        </button>
      {/if}
      <CollectionPicker postId={post.id} />
      <button
        type="button"
        class="chip-btn pin {post.pinned ? 'active' : ''}"
        disabled={saving}
        onclick={() => onPin?.()}
        aria-pressed={post.pinned}
      >
        {post.pinned ? "Pinned" : "Pin"}
      </button>
      <span class="spacer"></span>
      {#if postHref}
        <a class="linkish" href={postHref} target="_blank" rel="noopener noreferrer">Original ↗</a>
      {/if}
    </div>

    {#if feedbackOpen && post.feedback !== "none"}
      <div class="inline-feedback">
        <input
          type="text"
          bind:value={feedbackDraft}
          placeholder="Why does this match or miss?"
          aria-label="Feedback"
          class="sift-input"
        />
        <button
          type="button"
          class="chip-btn"
          disabled={saving || feedbackSaving}
          onclick={submitFeedbackNote}
        >
          Save
        </button>
        <button type="button" class="linkish" onclick={() => (feedbackOpen = false)}>Close</button>
      </div>
    {/if}

    <div class="note-box">
      <div class="note-head-row">
         <label for={savedNoteId}>Notes <small>(Markdown)</small></label>
        {#if !savedEditing}
          <button
            type="button"
            class="linkish"
            onclick={() => (savedEditing = true)}
          >
            {savedDraft.trim() ? "Edit" : "+ Add note"}
          </button>
        {/if}
      </div>

      {#if savedEditing}
        <textarea
          id={savedNoteId}
          bind:this={savedTextarea}
          bind:value={savedDraft}
          placeholder="Write personal notes in Markdown…"
          rows="5"
        ></textarea>
        <div class="note-foot">
          <button
            type="button"
            class="chip-btn"
            disabled={savedNoteSaving}
            onclick={submitSavedNote}
          >
            {savedNoteSaving ? "Saving…" : "Save note"}
          </button>
          <button
            type="button"
            class="linkish"
            onclick={() => {
              savedDraft = post.saved_note ?? "";
              savedEditing = false;
            }}
          >
            Cancel
          </button>
        </div>
      {:else if savedDraft.trim()}
        <div class="markdown-note">
          {@html renderedSavedNote}
        </div>
      {:else}
        <p class="note-empty">No notes yet.</p>
      {/if}
    </div>
  </div>
</div>

<style>
  .inline-feedback {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    margin-top: 0.75rem;
  }

  .inline-feedback .sift-input {
    flex: 1;
    min-width: 0;
  }

  .note-head-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 0.45rem;
  }

  .note-head-row small {
    color: var(--sift-muted);
    font-weight: 400;
    margin-left: 0.25rem;
  }

  .note-empty {
    margin: 0;
    font-size: 0.85rem;
    color: var(--sift-muted);
  }

  .markdown-note {
    font-size: 0.9rem;
    line-height: 1.55;
    color: var(--sift-text);
  }

  .markdown-note :global(p) {
    margin: 0 0 0.5rem;
  }

  .markdown-note :global(p:last-child) {
    margin-bottom: 0;
  }

  .markdown-note :global(pre),
  .markdown-note :global(code) {
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 0.82em;
  }

  .markdown-note :global(a) {
    color: var(--sift-accent);
  }
</style>
