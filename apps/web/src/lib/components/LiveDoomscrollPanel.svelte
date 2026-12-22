<script lang="ts">
import type { PostRecord, SessionRecord, WatchlistRuleRecord } from "@sift/core";
import { formatPct, formatShortDate, safeHref } from "$lib/format";
import type { LiveEventPayload } from "$lib/stores/live.svelte";

interface Props {
  session: SessionRecord | null;
  posts: PostRecord[];
  recentEvents: LiveEventPayload[];
  watchlistRules?: WatchlistRuleRecord[];
  relevanceThreshold: number;
  timeZone?: string;
  isPaused?: boolean;
  liveConnected?: boolean;
  loadingPosts?: boolean;
  onClearEvents?: () => void;
}

let {
  session,
  posts,
  recentEvents,
  watchlistRules = [],
  relevanceThreshold,
  timeZone,
  isPaused = false,
  liveConnected = false,
  loadingPosts = false,
  onClearEvents,
}: Props = $props();

let activeTab = $state<"tweets" | "events">("tweets");
let postFilter = $state<"all" | "relevant" | "scored" | "unscored" | "promoted">("all");
let expandedIds = $state<Record<string, boolean>>({});

function toggleExpand(id: string) {
  expandedIds = { ...expandedIds, [id]: !expandedIds[id] };
}

let ruleById = $derived(new Map(watchlistRules.map((r) => [r.id, r])));

let stats = $derived.by(() => {
  let scored = 0;
  let relevant = 0;
  let promoted = 0;
  let watchlistHits = 0;
  for (const post of posts) {
    if (post.score_status === "scored") {
      scored += 1;
      if (post.relevance >= relevanceThreshold) relevant += 1;
    }
    if (post.is_promoted) promoted += 1;
    if (post.watchlist_matches && post.watchlist_matches.length > 0) watchlistHits += 1;
  }
  return {
    harvested: Math.max(session?.posts_harvested ?? 0, posts.length),
    scored: Math.max(session?.posts_scored ?? 0, scored),
    relevant,
    promoted,
    watchlistHits,
  };
});

let progressPct = $derived.by(() => {
  const cap = session?.post_cap ?? 0;
  if (cap <= 0) return 0;
  return Math.min(100, Math.round((stats.harvested / cap) * 100));
});

let filteredPosts = $derived.by(() => {
  switch (postFilter) {
    case "relevant":
      return posts.filter((p) => p.score_status === "scored" && p.relevance >= relevanceThreshold);
    case "scored":
      return posts.filter((p) => p.score_status === "scored");
    case "unscored":
      return posts.filter((p) => p.score_status !== "scored");
    case "promoted":
      return posts.filter((p) => p.is_promoted);
    default:
      return posts;
  }
});

let sessionStatusLabel = $derived.by(() => {
  if (!session) return "Idle";
  if (session.status === "running" && isPaused) return "Paused";
  return session.status;
});

function statusBadgeStyle(status: string): string {
  if (status === "completed") {
    return "background-color: var(--sift-green-soft); color: var(--sift-green);";
  }
  if (status === "Paused" || status === "running") {
    return "background-color: var(--sift-amber-soft); color: var(--sift-amber);";
  }
  if (status === "Idle") {
    return "background-color: var(--sift-tint); color: var(--sift-muted);";
  }
  return "background-color: var(--sift-accent-soft); color: var(--sift-accent);";
}

function classifyPost(post: PostRecord): { label: string; style: string } {
  if (post.score_status === "failed") {
    return {
      label: "Score Failed",
      style:
        "color: var(--sift-accent); background-color: var(--sift-accent-soft); border-color: var(--sift-accent);",
    };
  }
  if (post.score_status !== "scored") {
    return {
      label: "Scoring…",
      style:
        "color: var(--sift-amber); background-color: var(--sift-amber-soft); border-color: var(--sift-amber);",
    };
  }
  if (post.relevance >= relevanceThreshold) {
    return {
      label: "Relevant",
      style:
        "color: var(--sift-green); background-color: var(--sift-green-soft); border-color: var(--sift-green);",
    };
  }
  return {
    label: "Low Signal",
    style:
      "color: var(--sift-muted); background-color: var(--sift-tint); border-color: var(--sift-hairline);",
  };
}

function formatEventTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleTimeString([], {
    hour12: false,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    ...(timeZone ? { timeZone } : {}),
  });
}

function summarizeEvent(event: LiveEventPayload): string {
  const r = event.record;
  if (!r) return event.id ? `id ${event.id.slice(0, 8)}` : "";

  if (event.collection === "posts") {
    const handle = typeof r.author_handle === "string" ? `@${r.author_handle}` : "post";
    const status = typeof r.score_status === "string" ? r.score_status : "unscored";
    const rel = typeof r.relevance === "number" ? ` · ${formatPct(r.relevance)}` : "";
    const snippet = typeof r.text === "string" ? r.text.slice(0, 72).replace(/\s+/g, " ") : "";
    return `${handle} [${status}${status === "scored" ? rel : ""}] ${snippet}`;
  }

  if (event.collection === "sessions") {
    const status = typeof r.status === "string" ? r.status : "";
    const harvested = typeof r.posts_harvested === "number" ? r.posts_harvested : 0;
    const scored = typeof r.posts_scored === "number" ? r.posts_scored : 0;
    const cap = typeof r.post_cap === "number" ? `/${r.post_cap}` : "";
    return `${status} · harvested ${harvested}${cap} · scored ${scored}`;
  }

  if (event.collection === "usage_logs") {
    const op = typeof r.operation === "string" ? r.operation : "call";
    const model = typeof r.model === "string" ? r.model : "";
    const cost =
      typeof r.estimated_cost_usd === "number" ? ` · $${r.estimated_cost_usd.toFixed(5)}` : "";
    return `${op} (${model})${cost}`;
  }

  return event.id ? `id ${event.id.slice(0, 8)}` : "";
}
</script>

<section class="rounded border sift-rule flex flex-col overflow-hidden" style="background-color: var(--sift-surface); min-height: 540px;">
  <!-- Header & live progress -->
  <div class="px-4 py-3 border-b sift-rule space-y-2.5">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <div class="flex items-center gap-2 min-w-0">
        <span
          class="h-2 w-2 rounded-full shrink-0"
          style="background-color: {session?.status === 'running' && !isPaused ? 'var(--sift-accent)' : session?.status === 'running' && isPaused ? 'var(--sift-amber)' : liveConnected ? 'var(--sift-green)' : 'var(--sift-muted)'};"
        ></span>
        <h2 class="font-serif text-lg font-medium truncate">
          {session ? `Session: ${session.window_label}` : "Live Activity"}
        </h2>
        <span
          class="font-mono text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded shrink-0"
          style={statusBadgeStyle(sessionStatusLabel)}
        >
          {sessionStatusLabel}
        </span>
      </div>

      <span class="font-mono text-[10px] uppercase tracking-wider shrink-0" style="color: var(--sift-muted);">
        {liveConnected ? "SSE Live" : "Reconnecting…"}
      </span>
    </div>

    {#if session}
      <div class="space-y-1.5">
        <div class="h-1.5 w-full rounded-full overflow-hidden sift-tint">
          <div
            class="h-full transition-all duration-300"
            style="width: {progressPct}%; background-color: {isPaused ? 'var(--sift-amber)' : session.status === 'completed' ? 'var(--sift-green)' : 'var(--sift-accent)'};"
          ></div>
        </div>
        <div class="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px]" style="color: var(--sift-muted);">
          <div class="flex flex-wrap items-center gap-3">
            <span>Harvested <strong style="color: var(--sift-ink);">{stats.harvested}</strong>{session.post_cap ? `/${session.post_cap}` : ""}</span>
            <span>Scored <strong style="color: var(--sift-ink);">{stats.scored}</strong></span>
            <span>Relevant <strong style="color: var(--sift-green);">{stats.relevant}</strong></span>
            {#if stats.watchlistHits > 0}
              <span>Watchlist <strong style="color: var(--sift-amber);">{stats.watchlistHits}</strong></span>
            {/if}
            {#if stats.promoted > 0}
              <span>Ads <strong>{stats.promoted}</strong></span>
            {/if}
          </div>
          <span>{session.feed_mode}</span>
        </div>
      </div>
    {/if}
  </div>

  <!-- Tabs + Filters -->
  <div class="px-4 py-2 border-b sift-rule flex flex-wrap items-center justify-between gap-2" style="background-color: var(--sift-canvas);">
    <div class="flex items-center gap-1.5 font-mono text-[11px]">
      <button
        type="button"
        onclick={() => (activeTab = "tweets")}
        class="px-2.5 py-1 rounded border transition-colors"
        style={activeTab === "tweets"
          ? "border-color: var(--sift-accent); color: var(--sift-accent); background-color: var(--sift-accent-soft);"
          : "border-color: transparent; color: var(--sift-muted);"}
      >
        Tweets ({posts.length})
      </button>
      <button
        type="button"
        onclick={() => (activeTab = "events")}
        class="px-2.5 py-1 rounded border transition-colors"
        style={activeTab === "events"
          ? "border-color: var(--sift-accent); color: var(--sift-accent); background-color: var(--sift-accent-soft);"
          : "border-color: transparent; color: var(--sift-muted);"}
      >
        Realtime Stream ({recentEvents.length})
      </button>
    </div>

    {#if activeTab === "tweets"}
      <select
        aria-label="Filter collected tweets"
        bind:value={postFilter}
        class="sift-input rounded px-2 py-1 font-mono text-[11px]"
      >
        <option value="all">All ({posts.length})</option>
        <option value="relevant">Relevant ({stats.relevant})</option>
        <option value="scored">Scored ({stats.scored})</option>
        <option value="unscored">Unscored ({posts.length - stats.scored})</option>
        <option value="promoted">Promoted ({stats.promoted})</option>
      </select>
    {:else if onClearEvents}
      <button
        type="button"
        onclick={onClearEvents}
        class="font-mono text-[11px] underline underline-offset-2"
        style="color: var(--sift-muted);"
      >
        Clear log
      </button>
    {/if}
  </div>

  <!-- Scrollable body -->
  <div class="flex-1 overflow-y-auto max-h-[480px] divide-y sift-rule">
    {#if activeTab === "tweets"}
      {#if loadingPosts}
        <div class="p-6 text-center font-mono text-xs" style="color: var(--sift-muted);">
          Loading collected tweets…
        </div>
      {:else if filteredPosts.length === 0}
        <div class="p-6 text-center space-y-1.5">
          <p class="font-serif text-base">
            {#if session?.status === "running"}
              Waiting for tweets to be harvested…
            {:else}
              No tweets collected for this view yet.
            {/if}
          </p>
          <p class="font-mono text-xs" style="color: var(--sift-muted);">
            Collected tweets and Jev classifications appear here in real time.
          </p>
        </div>
      {:else}
        {#each filteredPosts as post (post.id)}
          {@const cls = classifyPost(post)}
          {@const isExpanded = Boolean(expandedIds[post.id])}
          {@const postHref = safeHref(post.url)}
          <article class="px-4 py-3 space-y-1.5">
            <div class="flex flex-wrap items-center justify-between gap-1.5">
              <div class="flex items-center gap-1.5 min-w-0">
                <span class="font-medium text-xs truncate">{post.author_name || post.author_handle}</span>
                <span class="font-mono text-[11px] truncate" style="color: var(--sift-muted);">
                  @{post.author_handle}
                </span>
                {#if post.harvested_at}
                  <span class="font-mono text-[10px] shrink-0" style="color: var(--sift-muted);">
                    · {formatEventTime(post.harvested_at)}
                  </span>
                {/if}
              </div>

              <div class="flex flex-wrap items-center gap-1 shrink-0">
                <span
                  class="font-mono text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded border"
                  style={cls.style}
                >
                  {cls.label}
                </span>
                {#if post.is_promoted}
                  <span
                    class="font-mono text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded border"
                    style="color: var(--sift-amber); border-color: var(--sift-amber); background-color: var(--sift-amber-soft);"
                  >
                    Ad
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
                    style="color: var(--sift-muted);"
                  >
                    Thread{post.thread_post_count > 1 ? ` · ${post.thread_post_count}` : ""}
                  </span>
                {/if}
              </div>
            </div>

            <p class="text-xs leading-relaxed whitespace-pre-line" style="color: var(--sift-ink);">
              {!isExpanded && post.text.length > 220 ? `${post.text.slice(0, 220)}…` : post.text}
            </p>

            {#if isExpanded && post.quoted_text}
              <blockquote class="border-l-2 pl-2.5 text-[11px] leading-relaxed" style="border-color: var(--sift-hairline); color: var(--sift-muted);">
                {post.quoted_text}
              </blockquote>
            {/if}

            {#if post.watchlist_matches && post.watchlist_matches.length > 0}
              <div class="flex flex-wrap gap-1">
                {#each post.watchlist_matches as m (m.rule_id)}
                  {@const rule = ruleById.get(m.rule_id)}
                  <span
                    class="font-mono text-[10px] px-1.5 py-0.5 rounded-full"
                    style="background-color: var(--sift-amber-soft); color: var(--sift-amber);"
                  >
                    {rule ? rule.slug : m.slug} · {formatPct(m.prob)}
                  </span>
                {/each}
              </div>
            {/if}

            <div class="flex flex-wrap items-center justify-between gap-2 pt-0.5 font-mono text-[10px]" style="color: var(--sift-muted);">
              <div class="flex flex-wrap items-center gap-2.5">
                {#if post.score_status === "scored"}
                  <span>Rel <strong style="color: {post.relevance >= relevanceThreshold ? 'var(--sift-green)' : 'var(--sift-ink)'};">{formatPct(post.relevance)}</strong></span>
                  <span>Sub <strong>{post.substance_score.toFixed(1)}</strong></span>
                  {#if post.is_breaking_news >= 0.4}
                    <span>News {formatPct(post.is_breaking_news)}</span>
                  {/if}
                  {#if post.is_actionable_upcoming >= 0.4}
                    <span>Upcoming {formatPct(post.is_actionable_upcoming)}</span>
                  {/if}
                {:else if post.score_status === "failed"}
                  <span style="color: var(--sift-accent);">Jev scoring failed</span>
                {:else}
                  <span>Awaiting Jev classification…</span>
                {/if}
              </div>

              <div class="flex items-center gap-2.5">
                {#if post.text.length > 220 || post.quoted_text || post.substance_probs}
                  <button
                    type="button"
                    onclick={() => toggleExpand(post.id)}
                    class="underline underline-offset-2"
                  >
                    {isExpanded ? "Less" : "Details"}
                  </button>
                {/if}
                {#if postHref}
                  <a
                    href={postHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    class="underline underline-offset-2"
                  >
                    Post ↗
                  </a>
                {/if}
              </div>
            </div>

            {#if isExpanded && post.substance_probs}
              <div class="pt-1 font-mono text-[10px] flex flex-wrap gap-3" style="color: var(--sift-muted);">
                <span>S0: {formatPct(post.substance_probs["0"])}</span>
                <span>S1: {formatPct(post.substance_probs["1"])}</span>
                <span>S2: {formatPct(post.substance_probs["2"])}</span>
                <span>Conf: {formatPct(post.substance_confidence)}</span>
                {#if post.jev_model}
                  <span>Model: {post.jev_model}</span>
                {/if}
                {#if post.posted_at}
                  <span>Posted: {formatShortDate(post.posted_at, timeZone)}</span>
                {/if}
              </div>
            {/if}
          </article>
        {/each}
      {/if}
    {:else}
      {#if recentEvents.length === 0}
        <div class="p-6 text-center font-mono text-xs" style="color: var(--sift-muted);">
          Listening to PocketBase realtime events…
        </div>
      {:else}
        {#each recentEvents as event, i (`${event.timestamp}-${event.collection}-${event.id ?? i}-${i}`)}
          <div class="px-4 py-2 font-mono text-[11px] flex items-start gap-2.5">
            <span class="shrink-0" style="color: var(--sift-muted);">
              {formatEventTime(event.timestamp)}
            </span>
            <span
              class="shrink-0 uppercase text-[10px] px-1.5 py-0.5 rounded"
              style="background-color: var(--sift-tint); color: var(--sift-ink);"
            >
              {event.collection}:{event.action}
            </span>
            <span class="min-w-0 break-words" style="color: var(--sift-muted);">
              {summarizeEvent(event)}
            </span>
          </div>
        {/each}
      {/if}
    {/if}
  </div>
</section>
