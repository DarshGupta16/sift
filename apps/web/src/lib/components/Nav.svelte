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

let statusLabel = $derived(isRunning ? "Harvesting" : liveConnected ? "Live" : "Idle");
let statusDotColor = $derived(
  isRunning ? "var(--sift-accent)" : liveConnected ? "var(--sift-green)" : "var(--sift-muted)",
);
</script>

<header class="site-nav">
  <div class="site-nav-inner">
    <div class="nav-left">
      <a href="/" class="logo">Sift<span>.</span></a>

      <nav class="nav-links" aria-label="Primary">
        {#each links as link}
          <a
            href={link.href}
            class="nav-link {isActive(link.href) ? 'is-active' : ''}"
            aria-current={isActive(link.href) ? "page" : undefined}
          >
            {link.label}
          </a>
        {/each}
      </nav>
    </div>

    <div class="nav-actions">
      <a
        href="/browser"
        class="status-pill"
        title={isRunning ? "Harvester session running" : liveConnected ? "Live stream connected" : "Idle"}
      >
        <span class="status-dot" style="background-color: {statusDotColor};"></span>
        <span>{statusLabel}</span>
      </a>
      <ThemeToggle />
    </div>
  </div>

  <nav class="nav-links-mobile" aria-label="Mobile">
    {#each links as link}
      <a
        href={link.href}
        class="nav-link {isActive(link.href) ? 'is-active' : ''}"
        aria-current={isActive(link.href) ? "page" : undefined}
      >
        {link.label}
      </a>
    {/each}
  </nav>
</header>
