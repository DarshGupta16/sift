<script lang="ts">
import type { PostRecord } from "@sift/core";
import { formatPct, formatShortDate, safeHref } from "$lib/format";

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
}: Props = $props();

// svelte-ignore state_referenced_locally
let draft = $state(post.user_note ?? "");
// svelte-ignore state_referenced_locally
let noteSaved = $state(Boolean(post.user_note));
let textarea = $state<HTMLTextAreaElement | null>(null);
let postHref = $derived(safeHref(post.url));
let externalLinks = $derived(
  post.external_urls
    .map((url) => ({ url, href: safeHref(url) }))
    .filter((link): link is { url: string; href: string } => link.href !== null),
);

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

async function submitNote() {
  if (!onSaveNote) return;
  const value = draft.trim();
  const ok = await onSaveNote(value);
  if (ok !== false) {
    draft = value;
    noteSaved = value.length > 0;
  }
}

function onWindowKeydown(event: KeyboardEvent) {
  if (event.key === "Escape") onClose();
}

$effect(() => {
  document.body.classList.add("drawer-open");
  return () => document.body.classList.remove("drawer-open");
});

$effect(() => {
  if (focusNoteOnOpen && textarea) {
    textarea.focus();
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
        onclick={() => onFeedback?.("up")}
        aria-pressed={post.feedback === "up"}
      >
        ↑ Keep
      </button>
      <button
        type="button"
        class="chip-btn less {post.feedback === 'down' ? 'active' : ''}"
        disabled={saving}
        onclick={() => onFeedback?.("down")}
        aria-pressed={post.feedback === "down"}
      >
        ↓ Less
      </button>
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

    <div class="note-box">
      <label for="drawerNote">Private note</label>
      <textarea
        id="drawerNote"
        bind:this={textarea}
        bind:value={draft}
        placeholder="Why does this match or miss your taste?"
      ></textarea>
      <div class="note-foot">
        <button type="button" class="chip-btn" disabled={saving} onclick={submitNote}>Save note</button>
        <span class="note-status">{noteSaved ? "Saved" : ""}</span>
      </div>
    </div>
  </div>
</div>
