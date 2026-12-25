<script lang="ts">
import type { FeedbackValue, PostRecord } from "@sift/core";
import CollectionPicker from "./CollectionPicker.svelte";
import { formatPct, formatShortDate, safeHref } from "$lib/format";
import { outboxStore } from "$lib/offline/outbox.svelte";

interface Props {
  post: PostRecord;
  timeZone?: string;
  highlightReason?: string;
  matchedRuleLabels?: string[];
  onUpdate?: (updated: PostRecord) => void;
}

let { post, timeZone, highlightReason = "", matchedRuleLabels = [], onUpdate }: Props = $props();
let displayPost = $derived(outboxStore.applyPostOverlay(post));

let expanded = $state(false);
let feedbackOpen = $state(false);
let feedbackDraft = $state("");
let lastPostId = $state("");
let saving = $state(false);
let saveError = $state("");

$effect(() => {
  if (post.id !== lastPostId || !feedbackOpen) {
    lastPostId = post.id;
    feedbackDraft = displayPost.user_note ?? "";
  }
});

async function patchPost(payload: {
  feedback?: FeedbackValue;
  user_note?: string | null;
  saved_note?: string | null;
  pinned?: boolean;
}): Promise<boolean> {
  saving = true;
  saveError = "";
  try {
    const result = await outboxStore.executeOrQueue({
      kind: "post_patch",
      url: `/api/posts/${post.id}`,
      method: "PATCH",
      recordId: post.id,
      patch: payload,
    });
    if (!result.ok) {
      saveError = result.error || "Could not save change.";
      return false;
    }
    if (!result.queued) onUpdate?.(result.data as PostRecord);
    return true;
  } catch (err) {
    saveError = err instanceof Error ? err.message : "Network error.";
    return false;
  } finally {
    saving = false;
  }
}

function toggleFeedback(next: "up" | "down") {
  const value: FeedbackValue = displayPost.feedback === next ? "none" : next;
  if (value === "none") {
    feedbackOpen = false;
  } else {
    feedbackDraft = displayPost.user_note ?? "";
    feedbackOpen = true;
  }
  void patchPost({ feedback: value });
}

function togglePin() {
  void patchPost({ pinned: !displayPost.pinned });
}

async function saveFeedbackNote() {
  const trimmed = feedbackDraft.trim();
  const ok = await patchPost({ user_note: trimmed.length > 0 ? trimmed : null });
  if (ok) {
    feedbackOpen = false;
  }
}

let postHref = $derived(safeHref(displayPost.url));
let externalLinks = $derived(
  displayPost.external_urls
    .slice(0, 3)
    .map((url) => ({ url, href: safeHref(url) }))
    .filter((link): link is { url: string; href: string } => link.href !== null),
);

let hasLongContent = $derived(
  displayPost.text.length > 360 || Boolean(displayPost.article_text) || Boolean(displayPost.quoted_text),
);
</script>

<article class="card post-card">
  <div class="card-top">
    <div class="author-line">
      <span class="author-name">
        {displayPost.author_name || displayPost.author_handle}
      </span>
      <span class="author-handle">
        @{displayPost.author_handle}
      </span>
      {#if displayPost.posted_at}
        <span class="author-date">
          · {formatShortDate(displayPost.posted_at, timeZone)}
        </span>
      {/if}
    </div>

    <div class="badges">
      {#if displayPost.is_promoted}
        <span class="badge promoted">Promoted</span>
      {/if}
      {#if displayPost.is_breaking_news >= 0.7}
        <span class="badge breaking">Breaking</span>
      {/if}
      {#if displayPost.is_thread}
        <span class="badge thread">
          Thread{displayPost.thread_post_count > 1 ? ` · ${displayPost.thread_post_count}` : ""}
        </span>
      {/if}
      <span class="score" title="Relevance score">{formatPct(displayPost.relevance)}</span>
      <span class="score" title="Substance score (0–2)">S{displayPost.substance_score.toFixed(1)}</span>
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
    <p class="card-text {expanded ? '' : 'clamped'}">{displayPost.text}</p>

    {#if expanded && displayPost.quoted_text}
      <blockquote class="quoted">
        <span class="label">Quoted post</span>
        <p>{displayPost.quoted_text}</p>
      </blockquote>
    {/if}

    {#if expanded && displayPost.article_text}
      <div class="article-box">
        <span class="label">Extracted article</span>
        <p>{displayPost.article_text.slice(0, 3200)}</p>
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
        class="chip-btn keep {displayPost.feedback === 'up' ? 'active' : ''}"
        disabled={saving}
        onclick={() => toggleFeedback("up")}
        aria-pressed={displayPost.feedback === "up"}
        title="Keep — more like this"
      >
        ↑ Keep
      </button>
      <button
        type="button"
        class="chip-btn less {displayPost.feedback === 'down' ? 'active' : ''}"
        disabled={saving}
        onclick={() => toggleFeedback("down")}
        aria-pressed={displayPost.feedback === "down"}
        title="Less — fewer like this"
      >
        ↓ Less
      </button>
      {#if displayPost.feedback !== "none"}
        <button
          type="button"
          class="chip-btn note {displayPost.user_note ? 'has-note' : ''}"
          onclick={() => (feedbackOpen = !feedbackOpen)}
          aria-expanded={feedbackOpen}
          title="View or edit feedback note"
        >
          Feedback
        </button>
      {/if}
      <CollectionPicker postId={displayPost.id} compact />
      <button
        type="button"
        class="chip-btn pin {displayPost.pinned ? 'active' : ''}"
        disabled={saving}
        onclick={togglePin}
        aria-pressed={displayPost.pinned}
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

  {#if feedbackOpen && displayPost.feedback !== "none"}
    <div class="feed-note">
      <input
        type="text"
        bind:value={feedbackDraft}
        placeholder="Why does this match or miss?"
        aria-label="Feedback"
        class="sift-input"
      />
      <button type="button" disabled={saving} onclick={saveFeedbackNote} class="sift-btn-primary">
        Save
      </button>
      <button type="button" onclick={() => (feedbackOpen = false)} class="linkish">Close</button>
    </div>
  {/if}
</article>
