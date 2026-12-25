import {
  llmProfileOutputSchema,
  type ParsedTweet,
  PROMPTS,
  type SessionRecord,
  type SiftRepository,
} from "@sift/core";
import type { Page } from "playwright";
import { type BrowserManager, installReadOnlyGuard, setViewOnly } from "./browser";
import { resolveRuntimeClients } from "./credentials";
import { extractTweetsFromDom } from "./dom-fallback";
import {
  createGraphqlResponseHandler,
  endpointFromBootstrapUrl,
  type GraphqlHandlerHandle,
} from "./harvest/graphql-handler";
import { humanScrollDown, sleepMs } from "./kinematics";

const MAX_BOOTSTRAP_SAMPLES = 150;

const RESERVED_HANDLES = new Set([
  "home",
  "i",
  "explore",
  "notifications",
  "messages",
  "search",
  "settings",
  "compose",
]);
const HANDLE_PATTERN = /^[A-Za-z0-9_]{1,15}$/;

async function detectOwnHandle(page: Page): Promise<string | null> {
  try {
    const href = await page
      .locator('[data-testid="AppTabBar_Profile_Link"]')
      .first()
      .getAttribute("href", { timeout: 5000 });
    const handle = href?.replace(/^\//, "").split("/")[0]?.trim();
    if (!handle || RESERVED_HANDLES.has(handle.toLowerCase()) || !HANDLE_PATTERN.test(handle)) {
      return null;
    }
    return handle;
  } catch {
    return null;
  }
}

function collectUnique(tweets: ParsedTweet[], seenIds: Set<string>, out: ParsedTweet[]): void {
  for (const tweet of tweets) {
    if (!seenIds.has(tweet.external_id) && out.length < MAX_BOOTSTRAP_SAMPLES) {
      seenIds.add(tweet.external_id);
      out.push(tweet);
    }
  }
}

/**
 * @arch-archetype worker
 * @arch-summary Runs a read-only bootstrap scrape across Bookmarks, Likes, and UserTweets (up to 150 items) under the single-browser lock. Compiles a draft taste_profile via llm_strong_model for user review.
 * @arch-assumes Caller holds SessionCoordinator lock and LLM client exists.
 */
export async function runBootstrapSession(
  repo: SiftRepository,
  browser: BrowserManager,
  signal?: AbortSignal,
  onSessionCreated?: (sessionId: string) => void,
): Promise<{
  session: SessionRecord;
  draft: { human_summary: string; telegraphic_instructions: string; sample_count: number } | null;
}> {
  // @arch-flow-step [AWAIT] Rejects bootstrap when another running session exists in PocketBase.
  const existing = await repo.getRunningSession();
  if (existing) {
    throw new Error(`Session ${existing.id} is already running.`);
  }

  // @arch-flow-step [AWAIT] Resolves runtime LLM client, creates bootstrap session row, and locks x11vnc to view_only.
  const { settings, llm } = await resolveRuntimeClients(repo);
  let session = await repo.createSession({
    window_label: "bootstrap",
    status: "running",
    feed_mode: settings.feed_mode,
    post_cap: MAX_BOOTSTRAP_SAMPLES,
    started_at: new Date().toISOString(),
    ended_at: null,
    posts_harvested: 0,
    posts_scored: 0,
    schema_drift_events: 0,
    error_message: "",
    drift_alert: false,
  });
  onSessionCreated?.(session.id);

  await setViewOnly(true);

  const collected: ParsedTweet[] = [];
  const seenIds = new Set<string>();
  let pageRef: Page | null = null;
  let graphqlHandler: GraphqlHandlerHandle | null = null;

  try {
    const page = await browser.ensurePage();
    pageRef = page;
    await installReadOnlyGuard(page);

    graphqlHandler = createGraphqlResponseHandler({
      repo,
      llm,
      sessionId: session.id,
      detectEndpoint: endpointFromBootstrapUrl,
      onTweets: (tweets) => collectUnique(tweets, seenIds, collected),
      logPrefix: "[bootstrap]",
    });
    page.on("response", graphqlHandler.onResponse);

    await page.goto("https://x.com/home", { waitUntil: "domcontentloaded", timeout: 30000 });
    const wall = await browser.detectAuthWall(page);
    if (wall) {
      await repo.updateSettings({ x_auth_status: "auth_required" });
      session = await repo.updateSession(session.id, {
        status: "auth_required",
        ended_at: new Date().toISOString(),
        error_message: wall,
      });
      return { session, draft: null };
    }

    const handle = await detectOwnHandle(page);
    const urls = ["https://x.com/i/bookmarks"];
    if (handle) {
      urls.push(`https://x.com/${handle}/likes`, `https://x.com/${handle}`);
    } else {
      console.warn("[bootstrap] could not detect account handle; scraping bookmarks only.");
    }

    for (const targetUrl of urls) {
      if (signal?.aborted || collected.length >= MAX_BOOTSTRAP_SAMPLES) break;
      await page.goto(targetUrl, { waitUntil: "domcontentloaded", timeout: 25000 });
      const loopWall = await browser.detectAuthWall(page);
      if (loopWall) {
        await repo.updateSettings({ x_auth_status: "auth_required" });
        session = await repo.updateSession(session.id, {
          status: "auth_required",
          ended_at: new Date().toISOString(),
          posts_harvested: collected.length,
          error_message: loopWall,
        });
        return { session, draft: null };
      }
      await sleepMs(1500, signal);

      for (let scroll = 0; scroll < 6; scroll++) {
        if (signal?.aborted || collected.length >= MAX_BOOTSTRAP_SAMPLES) break;
        const domTweets = await extractTweetsFromDom(page);
        collectUnique(domTweets, seenIds, collected);
        await humanScrollDown(page, settings.kinematics_config, signal);
        const scrollWall = await browser.detectAuthWall(page);
        if (scrollWall) {
          await repo.updateSettings({ x_auth_status: "auth_required" });
          session = await repo.updateSession(session.id, {
            status: "auth_required",
            ended_at: new Date().toISOString(),
            posts_harvested: collected.length,
            error_message: scrollWall,
          });
          return { session, draft: null };
        }
      }
    }

    if (!signal?.aborted && collected.length > 0) {
      await repo.updateSettings({ last_bootstrap_at: new Date().toISOString() });
    }

    let draft: {
      human_summary: string;
      telegraphic_instructions: string;
      sample_count: number;
    } | null = null;

    if (llm && collected.length > 0 && !signal?.aborted) {
      const sampleTexts = collected.map((t) => `@${t.author_handle}: ${t.text.slice(0, 320)}`);
      const compiled = await llm.callStructured({
        slot: "strong",
        operation: "llm_bootstrap_compile",
        system: PROMPTS.bootstrapCompile.system,
        user: PROMPTS.bootstrapCompile.buildUser(sampleTexts),
        schema: llmProfileOutputSchema,
        sessionId: session.id,
        checkCnlField: (out) => out.telegraphic_instructions,
      });
      if (!signal?.aborted) {
        draft = {
          human_summary: compiled.human_summary,
          telegraphic_instructions: compiled.telegraphic_instructions,
          sample_count: collected.length,
        };
        await repo.createTasteProfileVersion({
          human_summary: compiled.human_summary.trim(),
          telegraphic_instructions: compiled.telegraphic_instructions.trim(),
          compile_mode: "bootstrap",
          audit_diff_note: `Bootstrap draft from ${collected.length} scraped X posts`,
        });
      }
    }

    session = await repo.updateSession(session.id, {
      status: signal?.aborted ? "aborted" : "completed",
      ended_at: new Date().toISOString(),
      posts_harvested: collected.length,
      posts_scored: 0,
    });

    return { session, draft };
  } catch (err) {
    session = await repo.updateSession(session.id, {
      status: signal?.aborted ? "aborted" : "failed",
      ended_at: new Date().toISOString(),
      posts_harvested: collected.length,
      error_message: err instanceof Error ? err.message : String(err),
    });
    return { session, draft: null };
  } finally {
    graphqlHandler?.close();
    if (pageRef && graphqlHandler) {
      pageRef.off("response", graphqlHandler.onResponse);
    }
    await setViewOnly(false);
  }
}
