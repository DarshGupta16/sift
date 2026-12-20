<script lang="ts">
interface Props {
  show: boolean;
  message?: string;
}

let { show, message = "" }: Props = $props();
</script>

{#if show}
  <div
    role="alert"
    class="border-b px-5 py-2.5 text-sm sm:px-8"
    style="background-color: var(--sift-amber-soft); border-color: var(--sift-amber); color: var(--sift-amber);"
  >
    <div class="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2">
      <span>
        <strong>Schema drift detected.</strong>
        {message || "X GraphQL responses changed shape; fallback DOM extraction was used."}
      </span>
      <a href="/settings" class="font-medium underline underline-offset-2 whitespace-nowrap">
        Inspect Mappings →
      </a>
    </div>
  </div>
{/if}
