<script lang="ts">
import type { CollectionColor, CollectionIconName } from "@sift/core";
import CollectionIcon from "./CollectionIcon.svelte";
import {
  COLLECTION_COLOR_LIST,
  COLLECTION_COLOR_META,
  COLLECTION_ICON_LIST,
  COLLECTION_ICON_LABELS,
} from "$lib/collections-meta";

interface Props {
  title: string;
  submitLabel: string;
  initial?: {
    name: string;
    description: string;
    color: CollectionColor;
    icon: CollectionIconName;
  };
  saving?: boolean;
  onCancel: () => void;
  onSubmit: (values: {
    name: string;
    description: string;
    color: CollectionColor;
    icon: CollectionIconName;
  }) => void | Promise<void>;
}

let {
  title,
  submitLabel,
  initial = { name: "", description: "", color: "blue", icon: "bookmark" },
  saving = false,
  onCancel,
  onSubmit,
}: Props = $props();

// svelte-ignore state_referenced_locally
let name = $state(initial.name);
// svelte-ignore state_referenced_locally
let description = $state(initial.description);
// svelte-ignore state_referenced_locally
let color = $state<CollectionColor>(initial.color);
// svelte-ignore state_referenced_locally
let icon = $state<CollectionIconName>(initial.icon);

function handleSubmit(event: SubmitEvent) {
  event.preventDefault();
  if (!name.trim() || saving) return;
  void onSubmit({
    name: name.trim(),
    description: description.trim(),
    color,
    icon,
  });
}

function handleKeydown(event: KeyboardEvent) {
  if (event.key === "Escape") onCancel();
}
</script>

<svelte:window onkeydown={handleKeydown} />

<button type="button" class="modal-backdrop" aria-label="Close modal" tabindex="-1" onclick={onCancel}></button>

<div class="modal-card" role="dialog" aria-modal="true" aria-label={title}>
  <div class="modal-head">
    <h2>{title}</h2>
    <button type="button" class="modal-close" aria-label="Close" onclick={onCancel}>✕</button>
  </div>

  <form class="modal-form" onsubmit={handleSubmit}>
    <label class="field">
      <span>Name</span>
      <input
        type="text"
        bind:value={name}
        maxlength="80"
        placeholder="e.g. Systems Design"
        required
      />
    </label>

    <label class="field">
      <span>Description <small>(optional)</small></span>
      <textarea
        bind:value={description}
        maxlength="1000"
        rows="2"
        placeholder="What belongs in this collection?"
      ></textarea>
    </label>

    <div class="field">
      <span>Color</span>
      <div class="swatch-row">
        {#each COLLECTION_COLOR_LIST as key}
          {@const meta = COLLECTION_COLOR_META[key]}
          <button
            type="button"
            class="swatch-btn {color === key ? 'is-selected' : ''}"
            title={meta.label}
            aria-label={meta.label}
            aria-pressed={color === key}
            style="--swatch: {meta.dot};"
            onclick={() => (color = key)}
          ></button>
        {/each}
      </div>
    </div>

    <div class="field">
      <span>Icon</span>
      <div class="icon-grid">
        {#each COLLECTION_ICON_LIST as key}
          {@const meta = COLLECTION_COLOR_META[color]}
          <button
            type="button"
            class="icon-btn {icon === key ? 'is-selected' : ''}"
            title={COLLECTION_ICON_LABELS[key]}
            aria-label={COLLECTION_ICON_LABELS[key]}
            aria-pressed={icon === key}
            style={icon === key ? `color: ${meta.dot}; background: ${meta.softBg}; border-color: ${meta.border};` : ""}
            onclick={() => (icon = key)}
          >
            <CollectionIcon name={key} size={16} />
          </button>
        {/each}
      </div>
    </div>

    <div class="modal-actions">
      <button type="button" class="btn-secondary" onclick={onCancel}>Cancel</button>
      <button type="submit" class="btn-primary" disabled={!name.trim() || saving}>
        {saving ? "Saving…" : submitLabel}
      </button>
    </div>
  </form>
</div>

<style>
  .modal-backdrop {
    position: fixed;
    inset: 0;
    z-index: 90;
    background: rgba(0, 0, 0, 0.45);
    border: none;
    padding: 0;
    cursor: default;
  }

  .modal-card {
    position: fixed;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    z-index: 91;
    width: min(440px, calc(100vw - 2rem));
    background: var(--sift-surface);
    border: 1px solid var(--sift-border);
    border-radius: 14px;
    padding: 1.25rem;
    box-shadow: 0 20px 50px rgba(0, 0, 0, 0.3);
  }

  .modal-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 1rem;
  }

  .modal-head h2 {
    margin: 0;
    font-size: 1.08rem;
  }

  .modal-close {
    border: none;
    background: transparent;
    color: var(--sift-muted);
    font-size: 1rem;
    cursor: pointer;
    padding: 0.2rem 0.4rem;
  }

  .modal-form {
    display: flex;
    flex-direction: column;
    gap: 0.9rem;
  }

  .field {
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
    font-size: 0.82rem;
    color: var(--sift-muted);
  }

  .field input,
  .field textarea {
    padding: 0.5rem 0.65rem;
    border-radius: 8px;
    border: 1px solid var(--sift-border);
    background: var(--sift-bg);
    color: var(--sift-text);
    font: inherit;
    font-size: 0.9rem;
  }

  .swatch-row {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }

  .swatch-btn {
    width: 26px;
    height: 26px;
    border-radius: 999px;
    border: 2px solid transparent;
    background: var(--swatch);
    cursor: pointer;
    padding: 0;
  }

  .swatch-btn.is-selected {
    outline: 2px solid var(--swatch);
    outline-offset: 2px;
  }

  .icon-grid {
    display: grid;
    grid-template-columns: repeat(6, 1fr);
    gap: 0.4rem;
  }

  .icon-btn {
    height: 36px;
    border-radius: 8px;
    border: 1px solid var(--sift-border);
    background: var(--sift-bg);
    color: var(--sift-muted);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
  }

  .modal-actions {
    display: flex;
    justify-content: flex-end;
    gap: 0.5rem;
    margin-top: 0.4rem;
  }

  .btn-secondary,
  .btn-primary {
    padding: 0.45rem 0.9rem;
    border-radius: 8px;
    font: inherit;
    font-size: 0.85rem;
    font-weight: 500;
    cursor: pointer;
  }

  .btn-secondary {
    border: 1px solid var(--sift-border);
    background: transparent;
    color: var(--sift-text);
  }

  .btn-primary {
    border: 1px solid var(--sift-accent);
    background: var(--sift-accent);
    color: #fff;
  }

  .btn-primary:disabled {
    opacity: 0.55;
    cursor: default;
  }
</style>
