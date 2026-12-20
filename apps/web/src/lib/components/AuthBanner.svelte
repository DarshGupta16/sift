<script lang="ts">
interface Props {
  show: boolean;
}

let { show }: Props = $props();
</script>

{#if show}
  <div
    role="alert"
    class="border-b px-5 py-2.5 text-sm sm:px-8"
    style="background-color: var(--sift-accent-soft); border-color: var(--sift-accent); color: var(--sift-accent);"
  >
    <div class="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2">
      <span>
        <strong>X login required.</strong> Harvesting is paused until you sign back in through the embedded browser.
      </span>
      <a href="/browser" class="font-medium underline underline-offset-2 whitespace-nowrap">
        Open Browser →
      </a>
    </div>
  </div>
{/if}
