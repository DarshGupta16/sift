<script lang="ts">
import { toastStore } from "$lib/stores/toast.svelte";
</script>
<div class="toast-stack" aria-live="polite" aria-relevant="additions">
  {#each toastStore.items as item (item.id)}
    <div class="toast" role="status" data-tone={item.tone}>
      <span>{item.message}</span>
      <button type="button" aria-label="Dismiss notification" onclick={() => toastStore.dismiss(item.id)}>×</button>
    </div>
  {/each}
</div>
<style>
.toast-stack{position:fixed;z-index:100;right:1rem;bottom:1rem;display:grid;gap:.5rem;max-width:min(26rem,calc(100vw - 2rem))}
.toast{display:flex;align-items:center;gap:1rem;justify-content:space-between;padding:.8rem 1rem;border:1px solid var(--sift-hairline);border-radius:.5rem;background:var(--sift-surface);color:var(--sift-ink);box-shadow:0 8px 30px #0002;font-size:.875rem}
.toast[data-tone="offline"]{border-left:3px solid var(--sift-amber)}.toast[data-tone="error"]{border-left:3px solid var(--sift-accent)}.toast[data-tone="success"]{border-left:3px solid var(--sift-green)}
button{font-size:1.2rem;color:var(--sift-muted)}
</style>
