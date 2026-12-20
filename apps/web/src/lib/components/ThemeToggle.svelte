<script lang="ts">
import { onMount } from "svelte";

let theme = $state<"light" | "dark">("light");

onMount(() => {
  const current = document.documentElement.getAttribute("data-theme");
  theme = current === "dark" ? "dark" : "light";
});

function toggleTheme() {
  const next = theme === "dark" ? "light" : "dark";
  theme = next;
  document.documentElement.setAttribute("data-theme", next);
  try {
    localStorage.setItem("sift-theme", next);
  } catch {
    // Ignore storage failures in restricted browsing modes.
  }
}
</script>

<button
  type="button"
  onclick={toggleTheme}
  aria-label={theme === "dark" ? "Switch to Warm Paper light theme" : "Switch to Deep Ink dark theme"}
  title={theme === "dark" ? "Warm Paper (light)" : "Deep Ink (dark)"}
  class="sift-btn-secondary inline-flex h-8 w-8 items-center justify-center rounded-full"
>
  {#if theme === "dark"}
    <svg viewBox="0 0 24 24" class="h-4 w-4" fill="none" stroke="currentColor" stroke-width="1.7">
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
    </svg>
  {:else}
    <svg viewBox="0 0 24 24" class="h-4 w-4" fill="none" stroke="currentColor" stroke-width="1.7">
      <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79Z" />
    </svg>
  {/if}
</button>
