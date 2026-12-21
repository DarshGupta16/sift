<script lang="ts">
import type { ParserMappingRecord } from "@sift/core";
import { formatShortDate } from "$lib/format";

interface Props {
  parserMappings: ParserMappingRecord[];
  timezone: string;
}

let { parserMappings, timezone }: Props = $props();
</script>

<section class="space-y-3">
  <h2 class="font-serif text-2xl font-medium border-b sift-rule pb-2">Parser Mappings</h2>
  {#if parserMappings.length === 0}
    <p class="text-sm" style="color: var(--sift-muted);">No parser mappings stored yet.</p>
  {:else}
    <div class="space-y-2">
      {#each parserMappings as m (m.id)}
        <details class="rounded border sift-rule p-3 text-xs font-mono">
          <summary class="cursor-pointer flex items-center justify-between gap-2">
            <span>
              {m.target_endpoint} · v{m.version} · {m.repair_source}
              {m.is_active ? " (active)" : ""}
            </span>
            <span style="color: var(--sift-muted);">{formatShortDate(m.created, timezone)}</span>
          </summary>
          <pre class="mt-3 overflow-x-auto p-3 rounded sift-tint">{JSON.stringify(m.mapping_json, null, 2)}</pre>
        </details>
      {/each}
    </div>
  {/if}
</section>
