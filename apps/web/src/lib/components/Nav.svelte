<script lang="ts">
import { page } from "$app/state";
import ThemeToggle from "./ThemeToggle.svelte";

interface Props {
  isRunning: boolean;
  liveConnected: boolean;
}

let { isRunning, liveConnected }: Props = $props();

const links = [
  { href: "/", label: "Edition" },
  { href: "/watchlist", label: "Radar" },
  { href: "/feed", label: "Feed" },
  { href: "/browser", label: "Browser" },
  { href: "/audits", label: "Audits" },
  { href: "/analytics", label: "Usage" },
  { href: "/settings", label: "Settings" },
];

function isActive(href: string): boolean {
  if (href === "/") return page.url.pathname === "/";
  return page.url.pathname.startsWith(href);
}
</script>

<header class="border-b sift-rule sticky top-0 z-30" style="background-color: var(--sift-canvas);">
  <div class="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-3.5 sm:px-8">
    <div class="flex items-baseline gap-6 min-w-0">
      <a href="/" class="font-serif text-2xl font-medium tracking-tight shrink-0" style="color: var(--sift-ink);">
        Sift<span style="color: var(--sift-accent);">.</span>
      </a>

      <nav class="hidden md:flex items-center gap-5" aria-label="Primary">
        {#each links as link}
          <a
            href={link.href}
            class="text-sm transition-colors py-1 border-b-2 {isActive(link.href) ? 'font-medium' : ''}"
            style="color: {isActive(link.href) ? 'var(--sift-ink)' : 'var(--sift-muted)'}; border-color: {isActive(link.href) ? 'var(--sift-accent)' : 'transparent'};"
          >
            {link.label}
          </a>
        {/each}
      </nav>
    </div>

    <div class="flex items-center gap-3 shrink-0">
      <a
        href="/browser"
        class="inline-flex items-center gap-2 font-mono text-[11px] uppercase tracking-wider px-2.5 py-1 rounded-full border sift-rule"
        style="color: var(--sift-muted);"
        title={isRunning ? "Harvester session running" : liveConnected ? "Live stream connected" : "Idle"}
      >
        <span
          class="h-1.5 w-1.5 rounded-full"
          style="background-color: {isRunning ? 'var(--sift-accent)' : liveConnected ? 'var(--sift-green)' : 'var(--sift-muted)'};"
        ></span>
        <span>{isRunning ? "Harvesting" : liveConnected ? "Live" : "Idle"}</span>
      </a>
      <ThemeToggle />
    </div>
  </div>

  <nav class="flex md:hidden items-center gap-4 overflow-x-auto border-t sift-rule px-5 py-2" aria-label="Mobile">
    {#each links as link}
      <a
        href={link.href}
        class="text-xs whitespace-nowrap py-0.5 border-b {isActive(link.href) ? 'font-medium' : ''}"
        style="color: {isActive(link.href) ? 'var(--sift-ink)' : 'var(--sift-muted)'}; border-color: {isActive(link.href) ? 'var(--sift-accent)' : 'transparent'};"
      >
        {link.label}
      </a>
    {/each}
  </nav>
</header>
