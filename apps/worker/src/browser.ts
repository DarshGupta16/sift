import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { SiftRepository } from "@sift/core";
import { type BrowserContext, chromium, type Page } from "playwright";

const AUTH_WALL_PATTERNS = [
  /\/i\/flow\/login/i,
  /\/login/i,
  /\/account\/access/i,
  /\/i\/flow\/consent/i,
];

function removeStaleLocks(profileDir: string): void {
  mkdirSync(profileDir, { recursive: true });
  for (const name of ["SingletonLock", "SingletonSocket", "SingletonCookie"]) {
    rmSync(join(profileDir, name), { force: true });
  }
}

/**
 * Toggles server-side x11vnc view-only mode (non-fatal if x11vnc is absent in dev).
 */
export async function setViewOnly(enabled: boolean): Promise<void> {
  const mode = enabled ? "viewonly" : "noviewonly";
  try {
    const proc = Bun.spawn(["x11vnc", "-R", mode], {
      stdout: "ignore",
      stderr: "ignore",
    });
    await proc.exited;
  } catch {
    // Non-fatal on environments without x11vnc
  }
}

/**
 * Manages the single persistent Chromium context inside `/data/chrome-profile`.
 */
export class BrowserManager {
  private context: BrowserContext | null = null;
  private page: Page | null = null;

  constructor(
    private readonly profileDir: string,
    private readonly repo: SiftRepository,
  ) {}

  isOpen(): boolean {
    return this.context !== null;
  }

  async ensurePage(): Promise<Page> {
    if (this.context && this.page && !this.page.isClosed()) {
      return this.page;
    }

    removeStaleLocks(this.profileDir);

    this.context = await chromium.launchPersistentContext(this.profileDir, {
      headless: false,
      viewport: { width: 1440, height: 900 },
      args: [
        "--no-sandbox",
        "--disable-dev-shm-usage",
        "--disable-blink-features=AutomationControlled",
      ],
    });

    const pages = this.context.pages();
    this.page = pages.length > 0 ? pages[0] : await this.context.newPage();
    return this.page;
  }

  async openLoginPage(): Promise<void> {
    await setViewOnly(false);
    const page = await this.ensurePage();
    await page.goto("https://x.com/i/flow/login", {
      waitUntil: "domcontentloaded",
      timeout: 30000,
    });
  }

  /**
   * Detects login walls, captchas, or account-lock states on the current page.
   */
  async detectAuthWall(page: Page): Promise<string | null> {
    const url = page.url();
    if (AUTH_WALL_PATTERNS.some((re) => re.test(url))) {
      return `Redirected to auth/access wall: ${url}`;
    }

    const hasCaptcha = await page
      .locator('iframe[src*="arkose"], iframe[src*="captcha"], [data-testid="LoginForm"]')
      .first()
      .isVisible()
      .catch(() => false);
    if (hasCaptcha) {
      return "Login form or captcha challenge detected.";
    }

    return null;
  }

  /**
   * Verifies authenticated X session by checking `auth_token` cookie and home timeline DOM.
   */
  async verifyAuthenticated(): Promise<{ authenticated: boolean; reason: string }> {
    const page = await this.ensurePage();
    const cookies = await page.context().cookies("https://x.com");
    const hasAuthToken = cookies.some((c) => c.name === "auth_token" && c.value.length > 0);

    if (!hasAuthToken) {
      await this.repo.updateSettings({ x_auth_status: "auth_required" });
      return { authenticated: false, reason: "Missing auth_token cookie for x.com." };
    }

    await page.goto("https://x.com/home", { waitUntil: "domcontentloaded", timeout: 30000 });
    const wall = await this.detectAuthWall(page);
    if (wall) {
      await this.repo.updateSettings({ x_auth_status: "auth_required" });
      return { authenticated: false, reason: wall };
    }

    const primaryVisible = await page
      .locator('[data-testid="primaryColumn"]')
      .first()
      .isVisible({ timeout: 10000 })
      .catch(() => false);

    if (!primaryVisible) {
      await this.repo.updateSettings({ x_auth_status: "auth_required" });
      return { authenticated: false, reason: "Home timeline primary column did not render." };
    }

    await this.repo.updateSettings({ x_auth_status: "authenticated" });
    await setViewOnly(true);
    return { authenticated: true, reason: "Authenticated." };
  }

  async close(): Promise<void> {
    if (this.context) {
      await this.context.close().catch(() => undefined);
      this.context = null;
      this.page = null;
    }
  }
}
