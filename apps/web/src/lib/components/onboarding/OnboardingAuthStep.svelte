<script lang="ts">
import NoVncViewer from "$lib/components/NoVncViewer.svelte";

interface Props {
  busy: boolean;
  onOpenLogin: () => void;
  onVerifyLogin: () => void;
  onBack: () => void;
  onNext: () => void;
}

let { busy, onOpenLogin, onVerifyLogin, onBack, onNext }: Props = $props();
</script>

<section class="space-y-5">
  <div class="flex flex-wrap items-center justify-between gap-3">
    <p class="text-sm max-w-xl" style="color: var(--sift-muted);">
      Log into <code>x.com</code> directly inside the embedded browser below. Your session stays inside your self-hosted Docker volume.
    </p>
    <div class="flex gap-2">
      <button
        type="button"
        disabled={busy}
        onclick={onOpenLogin}
        class="sift-btn-secondary rounded px-3.5 py-1.5 text-xs font-mono"
      >
        Open X Login
      </button>
      <button
        type="button"
        disabled={busy}
        onclick={onVerifyLogin}
        class="sift-btn-primary rounded px-3.5 py-1.5 text-xs font-mono"
      >
        Verify Login
      </button>
    </div>
  </div>

  <NoVncViewer viewOnly={false} heightClass="h-[480px]" />

  <div class="flex justify-between">
    <button type="button" onclick={onBack} class="sift-btn-secondary rounded px-4 py-2 text-sm">
      ← Back
    </button>
    <button type="button" onclick={onNext} class="sift-btn-primary rounded px-5 py-2 text-sm font-medium">
      Continue to Taste Profile →
    </button>
  </div>
</section>
