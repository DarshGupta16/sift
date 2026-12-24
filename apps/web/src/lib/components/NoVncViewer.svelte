<script lang="ts">
import { onDestroy, onMount } from "svelte";

interface Props {
  viewOnly?: boolean;
  heightClass?: string;
}

let { viewOnly = true, heightClass = "h-[540px]" }: Props = $props();

let container = $state<HTMLDivElement | null>(null);
let status = $state<"connecting" | "connected" | "disconnected" | "error">("connecting");
let errorMsg = $state("");
let rfb: { viewOnly: boolean; scaleViewport: boolean; disconnect: () => void } | null = null;
let destroyed = false;
let connectToken = 0;

async function connect() {
  if (!container || destroyed) return;
  const token = ++connectToken;
  disconnect();
  status = "connecting";
  errorMsg = "";

  try {
    const mod = await import("@novnc/novnc");
    if (destroyed || token !== connectToken || !container) return;
    const RFB = mod.default;
    const protocol = window.location.protocol === "https:" ? "wss" : "ws";
    const wsUrl = `${protocol}://${window.location.host}/api/novnc/ws`;

    const instance = new RFB(container, wsUrl, {
      credentials: { password: "" },
    });
    instance.viewOnly = viewOnly;
    instance.scaleViewport = true;
    instance.resizeSession = false;

    instance.addEventListener("connect", () => {
      if (destroyed || token !== connectToken) return;
      status = "connected";
    });
    instance.addEventListener("disconnect", (e: Event) => {
      if (destroyed || token !== connectToken) return;
      const detail = (e as CustomEvent<{ clean?: boolean }>).detail;
      status = detail?.clean ? "disconnected" : "error";
      if (!detail?.clean && !errorMsg) {
        errorMsg = "Stream disconnected. Confirm the harvester worker is running.";
      }
    });

    rfb = instance;
  } catch (err) {
    if (destroyed || token !== connectToken) return;
    status = "error";
    errorMsg = err instanceof Error ? err.message : "Failed to initialize noVNC viewer.";
  }
}

function disconnect() {
  if (rfb) {
    try {
      rfb.disconnect();
    } catch {
      // Ignore teardown errors.
    }
    rfb = null;
  }
}

$effect(() => {
  if (rfb) {
    rfb.viewOnly = viewOnly;
  }
});

onMount(() => {
  void connect();
});

onDestroy(() => {
  destroyed = true;
  connectToken += 1;
  disconnect();
});
</script>

<div class="rounded border sift-rule overflow-hidden" style="background-color: #12110f;">
  <div class="flex items-center justify-between px-3.5 py-2 border-b sift-rule text-xs" style="background-color: var(--sift-surface);">
    <div class="flex items-center gap-2 font-mono">
      <span
        class="h-2 w-2 rounded-full"
        style="background-color: {status === 'connected' ? 'var(--sift-green)' : status === 'connecting' ? 'var(--sift-amber)' : 'var(--sift-accent)'};"
      ></span>
      <span class="uppercase tracking-wider">{status}</span>
      <span class="px-1.5 py-0.5 rounded sift-tint text-[10px] uppercase tracking-wider" style="color: var(--sift-muted);">
        {viewOnly ? "View Only" : "Interactive"}
      </span>
    </div>
    <button type="button" onclick={() => void connect()} disabled={status === "connecting"} class="sift-btn-secondary rounded px-2 py-0.5 font-mono text-[11px]">
      Reconnect
    </button>
  </div>

  <div class="relative w-full {heightClass}">
    <div bind:this={container} class="h-full w-full"></div>
    {#if status !== "connected"}
      <div class="absolute inset-0 flex flex-col items-center justify-center p-6 text-center pointer-events-none" style="color: #ece7dd;">
        <p class="font-serif text-lg mb-1">
          {#if status === "connecting"}
            Connecting to embedded Chromium…
          {:else if status === "error"}
            Browser stream unavailable
          {:else}
            Disconnected
          {/if}
        </p>
        {#if errorMsg}
          <p class="font-mono text-xs opacity-75 max-w-md">{errorMsg}</p>
        {/if}
      </div>
    {/if}
  </div>
</div>
