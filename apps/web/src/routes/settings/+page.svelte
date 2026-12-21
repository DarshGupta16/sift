<script lang="ts">
import { invalidateAll } from "$app/navigation";
import ApiCredentialsForm from "$lib/components/ApiCredentialsForm.svelte";
import GeneralSettingsSection from "$lib/components/settings/GeneralSettingsSection.svelte";
import ParserMappingsSection from "$lib/components/settings/ParserMappingsSection.svelte";
import TasteProfileSection from "$lib/components/settings/TasteProfileSection.svelte";

let { data } = $props();
</script>

<div class="mx-auto max-w-4xl px-5 py-8 sm:px-8 sm:py-10 space-y-12">
  <header class="border-b sift-rule pb-5">
    <p class="font-mono text-xs uppercase tracking-widest mb-1" style="color: var(--sift-muted);">
      Configuration & Governance
    </p>
    <h1 class="font-serif text-4xl font-medium tracking-tight">Settings</h1>
  </header>

  <TasteProfileSection
    activeProfile={data.activeProfile}
    profileHistory={data.profileHistory}
    timezone={data.settings.timezone}
    onUpdated={() => invalidateAll()}
  />

  <section class="space-y-4">
    <h2 class="font-serif text-2xl font-medium border-b sift-rule pb-2">
      API Keys & Model Slots
    </h2>
    <div class="sift-surface rounded p-5">
      <ApiCredentialsForm
        credentials={data.credentials}
        hasEncryptionKey={data.hasEncryptionKey}
        onSaved={() => void invalidateAll()}
      />
    </div>
  </section>

  <GeneralSettingsSection
    settings={data.settings}
    onSaved={() => invalidateAll()}
  />

  <ParserMappingsSection
    parserMappings={data.parserMappings}
    timezone={data.settings.timezone}
  />
</div>
