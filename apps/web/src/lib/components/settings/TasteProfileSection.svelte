<script lang="ts">
import { networkStore } from "$lib/stores/network.svelte";
import type { TasteProfileRecord } from "@sift/core";
import { formatShortDate } from "$lib/format";

interface Props {
  activeProfile: TasteProfileRecord | null;
  profileHistory: TasteProfileRecord[];
  timezone: string;
  onUpdated: () => Promise<void>;
}

let { activeProfile, profileHistory, timezone, onUpdated }: Props = $props();

let humanSummary = $state("");
let scoutInstructions = $state("");
let profileMsg = $state("");
let profileBusy = $state(false);
let lastProfileId = $state("");

$effect(() => {
  const nextId = activeProfile?.id ?? "";
  if (nextId !== lastProfileId) {
    lastProfileId = nextId;
    humanSummary = activeProfile?.human_summary ?? "";
    scoutInstructions = activeProfile?.telegraphic_instructions ?? "";
  }
});

async function saveProfile() {
  if (!networkStore.requireOnline("update your taste profile")) return;
  profileBusy = true;
  profileMsg = "";
  try {
    const res = await fetch("/api/profile", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        human_summary: humanSummary,
        telegraphic_instructions: scoutInstructions,
        audit_diff_note: "Edited in Settings",
      }),
    });
    if (res.ok) {
      profileMsg = "Saved new active taste profile version.";
      await onUpdated();
    } else {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      profileMsg = body.error || "Failed to save profile.";
    }
  } catch (err) {
    profileMsg = err instanceof Error ? err.message : "Network error.";
  } finally {
    profileBusy = false;
  }
}

async function recompile(mode: "incremental" | "full") {
  if (!networkStore.requireOnline("update your taste profile")) return;
  profileBusy = true;
  profileMsg = "";
  try {
    const res = await fetch("/api/profile/recompile", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode }),
    });
    const body = (await res.json().catch(() => ({}))) as {
      skipped?: boolean;
      reason?: string;
      error?: string;
    };
    if (!res.ok) {
      profileMsg = body.error || `Failed to run ${mode} recompile.`;
    } else if (body.skipped) {
      profileMsg = body.reason || "Audit Gate skipped compilation (no new preferences).";
    } else {
      profileMsg =
        mode === "full"
          ? "Full bootstrap scrape started in the Browser tab."
          : "Incremental profile patch compiled.";
    }
    await onUpdated();
  } catch (err) {
    profileMsg = err instanceof Error ? err.message : "Network error.";
  } finally {
    profileBusy = false;
  }
}
</script>

<section class="space-y-4">
  <div class="flex flex-wrap items-baseline justify-between gap-2 border-b sift-rule pb-2">
    <div class="flex flex-wrap items-baseline gap-3">
      <h2 class="font-serif text-2xl font-medium">Taste Profile</h2>
      <a href="/audits" class="font-mono text-xs underline underline-offset-2" style="color: var(--sift-muted);">
        View audit queue & batch status ->
      </a>
    </div>
    <div class="flex gap-2">
      <button
        type="button"
        disabled={profileBusy}
        onclick={() => void recompile("incremental")}
        class="sift-btn-secondary rounded px-3 py-1 text-xs font-mono"
        title="Runs a synchronous Audit Gate + patch immediately (bypasses OpenAI Batch API)"
      >
        Incremental Recompile
      </button>
      <button
        type="button"
        disabled={profileBusy}
        onclick={() => void recompile("full")}
        class="sift-btn-secondary rounded px-3 py-1 text-xs font-mono"
      >
        Full Bootstrap
      </button>
    </div>
  </div>

  <div class="space-y-4">
    <label class="block space-y-1">
      <span class="font-mono text-xs uppercase tracking-wider" style="color: var(--sift-muted);">
        Human Summary (v{activeProfile?.version ?? 0})
      </span>
      <textarea
        bind:value={humanSummary}
        rows={3}
        class="sift-input w-full rounded px-3 py-2 text-sm"
      ></textarea>
    </label>

    <label class="block space-y-1">
      <span class="font-mono text-xs uppercase tracking-wider" style="color: var(--sift-muted);">
        Scout Instructions (CNL / E-Prime)
      </span>
      <textarea
        bind:value={scoutInstructions}
        rows={6}
        class="sift-input w-full rounded px-3 py-2 text-xs font-mono"
      ></textarea>
    </label>

    <div class="flex items-center justify-between gap-3">
      <span class="text-xs" style="color: var(--sift-muted);">{profileMsg}</span>
      <button
        type="button"
        disabled={profileBusy}
        onclick={saveProfile}
        class="sift-btn-primary rounded px-4 py-1.5 text-sm font-medium"
      >
        Save New Version
      </button>
    </div>

    {#if profileHistory.length > 1}
      <details class="rounded border sift-rule p-3 text-xs">
        <summary class="cursor-pointer font-mono" style="color: var(--sift-muted);">
          Version history ({profileHistory.length})
        </summary>
        <ul class="mt-3 divide-y sift-rule">
          {#each profileHistory as p (p.id)}
            <li class="py-2 flex flex-wrap justify-between gap-2">
              <span>
                <strong>v{p.version}</strong> ({p.compile_mode}) — {p.audit_diff_note || "—"}
              </span>
              <span class="font-mono" style="color: var(--sift-muted);">
                {formatShortDate(p.created, timezone)}
              </span>
            </li>
          {/each}
        </ul>
      </details>
    {/if}
  </div>
</section>
