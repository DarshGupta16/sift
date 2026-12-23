<script lang="ts">
import type { PostRecord } from "@sift/core";
import { formatPct, formatShortDate, safeHref } from "$lib/format";

interface Props {
  post: PostRecord;
  category: string;
  reason: string;
  timeZone?: string;
  saving?: boolean;
  onFeedback?: (direction: "up" | "down") => void;
  onPin?: () => void;
  onNote?: () => void;
  onRead?: () => void;
}

let {
  post,
  category,
  reason,
  timeZone,
  saving = false,
  onFeedback,
  onPin,
  onNote,
  onRead,
}: Props = $props();

let postHref = $derived(safeHref(post.url));
</script>

<article class="card card-full">
  <div class="card-top">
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
      <span class="score" title="Relevance score">{formatPct(post.relevance)}</span>
      <span class="score" title="Substance score (0–2)">S{post.substance_score.toFixed(1)}</span>
    </div>
  </div>

  {#if category || reason}
    <p class="reason">{category}{category && reason ? " — " : ""}{reason}</p>
  {/if}

  <div class="card-body">
    <p class="card-text clamped">{post.text}</p>
  </div>

  <div class="card-footer">
    <div class="actions">
      <button
        type="button"
        class="chip-btn keep {post.feedback === 'up' ? 'active' : ''}"
        disabled={saving}
        onclick={() => onFeedback?.("up")}
        aria-pressed={post.feedback === "up"}
        title="Keep — more like this"
      >
        ↑ Keep
      </button>
      <button
        type="button"
        class="chip-btn less {post.feedback === 'down' ? 'active' : ''}"
        disabled={saving}
        onclick={() => onFeedback?.("down")}
        aria-pressed={post.feedback === "down"}
        title="Less — fewer like this"
      >
        ↓ Less
      </button>
      <button
        type="button"
        class="chip-btn pin {post.pinned ? 'active' : ''}"
        disabled={saving}
        onclick={() => onPin?.()}
        aria-pressed={post.pinned}
        title="Pin"
      >
        Pin
      </button>
      <button
        type="button"
        class="chip-btn note {post.user_note ? 'has-note' : ''}"
        onclick={() => onNote?.()}
        title="Add a private note"
      >
        {post.user_note ? "Note saved" : "Note"}
      </button>
    </div>
    <div class="meta-actions">
      <button type="button" class="linkish accent" onclick={() => onRead?.()}>Read more</button>
      {#if postHref}
        <a class="linkish" href={postHref} target="_blank" rel="noopener noreferrer">Original ↗</a>
      {/if}
    </div>
  </div>
</article>
