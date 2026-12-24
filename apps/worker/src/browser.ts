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

let currentViewOnly = false;
let viewOnlyQueue: Promise<void> = Promise.resolve();
const guardedPages = new WeakSet<Page>();

export function isViewOnly(): boolean {
  return currentViewOnly;
}

/**
 * Toggles server-side x11vnc view-only mode (non-fatal if x11vnc is absent in dev).
 */
export function setViewOnly(enabled: boolean): Promise<void> {
  const next = viewOnlyQueue.then(async () => {
    const mode = enabled ? "viewonly" : "noviewonly";
    try {
      const proc = Bun.spawn(["x11vnc", "-R", mode], {
        stdout: "ignore",
        stderr: "ignore",
      });
      let timedOut = false;
      const timeout = new Promise<{ timedOut: true; code: number }>((resolve) => {
        const timer = setTimeout(() => {
          timedOut = true;
          try {
            proc.kill("SIGKILL");
          } catch {
            // Process may have already exited.
          }
          resolve({ timedOut: true, code: -1 });
        }, 5_000);
        void proc.exited.finally(() => clearTimeout(timer));
      });
      const result = await Promise.race([
        proc.exited.then((code) => ({ timedOut: false, code })),
        timeout,
      ]);
      if (!result.timedOut && result.code === 0) {
        currentViewOnly = enabled;
      } else {
        console.warn(
          `[browser] x11vnc -R ${mode} failed (${result.timedOut ? "timeout" : `exit ${result.code}`}); keeping view_only=${currentViewOnly}`,
        );
      }
    } catch (err) {
      if ((err as { code?: string }).code !== "ENOENT") {
        console.warn("[browser] x11vnc command failed:", err);
      }
    }
  });
  viewOnlyQueue = next;
  return next;
}

export async function installReadOnlyGuard(page: Page): Promise<void> {
  if (guardedPages.has(page)) return;
  guardedPages.add(page);
  const mutationNames = [
    "CreateTweet", "FavoriteTweet", "UnfavoriteTweet", "CreateRetweet",
    "DeleteRetweet", "CreateBookmark", "DeleteBookmark", "CreateFriendship",
    "DestroyFriendship", "Follow", "Unfollow",
  ];
  const mutationPaths = [
    "/friendships/create", "/friendships/destroy", "/favorites/create",
    "/favorites/destroy", "/statuses/retweet", "/statuses/unretweet",
    "/statuses/update",
  ];
  await page.route("**/*", (route) => {
    const request = route.request();
    const url = request.url();
    const method = request.method();
    let isXHost = false;
    try {
      isXHost = ["x.com", "twitter.com", "api.x.com", "api.twitter.com"].includes(
        new URL(url).hostname.toLowerCase(),
      );
    } catch {
      // Invalid URLs are not X mutations.
    }
    if (
      isXHost &&
      method === "POST" &&
      (mutationNames.some((name) => url.includes(name)) ||
        mutationPaths.some((path) => url.includes(path)))
    ) {
      console.error("[read-only-guard] blocked mutating X request:", method, url);
      return route.abort("blockedbyclient");
    }
    return route.continue();
  });
}

/**
 * @arch-archetype worker
 * @arch-summary Manages the single persistent Chromium context and interactive login process inside the worker container. Enforces two-layer view_only locking via x11vnc and cleans stale profile lockfiles before launch. Falls back gracefully when x11vnc does not exist in local dev.
 * @arch-assumes Callers hold SessionCoordinator lock before launching or closing pages.
 */
export class BrowserManager {
  private context: BrowserContext | null = null;
  private page: Page | null = null;
  private interactiveProc: ReturnType<typeof Bun.spawn> | null = null;

  constructor(
    private readonly profileDir: string,
    private readonly repo: SiftRepository,
  ) {}

  isOpen(): boolean {
    return (
      this.context !== null ||
      (this.interactiveProc !== null && this.interactiveProc.exitCode === null)
    );
  }

  private async closeInteractive(): Promise<void> {
    if (!this.interactiveProc) return;
    const proc = this.interactiveProc;
    this.interactiveProc = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      proc.kill("SIGTERM");
      const timeout = new Promise<void>((resolve) => {
        timer = setTimeout(resolve, 5000);
      });
      await Promise.race([proc.exited.then(() => undefined), timeout]);
      if (proc.exitCode === null) {
        proc.kill("SIGKILL");
        await proc.exited.catch(() => undefined);
      }
    } catch {
      // Process may have already exited.
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }

  private async closeContext(): Promise<void> {
    if (!this.context) return;
    await this.context.close().catch(() => undefined);
    this.context = null;
    this.page = null;
  }

  async ensurePage(): Promise<Page> {
    // @arch-flow-step Returns existing open Playwright page when context and page remain alive.
    if (this.context && this.page && !this.page.isClosed()) {
      return this.page;
    }

    // @arch-flow-step [AWAIT] Terminates any interactive login process, clears Chromium lockfiles, and launches persistent headed context.
    await this.closeInteractive();
    removeStaleLocks(this.profileDir);

    this.context = await chromium.launchPersistentContext(this.profileDir, {
      headless: false,
      viewport: null,
      ignoreDefaultArgs: ["--enable-automation"],
      args: [
        "--no-sandbox",
        "--disable-dev-shm-usage",
        "--window-size=1440,900",
        "--disable-blink-features=AutomationControlled",
      ],
    });

    const context = this.context;
    context.on("close", () => {
      if (this.context === context) {
        this.context = null;
        this.page = null;
      }
    });

    const pages = context.pages();
    this.page = pages.length > 0 ? pages[0] : await context.newPage();
    return this.page;
  }

  /**
   * Opens a plain, non-automated Chromium window on X's login page inside noVNC
   * so X's web client does not stall on Playwright CDP / automation flags.
   */
  async openLoginPage(): Promise<void> {
    await setViewOnly(false);
    await this.closeContext();

    if (this.interactiveProc && this.interactiveProc.exitCode === null) {
      return;
    }

    removeStaleLocks(this.profileDir);
    const executable = chromium.executablePath();
    this.interactiveProc = Bun.spawn(
      [
        executable,
        `--user-data-dir=${this.profileDir}`,
        "--no-sandbox",
        "--disable-dev-shm-usage",
        "--no-first-run",
        "--no-default-browser-check",
        "--password-store=basic",
        "--use-mock-keychain",
        "--window-size=1440,900",
        "--window-position=0,0",
        "https://x.com/i/flow/login",
      ],
      {
        stdout: "ignore",
        stderr: "ignore",
        env: { ...process.env, DISPLAY: process.env.DISPLAY || ":99" },
      },
    );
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

    // Wait for X's React timeline to hydrate; locator.isVisible() ignores timeout and returns immediately.
    const primaryVisible = await page
      .locator('[data-testid="primaryColumn"], [data-testid="AppTabBar_Home_Link"]')
      .first()
      .waitFor({ state: "visible", timeout: 15000 })
      .then(() => true)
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
    await this.closeInteractive();
    await this.closeContext();
  }
}
