<script lang="ts">
import "../app.css";
import { onMount } from "svelte";
import { invalidateAll, preloadCode, preloadData } from "$app/navigation";
import { page } from "$app/state";
import AuthBanner from "$lib/components/AuthBanner.svelte";
import DriftBanner from "$lib/components/DriftBanner.svelte";
import Nav from "$lib/components/Nav.svelte";
import ToastHost from "$lib/components/ToastHost.svelte";
import { collectionsStore } from "$lib/stores/collections.svelte";
import { liveStore } from "$lib/stores/live.svelte";
import { networkStore, sendSwInvalidate } from "$lib/stores/network.svelte";
import { outboxStore } from "$lib/offline/outbox.svelte";

let { data, children } = $props();

$effect(() => {
  collectionsStore.hydrate(data.collections ?? [], data.postCollectionMap ?? {});
});

let hasPrefetched = false;

function scheduleHomepagePrefetch() {
  if (hasPrefetched || !navigator.onLine || page.url.pathname !== "/") return;
  hasPrefetched = true;
  const routes = [
    "/feed",
    "/collections",
    "/watchlist",
    "/audits",
    "/analytics",
    "/settings",
    ...(data.collections ?? []).slice(0, 12).map((col) => `/collections/${col.id}`),
  ];
  const run = async () => {
    for (const route of routes) {
      if (!navigator.onLine) break;
      try {
        await preloadCode(route);
        await preloadData(route);
      } catch {
        // Best-effort warmup; ignore transient failures.
      }
    }
  };
  if (typeof window.requestIdleCallback === "function") {
    window.requestIdleCallback(() => void run(), { timeout: 2000 });
  } else {
    setTimeout(() => void run(), 1200);
  }
}

onMount(() => {
  const cleanupNetwork = networkStore.init();
  void outboxStore.init().then(() => { if (navigator.onLine) void outboxStore.flush(() => invalidateAll()); });
  const online = () => void outboxStore.flush(() => invalidateAll());
  window.addEventListener("online", online);
  const disconnect = liveStore.connect();
  scheduleHomepagePrefetch();
  return () => {
    if (invalidateTimer) {
      clearTimeout(invalidateTimer);
      invalidateTimer = null;
    }
    disconnect();
    cleanupNetwork();
    window.removeEventListener("online", online);
  };
});

let lastRevision = 0;
let invalidateTimer: ReturnType<typeof setTimeout> | null = null;

function shouldInvalidateForEvent(collection: string, pathname: string): boolean {
  if (collection === "settings") {
    return true;
  }
  if (pathname.startsWith("/onboarding")) {
    return collection === "sessions";
  }
  if (pathname.startsWith("/settings")) {
    return collection === "sessions" || collection === "taste_profile" || collection === "parser_mappings";
  }
  if (pathname.startsWith("/audits")) {
    return collection === "sessions" || collection === "audit_runs" || collection === "posts";
  }
  if (pathname.startsWith("/analytics")) {
    return collection === "sessions" || collection === "usage_logs";
  }
  if (pathname.startsWith("/watchlist")) {
    return collection === "sessions" || collection === "watchlist_rules" || collection === "posts";
  }
  if (pathname.startsWith("/feed")) {
    return (
      collection === "sessions" ||
      collection === "posts" ||
      collection === "collections" ||
      collection === "collection_items"
    );
  }
  if (pathname.startsWith("/collections")) {
    return (
      collection === "sessions" ||
      collection === "posts" ||
      collection === "collections" ||
      collection === "collection_items"
    );
  }
  if (pathname.startsWith("/browser")) {
    return collection === "sessions";
  }
  return collection === "sessions" || collection === "briefs" || collection === "posts";
}

$effect(() => {
  const rev = liveStore.revision;
  const event = liveStore.lastEvent;
  if (rev > lastRevision) {
    lastRevision = rev;
    if (event && shouldInvalidateForEvent(event.collection, page.url.pathname)) {
      if (invalidateTimer) clearTimeout(invalidateTimer);
      invalidateTimer = setTimeout(() => {
        invalidateTimer = null;
        sendSwInvalidate([page.url.pathname]);
        void invalidateAll();
      }, 250);
    }
  }
});

let isOnboarding = $derived(page.url.pathname.startsWith("/onboarding"));
let currentPageTitle = $derived(
  page.url.pathname.startsWith("/onboarding")
    ? "First-Run Setup"
    : page.url.pathname.startsWith("/watchlist")
      ? "Watchlist"
      : page.url.pathname.startsWith("/settings")
        ? "Settings"
        : page.url.pathname.startsWith("/analytics")
          ? "Usage & Cost"
          : page.url.pathname.startsWith("/feed")
            ? "Feed"
            : page.url.pathname.startsWith("/browser")
              ? "Browser"
              : page.url.pathname.startsWith("/audits")
                ? "Audits"
                : "Today's Edition"
);
</script>

<svelte:head>
  <title>{currentPageTitle} — Sift</title>
</svelte:head>

<div class="min-h-screen flex flex-col">
  {#if !isOnboarding}
    <Nav
      isRunning={Boolean(data.runningSession)}
      liveConnected={liveStore.connected}
      isOnline={networkStore.online}
      pendingOps={outboxStore.pendingCount}
    />
    <AuthBanner show={data.settings?.x_auth_status === "auth_required"} />
    <DriftBanner
      show={Boolean(data.latestSession?.drift_alert)}
      message={data.latestSession?.error_message ?? ""}
    />
  {/if}

  <main class="flex-1">
    {#if !data.pbReady && !isOnboarding}
      <div class="mx-auto max-w-3xl px-5 py-16 text-center space-y-3">
        <h1 class="font-serif text-3xl font-medium">Database unreachable</h1>
        <p class="text-sm" style="color: var(--sift-muted);">
          Sift could not connect to PocketBase. Confirm the <code>pocketbase</code> container is running and healthy.
        </p>
      </div>
    {:else}
      {@render children()}
    {/if}
  </main>
  <ToastHost />
</div>
