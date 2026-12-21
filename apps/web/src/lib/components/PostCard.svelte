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

let hasLongContent = $derived(
  post.text.length > 360 || Boolean(post.article_text) || Boolean(post.quoted_text),
);
let displayText = $derived(
  !expanded && post.text.length > 420 ? `${post.text.slice(0, 420)}…` : post.text,
);
</script>

<article class="border-b sift-rule py-6">
  <div class="flex flex-wrap items-center justify-between gap-2 mb-2.5">
    <div class="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
      <span class="font-medium text-sm" style="color: var(--sift-ink);">
        {post.author_name || post.author_handle}
      </span>
      <span class="font-mono text-xs" style="color: var(--sift-muted);">
        @{post.author_handle}
      </span>
      {#if post.posted_at}
        <span class="font-mono text-xs" style="color: var(--sift-muted);">
          · {formatShortDate(post.posted_at, timeZone)}
        </span>
      {/if}
    </div>

    <div class="flex flex-wrap items-center gap-1.5">
      {#if post.is_promoted}
        <span
          class="font-mono text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded border"
          style="color: var(--sift-amber); border-color: var(--sift-amber); background-color: var(--sift-amber-soft);"
        >
          Promoted
        </span>
      {/if}
      {#if post.is_breaking_news >= 0.7}
        <span
          class="font-mono text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded border"
          style="color: var(--sift-accent); border-color: var(--sift-accent); background-color: var(--sift-accent-soft);"
        >
          Breaking
        </span>
      {/if}
      {#if post.is_thread}
        <span
          class="font-mono text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded border sift-rule"
          style="color: var(--sift-muted); background-color: var(--sift-tint);"
        >
          Thread{post.thread_post_count > 1 ? ` · ${post.thread_post_count}` : ""}
        </span>
      {/if}
      <span class="font-mono text-xs pl-1" style="color: var(--sift-muted);" title="Relevance score">
        {formatPct(post.relevance)}
      </span>
      <span class="font-mono text-[11px]" style="color: var(--sift-muted);" title="Substance score (0–2)">
        S{post.substance_score.toFixed(1)}
      </span>
    </div>
  </div>

  {#if highlightReason}
    <p class="font-serif italic text-sm mb-2" style="color: var(--sift-accent);">
      {highlightReason}
    </p>
  {/if}

  {#if matchedRuleLabels.length > 0}
    <div class="flex flex-wrap gap-1.5 mb-2">
      {#each matchedRuleLabels as label}
        <span class="font-mono text-[11px] px-2 py-0.5 rounded-full sift-tint" style="color: var(--sift-ink);">
          {label}
        </span>
      {/each}
    </div>
  {/if}

  <p class="text-[15px] leading-relaxed whitespace-pre-line" style="color: var(--sift-ink);">
    {displayText}
  </p>

  {#if expanded && post.quoted_text}
    <blockquote class="mt-3 border-l-2 pl-3.5 text-sm leading-relaxed whitespace-pre-line" style="border-color: var(--sift-hairline); color: var(--sift-muted);">
      {post.quoted_text}
    </blockquote>
  {/if}

  {#if expanded && post.article_text}
    <div class="mt-3 rounded border sift-rule p-4 text-sm leading-relaxed max-h-72 overflow-y-auto sift-tint">
      <div class="font-mono text-[10px] uppercase tracking-wider mb-1.5" style="color: var(--sift-muted);">
        Extracted article
      </div>
      <p class="whitespace-pre-line">{post.article_text.slice(0, 3200)}</p>
    </div>
  {/if}

  {#if post.external_urls.length > 0}
    <div class="mt-2.5 flex flex-wrap gap-3">
      {#each post.external_urls.slice(0, 3) as url}
        {@const href = safeHref(url)}
        {#if href}
          <a
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            class="font-mono text-xs underline underline-offset-2 truncate max-w-xs"
            style="color: var(--sift-accent);"
          >
            {url.replace(/^https?:\/\//, "")}
          </a>
        {/if}
      {/each}
    </div>
  {/if}

  <div class="mt-4 flex flex-wrap items-center justify-between gap-3">
    <div class="flex items-center gap-1.5">
      <button
        type="button"
        disabled={saving}
        onclick={() => toggleFeedback("up")}
        class="sift-btn-secondary font-mono text-xs px-2 py-1 rounded"
        style={post.feedback === "up" ? "border-color: var(--sift-green); color: var(--sift-green); background-color: var(--sift-green-soft);" : ""}
      >
        ↑ Keep
      </button>
      <button
        type="button"
        disabled={saving}
        onclick={() => toggleFeedback("down")}
        class="sift-btn-secondary font-mono text-xs px-2 py-1 rounded"
        style={post.feedback === "down" ? "border-color: var(--sift-accent); color: var(--sift-accent); background-color: var(--sift-accent-soft);" : ""}
      >
        ↓ Less
      </button>
      <button
        type="button"
        onclick={() => (noteOpen = !noteOpen)}
        class="sift-btn-secondary font-mono text-xs px-2 py-1 rounded"
        style={post.user_note ? "border-color: var(--sift-ink);" : ""}
      >
        {post.user_note ? "Note saved" : "Note"}
      </button>
      <button
        type="button"
        disabled={saving}
        onclick={togglePin}
        class="sift-btn-secondary font-mono text-xs px-2 py-1 rounded"
        style={post.pinned ? "border-color: var(--sift-amber); color: var(--sift-amber); background-color: var(--sift-amber-soft);" : ""}
      >
        {post.pinned ? "Pinned" : "Pin"}
      </button>
    </div>

    <div class="flex items-center gap-3">
      {#if hasLongContent}
        <button
          type="button"
          onclick={() => (expanded = !expanded)}
          class="font-mono text-xs underline underline-offset-2"
          style="color: var(--sift-muted);"
        >
          {expanded ? "Collapse" : "Expand"}
        </button>
      {/if}
      {#if postHref}
        <a
          href={postHref}
          target="_blank"
          rel="noopener noreferrer"
          class="font-mono text-xs underline underline-offset-2"
          style="color: var(--sift-muted);"
        >
          Original ↗
        </a>
      {/if}
    </div>
  </div>

  {#if saveError}
    <p class="mt-2 text-xs font-mono" style="color: var(--sift-accent);">{saveError}</p>
  {/if}

  {#if noteOpen}
    <div class="mt-3 flex gap-2">
      <input
        type="text"
        bind:value={noteDraft}
        placeholder="Why does this match or miss your taste?"
        class="sift-input flex-1 rounded px-3 py-1.5 text-sm"
      />
      <button
        type="button"
        disabled={saving}
        onclick={saveNote}
        class="sift-btn-primary rounded px-3 py-1.5 text-xs font-medium"
      >
        Save
      </button>
    </div>
  {/if}
</article>
