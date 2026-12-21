<script lang="ts">
import type { FeedMode, ScheduleWindow } from "@sift/core";
import WindowEditor from "$lib/components/WindowEditor.svelte";

interface Props {
  windows: ScheduleWindow[];
  feedMode: FeedMode;
  postCap: number;
  busy: boolean;
  onWindowsChange: (next: ScheduleWindow[]) => void;
  onFeedModeChange: (next: FeedMode) => void;
  onPostCapChange: (next: number) => void;
  onBack: () => void;
  onFinish: (runFirstSession: boolean) => void;
}

let {
  windows,
  feedMode,
  postCap,
  busy,
  onWindowsChange,
  onFeedModeChange,
  onPostCapChange,
  onBack,
  onFinish,
}: Props = $props();
</script>

<section class="space-y-6">
  <WindowEditor {windows} onchange={onWindowsChange} />

  <div class="flex flex-wrap gap-6 text-sm">
    <label class="block space-y-1">
      <span class="font-mono text-xs uppercase tracking-wider" style="color: var(--sift-muted);">Feed Mode</span>
      <select
        value={feedMode}
        onchange={(e) => onFeedModeChange((e.currentTarget as HTMLSelectElement).value as FeedMode)}
        class="sift-input rounded px-3 py-2 font-mono text-xs"
      >
        <option value="for_you">For You</option>
        <option value="both">For You + Following</option>
      </select>
    </label>
    <label class="block space-y-1">
      <span class="font-mono text-xs uppercase tracking-wider" style="color: var(--sift-muted);">Post Cap / Session</span>
      <input
        type="number"
        min="1"
        max="300"
        value={postCap}
        oninput={(e) => onPostCapChange(Number((e.currentTarget as HTMLInputElement).value))}
        class="sift-input rounded px-3 py-2 font-mono text-xs w-24"
      />
    </label>
  </div>

  <div class="flex flex-wrap items-center justify-between gap-3 border-t sift-rule pt-6">
    <button type="button" onclick={onBack} class="sift-btn-secondary rounded px-4 py-2 text-sm">
      ← Back
    </button>
    <div class="flex flex-wrap gap-3">
      <button
        type="button"
        disabled={busy}
        onclick={() => onFinish(false)}
        class="sift-btn-secondary rounded px-4 py-2 text-sm font-medium"
      >
        Finish & Wait for Schedule
      </button>
      <button
        type="button"
        disabled={busy}
        onclick={() => onFinish(true)}
        class="sift-btn-primary rounded px-5 py-2 text-sm font-medium"
      >
        Finish & Run First Session
      </button>
    </div>
  </div>
</section>
