<script lang="ts">
import type { ScheduleWindow } from "@sift/core";

interface Props {
  windows: ScheduleWindow[];
  onchange: (next: ScheduleWindow[]) => void;
}

let { windows, onchange }: Props = $props();

function updateWindow(index: number, patch: Partial<ScheduleWindow>) {
  const next = windows.map((w, i) => (i === index ? { ...w, ...patch } : w));
  onchange(next);
}

function removeWindow(index: number) {
  onchange(windows.filter((_, i) => i !== index));
}

function addWindow() {
  const id = `win_${crypto.randomUUID()}`;
  onchange([
    ...windows,
    {
      id,
      label: "Evening",
      start_time: "18:00",
      end_time: "19:30",
      jitter_minutes: 15,
      enabled: true,
    },
  ]);
}
</script>

<div class="space-y-3">
  {#each windows as win, i (win.id)}
    <div class="flex flex-wrap items-center gap-3 rounded border sift-rule p-3 sift-surface">
      <label class="flex items-center gap-2 shrink-0">
        <input
          type="checkbox"
          checked={win.enabled}
          onchange={(e) => updateWindow(i, { enabled: (e.currentTarget as HTMLInputElement).checked })}
          class="accent-[var(--sift-accent)]"
        />
        <span class="sr-only">Enable {win.label}</span>
      </label>

      <input
        type="text"
        aria-label="Window label"
        value={win.label}
        oninput={(e) => updateWindow(i, { label: (e.currentTarget as HTMLInputElement).value })}
        class="sift-input rounded px-2.5 py-1 text-sm w-32"
        placeholder="Label"
      />

      <div class="flex items-center gap-1.5 font-mono text-xs">
        <input
          type="time"
          aria-label={`Start time for ${win.label}`}
          value={win.start_time}
          oninput={(e) => updateWindow(i, { start_time: (e.currentTarget as HTMLInputElement).value })}
          class="sift-input rounded px-2 py-1"
        />
        <span style="color: var(--sift-muted);">–</span>
        <input
          type="time"
          aria-label={`End time for ${win.label}`}
          value={win.end_time}
          oninput={(e) => updateWindow(i, { end_time: (e.currentTarget as HTMLInputElement).value })}
          class="sift-input rounded px-2 py-1"
        />
      </div>

      <label class="flex items-center gap-1.5 font-mono text-xs" style="color: var(--sift-muted);">
        <span>±</span>
        <input
          type="number"
          min="0"
          max="120"
          value={win.jitter_minutes}
          oninput={(e) =>
            updateWindow(i, {
              jitter_minutes: Math.min(
                120,
                Math.max(0, Number((e.currentTarget as HTMLInputElement).value) || 0),
              ),
            })}
          class="sift-input rounded px-2 py-1 w-14 text-center"
        />
        <span>min</span>
      </label>

      <button
        type="button"
        onclick={() => removeWindow(i)}
        class="ml-auto font-mono text-xs underline underline-offset-2"
        style="color: var(--sift-muted);"
      >
        Remove
      </button>
    </div>
  {/each}

  <button type="button" onclick={addWindow} class="sift-btn-secondary rounded px-3 py-1.5 text-xs font-mono">
    + Add window
  </button>
</div>
