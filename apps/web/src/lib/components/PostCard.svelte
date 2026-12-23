<script lang="ts">
import type { FeedbackValue, PostRecord } from "@sift/core";
import { formatPct, formatShortDate, safeHref } from "$lib/format";

interface Props {
  post: PostRecord;
  timeZone?: string;
  highlightReason?: string;
  matchedRuleLabels?: string[];
  onUpdate?: (updated: PostRecord) => void;
}

let { post, timeZone, highlightReason = "", matchedRuleLabels = [], onUpdate }: Props = $props();

let expanded = $state(false);
let noteOpen = $state(false);
let noteDraft = $state("");
let lastPostId = $state("");
let saving = $state(false);
let saveError = $state("");

$effect(() => {
  if (post.id !== lastPostId || !noteOpen) {
    lastPostId = post.id;
    noteDraft = post.user_note ?? "";
  }
});

async function patchPost(payload: {
  feedback?: FeedbackValue;
  user_note?: string | null;
  pinned?: boolean;
}): Promise<boolean> {
  saving = true;
  saveError = "";
  try {
    const res = await fetch(`/api/posts/${post.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      saveError = body.error || "Could not save change.";
      return false;
    }
    const updated = (await res.json()) as PostRecord;
    onUpdate?.(updated);
    return true;
  } catch (err) {
    saveError = err instanceof Error ? err.message : "Network error.";
    return false;
  } finally {
    saving = false;
  }
}

function toggleFeedback(next: "up" | "down") {
  const value: FeedbackValue = post.feedback === next ? "none" : next;
  void patchPost({ feedback: value });
}

function togglePin() {
  void patchPost({ pinned: !post.pinned });
}

async function saveNote() {
  const trimmed = noteDraft.trim();
  const ok = await patchPost({ user_note: trimmed.length > 0 ? trimmed : null });
  if (ok) {
    noteOpen = false;
  }
}

let postHref = $derived(safeHref(post.url));
let externalLinks = $derived(
  post.external_urls
    .slice(0, 3)
    .map((url) => ({ url, href: safeHref(url) }))
    .filter((link): link is { url: string; href: string } => link.href !== null),
);

let hasLongContent = $derived(
  post.text.length > 360 || Boolean(post.article_text) || Boolean(post.quoted_text),
);
</script>

<article class="card post-card">
  <div class="card-top">
    <div class="author-line">
      <span class="author-name">
        {post.author_name || post.author_handle}
      </span>
      <span class="author-handle">
        @{post.author_handle}
      </span>
      {#if post.posted_at}
        <span class="author-date">
          · {formatShortDate(post.posted_at, timeZone)}
        </span>
      {/if}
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
      <span class="score" title="Relevance score">{formatPct(post.relevance)}</span>
      <span class="score" title="Substance score (0–2)">S{post.substance_score.toFixed(1)}</span>
    </div>
  </div>

  {#if highlightReason}
    <p class="reason">{highlightReason}</p>
  {/if}

  {#if matchedRuleLabels.length > 0}
    <div class="rule-row">
      {#each matchedRuleLabels as label}
        <span class="rule-chip">{label}</span>
      {/each}
    </div>
  {/if}

  <div class="card-body">
    <p class="card-text {expanded ? '' : 'clamped'}">{post.text}</p>

    {#if expanded && post.quoted_text}
      <blockquote class="quoted">
        <span class="label">Quoted post</span>
        <p>{post.quoted_text}</p>
      </blockquote>
    {/if}

    {#if expanded && post.article_text}
      <div class="article-box">
        <span class="label">Extracted article</span>
        <p>{post.article_text.slice(0, 3200)}</p>
      </div>
    {/if}

    {#if externalLinks.length > 0}
      <div class="feed-links">
        {#each externalLinks as link (link.href)}
          <a href={link.href} target="_blank" rel="noopener noreferrer">
            {link.url.replace(/^https?:\/\//, "")}
          </a>
        {/each}
      </div>
    {/if}
  </div>

  <div class="card-footer">
    <div class="actions">
      <button
        type="button"
        class="chip-btn keep {post.feedback === 'up' ? 'active' : ''}"
        disabled={saving}
        onclick={() => toggleFeedback("up")}
        aria-pressed={post.feedback === "up"}
        title="Keep — more like this"
      >
        ↑ Keep
      </button>
      <button
        type="button"
        class="chip-btn less {post.feedback === 'down' ? 'active' : ''}"
        disabled={saving}
        onclick={() => toggleFeedback("down")}
        aria-pressed={post.feedback === "down"}
        title="Less — fewer like this"
      >
        ↓ Less
      </button>
      <button
        type="button"
        class="chip-btn note {post.user_note ? 'has-note' : ''}"
        onclick={() => (noteOpen = !noteOpen)}
        title="Add a private note"
      >
        {post.user_note ? "Note saved" : "Note"}
      </button>
      <button
        type="button"
        class="chip-btn pin {post.pinned ? 'active' : ''}"
        disabled={saving}
        onclick={togglePin}
        aria-pressed={post.pinned}
        title="Pin"
      >
        Pin
      </button>
    </div>

    <div class="meta-actions">
      {#if hasLongContent}
        <button
          type="button"
          class="linkish"
          onclick={() => (expanded = !expanded)}
          aria-expanded={expanded}
        >
          {expanded ? "Collapse" : "Expand"}
        </button>
      {/if}
      {#if postHref}
        <a
          href={postHref}
          target="_blank"
          rel="noopener noreferrer"
          class="linkish"
        >
          Original ↗
        </a>
      {/if}
    </div>
  </div>

  {#if saveError}
    <p class="feed-save-error" role="alert">{saveError}</p>
  {/if}

  {#if noteOpen}
    <div class="feed-note">
      <input
        type="text"
        bind:value={noteDraft}
        placeholder="Why does this match or miss your taste?"
        aria-label="Private note"
        class="sift-input"
      />
      <button type="button" disabled={saving} onclick={saveNote} class="sift-btn-primary">
        Save
      </button>
      <button type="button" onclick={() => (noteOpen = false)} class="linkish">Cancel</button>
    </div>
  {/if}
</article>
