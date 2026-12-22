<script lang="ts">
import type { MaskedCredentialsStatus } from "@sift/core";
import ApiCredentialsForm from "$lib/components/ApiCredentialsForm.svelte";

interface Props {
  pbOk: boolean;
  workerOk: boolean;
  novncReady: boolean;
  timezone: string;
  credentials: MaskedCredentialsStatus | null;
  hasEncryptionKey: boolean;
  onTimezoneChange: (value: string) => void;
  onCredentialsSaved: () => void;
  onNext: () => void;
}

let {
  pbOk,
  workerOk,
  novncReady,
  timezone,
  credentials,
  hasEncryptionKey,
  onTimezoneChange,
  onCredentialsSaved,
  onNext,
}: Props = $props();
</script>

<section class="space-y-6">
  <div class="flex flex-wrap gap-3 font-mono text-xs">
    <span
      class="px-2.5 py-1 rounded border"
      style="border-color: {pbOk ? 'var(--sift-green)' : 'var(--sift-accent)'}; color: {pbOk ? 'var(--sift-green)' : 'var(--sift-accent)'};"
    >
      PocketBase: {pbOk ? "OK" : "Down"}
    </span>
    <span
      class="px-2.5 py-1 rounded border"
      style="border-color: {workerOk ? 'var(--sift-green)' : 'var(--sift-accent)'}; color: {workerOk ? 'var(--sift-green)' : 'var(--sift-accent)'};"
    >
      Worker: {workerOk ? "OK" : "Down"}
    </span>
    <span
      class="px-2.5 py-1 rounded border"
      style="border-color: {novncReady ? 'var(--sift-green)' : 'var(--sift-amber)'}; color: {novncReady ? 'var(--sift-green)' : 'var(--sift-amber)'};"
    >
      Chromium / noVNC: {novncReady ? "Ready" : "Pending"}
    </span>
  </div>

  <label class="block max-w-xs space-y-1">
    <span class="font-mono text-xs uppercase tracking-wider" style="color: var(--sift-muted);">
      Timezone (governs schedule & brief date)
    </span>
    <input
      type="text"
      value={timezone}
      oninput={(e) => onTimezoneChange((e.currentTarget as HTMLInputElement).value)}
      class="sift-input w-full rounded px-3 py-2 font-mono text-xs"
    />
  </label>

  <div class="sift-surface rounded p-6">
    {#if credentials}
      <ApiCredentialsForm
        {credentials}
        {hasEncryptionKey}
        onSaved={onCredentialsSaved}
      />
    {:else}
      <p class="font-mono text-xs text-[var(--sift-bad)]">
        PocketBase is currently unreachable. Start the database and refresh to configure API credentials.
      </p>
    {/if}
  </div>

  <div class="flex justify-end">
    <button
      type="button"
      onclick={onNext}
      class="sift-btn-primary rounded px-5 py-2 text-sm font-medium"
    >
      Continue to X Login →
    </button>
  </div>
</section>
