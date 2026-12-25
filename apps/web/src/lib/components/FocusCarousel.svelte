<script lang="ts">
import type { FeedbackValue, PostRecord } from "@sift/core";
import { onDestroy, onMount } from "svelte";
import FocusCard from "./FocusCard.svelte";
import PostDetailDrawer from "./PostDetailDrawer.svelte";
import { outboxStore } from "$lib/offline/outbox.svelte";

interface FocusEntry {
  post: PostRecord;
  category: string;
  reason: string;
}

interface Props {
  entries: FocusEntry[];
  timeZone?: string;
}

let { entries, timeZone }: Props = $props();

let overrides = $state<Record<string, PostRecord>>({});
let activeIndex = $state(0);
let drawerId = $state<string | null>(null);
let focusNoteOnOpen = $state(false);
let savingIds = $state<Record<string, boolean>>({});
let saveError = $state("");
let isDragging = $state(false);
let trackEl = $state<HTMLDivElement | null>(null);
let rootEl = $state<HTMLDivElement | null>(null);

let suppressClick = false;
let clickTimer: ReturnType<typeof setTimeout> | null = null;
let previousCount = -1;

let items = $derived(
  entries.map((entry) => {
    const updated = overrides[entry.post.id];
    return { ...entry, post: outboxStore.applyPostOverlay(updated ?? entry.post) };
  }),
);
let count = $derived(items.length);
let currentIndex = $derived(count === 0 ? 0 : Math.min(activeIndex, count - 1));
let drawerEntry = $derived(
  drawerId ? (items.find((entry) => entry.post.id === drawerId) ?? null) : null,
);

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

function slideStep(): number {
  const track = trackEl;
  if (!track) return 0;
  const slides = track.querySelectorAll<HTMLElement>(".slide");
  if (slides.length > 1) return slides[1].offsetLeft - slides[0].offsetLeft;
  return track.clientWidth;
}

function updateIndexFromScroll() {
  const track = trackEl;
  if (!track) return;
  const step = slideStep();
  if (!step) return;
  const next = Math.max(0, Math.min(count - 1, Math.round(track.scrollLeft / step)));
  if (next !== activeIndex) activeIndex = next;
}

function goTo(index: number, smooth = true) {
  const track = trackEl;
  if (!track || count === 0) return;
  const next = Math.max(0, Math.min(count - 1, index));
  activeIndex = next;
  track.scrollTo({ left: next * slideStep(), behavior: smooth ? "smooth" : "auto" });
}

let raf = 0;
function onScroll() {
  if (raf) return;
  raf = requestAnimationFrame(() => {
    raf = 0;
    updateIndexFromScroll();
  });
}

function onTrackKeydown(event: KeyboardEvent) {
  if (event.key === "ArrowLeft") {
    event.preventDefault();
    goTo(currentIndex - 1);
  } else if (event.key === "ArrowRight") {
    event.preventDefault();
    goTo(currentIndex + 1);
  } else if (event.key === "Home") {
    event.preventDefault();
    goTo(0);
  } else if (event.key === "End") {
    event.preventDefault();
    goTo(count - 1);
  }
}

let dragging = false;
let moved = false;
let startX = 0;
let startScroll = 0;

function onPointerMove(event: PointerEvent) {
  if (!dragging) return;
  const dx = event.clientX - startX;
  if (!moved && Math.abs(dx) > 6) {
    moved = true;
    isDragging = true;
  }
  if (moved) {
    event.preventDefault();
    const track = trackEl;
    if (track) track.scrollLeft = startScroll - dx;
  }
}

function finishDrag() {
  window.removeEventListener("pointermove", onPointerMove);
  window.removeEventListener("pointerup", finishDrag);
  window.removeEventListener("pointercancel", finishDrag);
  if (!dragging) return;
  dragging = false;
  isDragging = false;
  if (moved) {
    suppressClick = true;
    if (clickTimer !== null) clearTimeout(clickTimer);
    clickTimer = setTimeout(() => {
      clickTimer = null;
      suppressClick = false;
    }, 80);
    const track = trackEl;
    if (track) goTo(Math.round(track.scrollLeft / (slideStep() || 1)));
  }
}

function onTrackPointerDown(event: PointerEvent) {
  const track = trackEl;
  if (!track) return;
  if (event.pointerType === "touch" || event.button !== 0) return;
  const target = event.target as HTMLElement | null;
  if (target?.closest("button, a, input, textarea, select")) return;
  dragging = true;
  moved = false;
  startX = event.clientX;
  startScroll = track.scrollLeft;
  window.addEventListener("pointermove", onPointerMove, { passive: false });
  window.addEventListener("pointerup", finishDrag);
  window.addEventListener("pointercancel", finishDrag);
}

onDestroy(() => {
  if (typeof window !== "undefined") {
    window.removeEventListener("pointermove", onPointerMove);
    window.removeEventListener("pointerup", finishDrag);
    window.removeEventListener("pointercancel", finishDrag);
  }
  if (clickTimer !== null) {
    clearTimeout(clickTimer);
    clickTimer = null;
  }
});

async function patchPost(
  id: string,
  payload: { feedback?: FeedbackValue; user_note?: string | null; pinned?: boolean },
): Promise<boolean> {
  savingIds[id] = true;
  saveError = "";
  try {
    const result = await outboxStore.executeOrQueue({ kind: "post_patch", url: `/api/posts/${id}`, method: "PATCH", recordId: id, patch: payload });
    if (!result.ok) {
      saveError = result.error || "Could not save change.";
      return false;
    }
    if (!result.queued) overrides = { ...overrides, [id]: result.data as PostRecord };
    return true;
  } catch (err) {
    saveError = err instanceof Error ? err.message : "Network error.";
    return false;
  } finally {
    delete savingIds[id];
  }
}

function getPost(id: string): PostRecord | undefined {
  return items.find((entry) => entry.post.id === id)?.post;
}

function toggleFeedback(id: string, direction: "up" | "down") {
  const post = getPost(id);
  if (!post) return;
  const value: FeedbackValue = post.feedback === direction ? "none" : direction;
  void patchPost(id, { feedback: value });
}

function togglePin(id: string) {
  const post = getPost(id);
  if (!post) return;
  void patchPost(id, { pinned: !post.pinned });
}

async function saveNote(id: string, text: string): Promise<boolean> {
  const trimmed = text.trim();
  return patchPost(id, { user_note: trimmed.length > 0 ? trimmed : null });
}

function openDrawer(id: string, focusNote: boolean) {
  focusNoteOnOpen = focusNote;
  drawerId = id;
}

function closeDrawer() {
  drawerId = null;
}

function onDrawerFeedback(direction: "up" | "down") {
  if (drawerId) toggleFeedback(drawerId, direction);
}

function onDrawerPin() {
  if (drawerId) togglePin(drawerId);
}

function onDrawerSaveNote(text: string): Promise<boolean> {
  return drawerId ? saveNote(drawerId, text) : Promise.resolve(false);
}

$effect(() => {
  const nextCount = count;
  if (nextCount === previousCount) return;
  previousCount = nextCount;
  if (nextCount === 0) return;
  const safeIndex = Math.min(activeIndex, nextCount - 1);
  requestAnimationFrame(() => {
    const track = trackEl;
    if (!track) return;
    activeIndex = safeIndex;
    track.scrollTo({ left: safeIndex * slideStep(), behavior: "auto" });
  });
});

onMount(() => {
  const track = trackEl;
  const root = rootEl;
  if (!track) return;
  const align = () => {
    track.scrollTo({ left: currentIndex * slideStep(), behavior: "auto" });
  };
  align();
  requestAnimationFrame(align);

  const observer = new ResizeObserver(align);
  observer.observe(track);

  const captureClick = (event: MouseEvent) => {
    if (suppressClick) {
      event.preventDefault();
      event.stopPropagation();
    }
  };
  const handleKeydown = (event: Event) => onTrackKeydown(event as KeyboardEvent);
  const handlePointerDown = (event: Event) => onTrackPointerDown(event as PointerEvent);
  root?.addEventListener("click", captureClick, true);
  track.addEventListener("scroll", onScroll, { passive: true });
  track.addEventListener("keydown", handleKeydown);
  track.addEventListener("pointerdown", handlePointerDown);

  return () => {
    observer.disconnect();
    if (raf) cancelAnimationFrame(raf);
    root?.removeEventListener("click", captureClick, true);
    track.removeEventListener("scroll", onScroll);
    track.removeEventListener("keydown", handleKeydown);
    track.removeEventListener("pointerdown", handlePointerDown);
  };
});
</script>

<div class="focus-carousel" bind:this={rootEl}>
  <div class="section-head accent">
    <div class="head-left">
      <h2>Main Focus</h2>
      <span class="section-sub">Selected from today's harvest</span>
    </div>
    <div class="carousel-controls">
      <span class="counter" aria-live="polite">{pad(currentIndex + 1)} / {pad(count)}</span>
      <button
        type="button"
        class="nav-arrow"
        aria-label="Previous post"
        disabled={currentIndex <= 0}
        onclick={() => goTo(currentIndex - 1)}>←</button
      >
      <button
        type="button"
        class="nav-arrow"
        aria-label="Next post"
        disabled={currentIndex >= count - 1}
        onclick={() => goTo(currentIndex + 1)}>→</button
      >
    </div>
  </div>

  <div class="carousel">
    <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
    <div
      class="track {isDragging ? 'dragging' : ''}"
      bind:this={trackEl}
      tabindex="0"
      role="region"
      aria-roledescription="carousel"
      aria-label="Main Focus posts"
    >
      {#each items as entry, i (entry.post.id)}
        <div
          class="slide"
          role="group"
          aria-roledescription="slide"
          aria-label={`${i + 1} of ${count}`}
        >
          <FocusCard
            post={entry.post}
            category={entry.category}
            reason={entry.reason}
            {timeZone}
            saving={Boolean(savingIds[entry.post.id])}
            onFeedback={(direction) => toggleFeedback(entry.post.id, direction)}
            onPin={() => togglePin(entry.post.id)}
            onNote={() => openDrawer(entry.post.id, true)}
            onRead={() => openDrawer(entry.post.id, false)}
          />
        </div>
      {/each}
    </div>
  </div>

  <div class="progress" aria-hidden="true">
    <div class="progress-bar" style="--total: {count}; --i: {currentIndex}"></div>
  </div>

  {#if saveError}
    <p class="focus-error" role="alert">{saveError}</p>
  {/if}
</div>

{#if drawerEntry}
  {#key drawerEntry.post.id}
    <PostDetailDrawer
      post={drawerEntry.post}
      category={drawerEntry.category}
      reason={drawerEntry.reason}
      {timeZone}
      index={items.findIndex((entry) => entry.post.id === drawerEntry.post.id)}
      total={count}
      {focusNoteOnOpen}
      saving={Boolean(savingIds[drawerEntry.post.id])}
      onClose={closeDrawer}
      onFeedback={onDrawerFeedback}
      onPin={onDrawerPin}
      onSaveNote={onDrawerSaveNote}
    />
  {/key}
{/if}
