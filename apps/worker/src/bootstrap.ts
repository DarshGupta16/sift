import {
  DEFAULT_PARSER_MAPPINGS,
  llmProfileOutputSchema,
  type ParsedTweet,
  PROMPTS,
  parseGraphqlPayload,
  type SessionRecord,
  type SiftRepository,
  type TargetEndpoint,
} from "@sift/core";
import type { Page, Response } from "playwright";
import { type BrowserManager, setViewOnly } from "./browser";
import { resolveRuntimeClients } from "./credentials";
import { extractTweetsFromDom } from "./dom-fallback";
import { humanScrollDown, sleepMs } from "./kinematics";

const MAX_BOOTSTRAP_SAMPLES = 150;

function endpointFromBootstrapUrl(url: string): TargetEndpoint | null {
  if (url.includes("/Bookmarks")) return "Bookmarks";
  if (url.includes("/Likes")) return "Likes";
  if (url.includes("/UserTweets")) return "UserTweets";
  return null;
}

async function detectOwnHandle(page: Page): Promise<string | null> {
  try {
    const href = await page
      .locator('[data-testid="AppTabBar_Profile_Link"]')
      .first()
      .getAttribute("href", { timeout: 5000 });
    const handle = href?.replace(/^\//, "").split("/")[0]?.trim();
    return handle || null;
  } catch {
    return null;
  }
}

/**
 * Runs a read-only bootstrap scrape across `/i/bookmarks`, `/<handle>/likes`,
 * and `/<handle>` (`UserTweets`, up to ~150 items) under the single-browser lock,
 * then compiles a draft `taste_profile` via `llm_strong_model`.
 */
export async function runBootstrapSession(
  repo: SiftRepository,
  browser: BrowserManager,
  signal?: AbortSignal,
): Promise<{
  session: SessionRecord;
  draft: { human_summary: string; telegraphic_instructions: string; sample_count: number } | null;
}> {
  const existing = await repo.getRunningSession();
  if (existing) {
    throw new Error(`Session ${existing.id} is already running.`);
  }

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

  await setViewOnly(true);

  const collected: ParsedTweet[] = [];
  const seenIds = new Set<string>();
  let pageRef: Page | null = null;

  const onResponse = async (res: Response) => {
    const endpoint = endpointFromBootstrapUrl(res.url());
    if (!endpoint) return;
    try {
      const payload: unknown = await res.json();
      const mapping =
        (await repo.getActiveParserMapping(endpoint))?.mapping_json ??
        DEFAULT_PARSER_MAPPINGS[endpoint];
      const parsed = parseGraphqlPayload(payload, mapping);
      for (const tweet of parsed.tweets) {
        if (!seenIds.has(tweet.external_id) && collected.length < MAX_BOOTSTRAP_SAMPLES) {
          seenIds.add(tweet.external_id);
          collected.push(tweet);
        }
      }
    } catch {
      // Ignore non-JSON or transient responses
    }
  };

  try {
    const page = await browser.ensurePage();
    pageRef = page;
    page.on("response", onResponse);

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
    }

    for (const targetUrl of urls) {
      if (signal?.aborted || collected.length >= MAX_BOOTSTRAP_SAMPLES) break;
      await page.goto(targetUrl, { waitUntil: "domcontentloaded", timeout: 25000 });
      await sleepMs(1500, signal);

      for (let scroll = 0; scroll < 6; scroll++) {
        if (signal?.aborted || collected.length >= MAX_BOOTSTRAP_SAMPLES) break;
        const domTweets = await extractTweetsFromDom(page);
        for (const t of domTweets) {
          if (!seenIds.has(t.external_id) && collected.length < MAX_BOOTSTRAP_SAMPLES) {
            seenIds.add(t.external_id);
            collected.push(t);
          }
        }
        await humanScrollDown(page, settings.kinematics_config, signal);
      }
    }

    await repo.updateSettings({ last_bootstrap_at: new Date().toISOString() });

    let draft: {
      human_summary: string;
      telegraphic_instructions: string;
      sample_count: number;
    } | null = null;

    if (llm && collected.length > 0) {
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

    session = await repo.updateSession(session.id, {
      status: signal?.aborted ? "aborted" : "completed",
      ended_at: new Date().toISOString(),
      posts_harvested: collected.length,
      posts_scored: 0,
    });

    return { session, draft };
  } catch (err) {
    session = await repo.updateSession(session.id, {
      status: "failed",
      ended_at: new Date().toISOString(),
      posts_harvested: collected.length,
      error_message: err instanceof Error ? err.message : String(err),
    });
    return { session, draft: null };
  } finally {
    if (pageRef) {
      pageRef.off("response", onResponse);
    }
    await setViewOnly(false);
  }
}
