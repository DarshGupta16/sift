<script lang="ts">
import type { MaskedCredentialsStatus } from "@sift/core";
import { networkStore } from "$lib/stores/network.svelte";

interface TestResult {
  ok: boolean;
  message?: string;
  model?: string;
}

interface Props {
  credentials: MaskedCredentialsStatus;
  hasEncryptionKey?: boolean;
  onSaved?: () => void;
  submitLabel?: string;
}

let {
  credentials,
  hasEncryptionKey = true,
  onSaved,
  submitLabel = "Save & Test Connections",
}: Props = $props();

let typesafeApiKey = $state("");
let jevModel = $state("");
let llmBaseUrl = $state("");
let llmApiKey = $state("");
let llmStrongModel = $state("");
let llmAuditModel = $state("");
let llmStrongReasoningEffort = $state("");
let llmAuditReasoningEffort = $state("");
let showAuditOverride = $state(false);
let llmAuditBaseUrl = $state("");
let llmAuditApiKey = $state("");

const reasoningEffortOptions = [
  { value: "", label: "Provider default" },
  { value: "none", label: "none (fastest / no reasoning)" },
  { value: "minimal", label: "minimal" },
  { value: "low", label: "low" },
  { value: "medium", label: "medium" },
  { value: "high", label: "high" },
  { value: "xhigh", label: "xhigh" },
  { value: "max", label: "max" },
];

let busy = $state(false);
let errorMsg = $state("");
let saveMsg = $state("");
let testResults = $state<{
  jev?: TestResult;
  llm_strong?: TestResult;
  llm_audit?: TestResult;
} | null>(null);

let initialized = false;
$effect(() => {
  if (initialized) return;
  initialized = true;
  jevModel = credentials.jev_model;
  llmBaseUrl = credentials.llm_base_url;
  llmStrongModel = credentials.llm_strong_model;
  llmAuditModel = credentials.llm_audit_model;
  llmStrongReasoningEffort = credentials.llm_strong_reasoning_effort ?? "";
  llmAuditReasoningEffort = credentials.llm_audit_reasoning_effort ?? "";
  llmAuditBaseUrl = credentials.llm_audit_base_url;
  if (credentials.llm_audit_base_url || credentials.llm_audit_api_key.configured) {
    showAuditOverride = true;
  }
});

async function saveAndTest(e: SubmitEvent) {
  e.preventDefault();
  if (!networkStore.requireOnline("save or test API credentials")) return;
  busy = true;
  errorMsg = "";
  saveMsg = "";
  testResults = null;

  try {
    const saveRes = await fetch("/api/onboarding/credentials", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        typesafe_api_key: typesafeApiKey || undefined,
        jev_model: jevModel.trim(),
        llm_base_url: llmBaseUrl.trim(),
        llm_api_key: llmApiKey || undefined,
        llm_strong_model: llmStrongModel.trim(),
        llm_audit_model: llmAuditModel.trim(),
        llm_strong_reasoning_effort: llmStrongReasoningEffort,
        llm_audit_reasoning_effort: llmAuditReasoningEffort,
        llm_audit_base_url: showAuditOverride ? llmAuditBaseUrl.trim() : "",
        llm_audit_api_key: showAuditOverride && llmAuditApiKey ? llmAuditApiKey : undefined,
      }),
    });

    const saveData = (await saveRes.json().catch(() => ({}))) as { ok?: boolean; error?: string };
    if (!saveRes.ok) {
      errorMsg = saveData.error || "Failed to save credentials.";
      return;
    }

    typesafeApiKey = "";
    llmApiKey = "";
    llmAuditApiKey = "";
    saveMsg = "Credentials encrypted and saved.";

    const testRes = await fetch("/api/onboarding/test-connections", {
      method: "POST",
    });
    const testData = (await testRes.json().catch(() => ({}))) as {
      jev?: TestResult;
      llm_strong?: TestResult;
      llm_audit?: TestResult;
      error?: string;
    };

    if (!testRes.ok) {
      errorMsg = testData.error || "Connection test request failed.";
    } else {
      testResults = {
        jev: testData.jev,
        llm_strong: testData.llm_strong,
        llm_audit: testData.llm_audit,
      };
    }

    onSaved?.();
  } catch (err) {
    errorMsg = err instanceof Error ? err.message : "Network error while saving credentials.";
  } finally {
    busy = false;
  }
}
</script>

<form onsubmit={saveAndTest} class="space-y-6">
  {#if !hasEncryptionKey}
    <div
      class="rounded border px-4 py-3 text-sm"
      style="background-color: var(--sift-amber-soft); border-color: var(--sift-amber); color: var(--sift-amber);"
    >
      <strong>SIFT_ENCRYPTION_KEY is not set in <code>.env</code>.</strong>
      Add a 32-byte key to encrypt provider API keys inside PocketBase, or configure keys via environment variables.
    </div>
  {/if}

  <fieldset class="space-y-3 border-b sift-rule pb-6">
    <legend class="font-serif text-lg font-medium mb-1">TypeSafe AI Jev (Scoring)</legend>
    <div class="grid gap-4 sm:grid-cols-2">
      <label class="block space-y-1">
        <span class="text-xs font-mono uppercase tracking-wider" style="color: var(--sift-muted);">
          Jev API Key
          {#if credentials.typesafe_api_key.configured}
            · {credentials.typesafe_api_key.preview} ({credentials.typesafe_api_key.source})
          {/if}
        </span>
        <input
          type="password"
          bind:value={typesafeApiKey}
          placeholder={credentials.typesafe_api_key.configured ? "Leave blank to keep saved key" : "ts-..."}
          class="sift-input w-full rounded px-3 py-2 text-sm font-mono"
        />
      </label>

      <label class="block space-y-1">
        <span class="text-xs font-mono uppercase tracking-wider" style="color: var(--sift-muted);">
          Jev Model
        </span>
        <input
          type="text"
          bind:value={jevModel}
          required
          class="sift-input w-full rounded px-3 py-2 text-sm font-mono"
        />
      </label>
    </div>
  </fieldset>

  <fieldset class="space-y-4">
    <legend class="font-serif text-lg font-medium mb-1">LLM Provider (Dual-Slot)</legend>
    <div class="grid gap-4 sm:grid-cols-2">
      <label class="block space-y-1">
        <span class="text-xs font-mono uppercase tracking-wider" style="color: var(--sift-muted);">
          Primary Base URL
        </span>
        <input
          type="url"
          bind:value={llmBaseUrl}
          required
          placeholder="https://api.openai.com/v1"
          class="sift-input w-full rounded px-3 py-2 text-sm font-mono"
        />
      </label>

      <label class="block space-y-1">
        <span class="text-xs font-mono uppercase tracking-wider" style="color: var(--sift-muted);">
          Primary API Key
          {#if credentials.llm_api_key.configured}
            · {credentials.llm_api_key.preview} ({credentials.llm_api_key.source})
          {/if}
        </span>
        <input
          type="password"
          bind:value={llmApiKey}
          placeholder={credentials.llm_api_key.configured ? "Leave blank to keep saved key" : "sk-..."}
          class="sift-input w-full rounded px-3 py-2 text-sm font-mono"
        />
      </label>

      <label class="block space-y-1">
        <span class="text-xs font-mono uppercase tracking-wider" style="color: var(--sift-muted);">
          Strong Model Slot
        </span>
        <input
          type="text"
          bind:value={llmStrongModel}
          required
          placeholder="gpt-6-luna"
          class="sift-input w-full rounded px-3 py-2 text-sm font-mono"
        />
      </label>

      <label class="block space-y-1">
        <span class="text-xs font-mono uppercase tracking-wider" style="color: var(--sift-muted);">
          Audit Model Slot (fast / low-cost)
        </span>
        <input
          type="text"
          bind:value={llmAuditModel}
          required
          placeholder="gpt-6-luna"
          class="sift-input w-full rounded px-3 py-2 text-sm font-mono"
        />
      </label>

      <label class="block space-y-1">
        <span class="text-xs font-mono uppercase tracking-wider" style="color: var(--sift-muted);">
          Strong Reasoning Effort
        </span>
        <select
          bind:value={llmStrongReasoningEffort}
          class="sift-input w-full rounded px-3 py-2 text-sm font-mono"
        >
          {#each reasoningEffortOptions as opt}
            <option value={opt.value}>{opt.label}</option>
          {/each}
        </select>
      </label>

      <label class="block space-y-1">
        <span class="text-xs font-mono uppercase tracking-wider" style="color: var(--sift-muted);">
          Audit Reasoning Effort
        </span>
        <select
          bind:value={llmAuditReasoningEffort}
          class="sift-input w-full rounded px-3 py-2 text-sm font-mono"
        >
          {#each reasoningEffortOptions as opt}
            <option value={opt.value}>{opt.label}</option>
          {/each}
        </select>
      </label>
    </div>

    <div>
      <button
        type="button"
        onclick={() => (showAuditOverride = !showAuditOverride)}
        class="font-mono text-xs underline underline-offset-2"
        style="color: var(--sift-muted);"
      >
        {showAuditOverride ? "Hide separate audit endpoint" : "Use separate endpoint for audit model"}
      </button>

      {#if showAuditOverride}
        <div class="mt-3 grid gap-4 sm:grid-cols-2 rounded border sift-rule p-4 sift-tint">
          <label class="block space-y-1">
            <span class="text-xs font-mono uppercase tracking-wider" style="color: var(--sift-muted);">
              Audit Base URL (optional)
            </span>
            <input
              type="url"
              bind:value={llmAuditBaseUrl}
              placeholder="Defaults to primary base URL"
              class="sift-input w-full rounded px-3 py-2 text-sm font-mono"
            />
          </label>

          <label class="block space-y-1">
            <span class="text-xs font-mono uppercase tracking-wider" style="color: var(--sift-muted);">
              Audit API Key (optional)
              {#if credentials.llm_audit_api_key.configured}
                · {credentials.llm_audit_api_key.preview}
              {/if}
            </span>
            <input
              type="password"
              bind:value={llmAuditApiKey}
              placeholder="Defaults to primary API key"
              class="sift-input w-full rounded px-3 py-2 text-sm font-mono"
            />
          </label>
        </div>
      {/if}
    </div>
  </fieldset>

  {#if errorMsg}
    <p class="text-sm rounded border px-3 py-2" style="color: var(--sift-accent); border-color: var(--sift-accent); background-color: var(--sift-accent-soft);">
      {errorMsg}
    </p>
  {/if}

  {#if saveMsg && !errorMsg}
    <p class="text-sm" style="color: var(--sift-green);">{saveMsg}</p>
  {/if}

  {#if testResults}
    <div class="grid gap-2 sm:grid-cols-3 text-xs font-mono">
      {#each [
        { label: "Jev", data: testResults.jev },
        { label: "Strong LLM", data: testResults.llm_strong },
        { label: "Audit LLM", data: testResults.llm_audit },
      ] as slot}
        <div
          class="rounded border px-3 py-2"
          style="border-color: {slot.data?.ok ? 'var(--sift-green)' : 'var(--sift-accent)'}; background-color: {slot.data?.ok ? 'var(--sift-green-soft)' : 'var(--sift-accent-soft)'}; color: {slot.data?.ok ? 'var(--sift-green)' : 'var(--sift-accent)'};"
        >
          <div class="uppercase tracking-wider font-medium">
            {slot.label}: {slot.data?.ok ? "OK" : "Failed"}
          </div>
          {#if slot.data?.message}
            <div class="mt-0.5 opacity-90 break-words">{slot.data.message}</div>
          {/if}
        </div>
      {/each}
    </div>
  {/if}

  <div class="flex items-center justify-end gap-3 pt-1">
    <button
      type="submit"
      disabled={busy}
      class="sift-btn-primary rounded px-4 py-2 text-sm font-medium"
    >
      {busy ? "Testing…" : submitLabel}
    </button>
  </div>
</form>
