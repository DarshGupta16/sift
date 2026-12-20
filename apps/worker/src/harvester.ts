import {
  DEFAULT_PARSER_MAPPINGS,
  type FeedMode,
  llmDriftRepairOutputSchema,
  type ParsedTweet,
  type ParserMappingJson,
  PROMPTS,
  parseGraphqlPayload,
  type SessionRecord,
  type SiftRepository,
  type TargetEndpoint,
  THREAD_PROB_TRIGGER,
  THREAD_RELEVANCE_FLOOR,
  UPCOMING_THRESHOLD,
} from "@sift/core";
import type { Page, Response } from "playwright";
import { type BrowserManager, setViewOnly } from "./browser";
import { resolveRuntimeClients } from "./credentials";
import { extractTweetsFromDom } from "./dom-fallback";
import { attemptDriftRepair } from "./drift-repair";
import { runBriefJob } from "./jobs/brief-job";
import {
  clickPauseMs,
  computeDwellMs,
  countWords,
  humanScrollDown,
  lowAlignDwellMs,
  promotedWatchDwellMs,
  readWithMicroScrolls,
  sleepMs,
} from "./kinematics";

export interface HarvestOptions {
  windowLabel: string;
  feedModeOverride?: FeedMode;
  postCapOverride?: number;
  signal?: AbortSignal;
}

function endpointFromUrl(url: string): TargetEndpoint | null {
  if (url.includes("/HomeTimeline") || url.includes("/HomeLatestTimeline")) return "HomeTimeline";
  if (url.includes("/TweetDetail")) return "TweetDetail";
  return null;
}

async function getMapping(
  repo: SiftRepository,
  endpoint: TargetEndpoint,
): Promise<ParserMappingJson> {
  const active = await repo.getActiveParserMapping(endpoint);
  if (active) return active.mapping_json;
  return DEFAULT_PARSER_MAPPINGS[endpoint];
}

function hasTriggeredWatchlist(
  matches: Array<{ rule_id: string; prob: number }>,
  rules: Array<{ id: string; enabled: boolean; threshold: number; require_upcoming: boolean }>,
  isActionableUpcoming: number,
): boolean {
  for (const match of matches) {
    const rule = rules.find((r) => r.id === match.rule_id && r.enabled);
    if (!rule) continue;
    if (match.prob < rule.threshold) continue;
    if (rule.require_upcoming && isActionableUpcoming < UPCOMING_THRESHOLD) continue;
    return true;
  }
  return false;
}

async function expandShowMoreIfVisible(page: Page, tweetId: string): Promise<string | null> {
  try {
    const article = page
      .locator(`article[data-testid="tweet"]:has(a[href*="/status/${tweetId}"])`)
      .first();
    const showMore = article.locator('[data-testid="tweet-text-show-more-link"]').first();
    if (await showMore.isVisible({ timeout: 500 }).catch(() => false)) {
      await showMore.click({ timeout: 2000 }).catch(() => undefined);
      await sleepMs(450);
      const expanded = await article
        .locator('[data-testid="tweetText"]')
        .first()
        .textContent()
        .catch(() => null);
      return expanded?.trim() || null;
    }
  } catch {
    // Non-fatal
  }
  return null;
}

/**
 * Walks consecutive self-reply tweets on the root status page matching `authorHandle`.
 * Returns concatenated text and post count.
 */
async function collectSelfThread(
  page: Page,
  tweet: ParsedTweet,
  config: Parameters<typeof clickPauseMs>[0],
  signal?: AbortSignal,
): Promise<{ text: string; count: number }> {
  await page.goto(tweet.url, { waitUntil: "domcontentloaded", timeout: 25000 });
  await sleepMs(clickPauseMs(config), signal);

  const items = await page.evaluate((authorHandle: string) => {
    const articles = Array.from(document.querySelectorAll('article[data-testid="tweet"]'));
    const chain: string[] = [];
    for (const article of articles) {
      const link = article.querySelector('a[href*="/status/"]');
      const href = link?.getAttribute("href") ?? "";
      const match = href.match(/^\/([^/]+)\/status\//);
      const handle = match?.[1] ?? "";
      if (handle.toLowerCase() !== authorHandle.toLowerCase()) {
        if (chain.length > 0) break;
        continue;
      }
      const txt = article.querySelector('[data-testid="tweetText"]')?.textContent?.trim() ?? "";
      if (txt) chain.push(txt);
    }
    return chain;
  }, tweet.author_handle);

  if (items.length <= 1) {
    return { text: tweet.text, count: 1 };
  }
  return { text: items.join("\n\n"), count: items.length };
}

/**
 * Executes one bounded Playwright harvesting session under the single-browser lock.
 */
export async function runHarvestSession(
  repo: SiftRepository,
  browser: BrowserManager,
  options: HarvestOptions,
): Promise<SessionRecord> {
  const existing = await repo.getRunningSession();
  if (existing) {
    throw new Error(`Session ${existing.id} is already running.`);
  }

  const { settings, jev, llm } = await resolveRuntimeClients(repo);
  const profile = await repo.getActiveTasteProfile();
  const rules = await repo.listWatchlistRules(true);

  const feedMode = options.feedModeOverride ?? settings.feed_mode;
  const postCap = options.postCapOverride ?? settings.session_post_cap;
  const deadlineMs = Date.now() + settings.session_timeout_min * 60_000;

  let session = await repo.createSession({
    window_label: options.windowLabel,
    status: "running",
    feed_mode: feedMode,
    post_cap: postCap,
    started_at: new Date().toISOString(),
    ended_at: null,
    posts_harvested: 0,
    posts_scored: 0,
    schema_drift_events: 0,
    error_message: "",
    drift_alert: false,
  });

  await setViewOnly(true);

  const tweetQueue: ParsedTweet[] = [];
  const queuedIds = new Set<string>();
  let useDomFallback = false;
  let postsHarvested = 0;
  let postsScored = 0;
  let pageRef: Page | null = null;

  const onResponse = async (res: Response) => {
    const endpoint = endpointFromUrl(res.url());
    if (!endpoint || endpoint !== "HomeTimeline") return;
    try {
      const payload: unknown = await res.json();
      const mapping = await getMapping(repo, endpoint);
      const parsed = parseGraphqlPayload(payload, mapping);

      if (parsed.entryCount > 0 && parsed.tweets.length === 0 && llm) {
        const repair = await attemptDriftRepair({
          endpoint,
          payload,
          currentMapping: mapping,
          sessionId: session.id,
          repo,
          llmRepairFn: async ({ endpoint: ep, previousMapping, redactedSample, sessionId }) => {
            const out = await llm.callStructured({
              slot: "strong",
              operation: "llm_drift_repair",
              system: PROMPTS.driftRepair.system,
              user: PROMPTS.driftRepair.buildUser(ep, previousMapping, redactedSample),
              schema: llmDriftRepairOutputSchema,
              sessionId,
            });
            return out.mapping_json;
          },
        });
        if (repair.repaired && repair.promotedMapping) {
          const retry = parseGraphqlPayload(payload, repair.promotedMapping);
          for (const t of retry.tweets) {
            if (!queuedIds.has(t.external_id)) {
              queuedIds.add(t.external_id);
              tweetQueue.push(t);
            }
          }
        } else if (repair.useDomFallback) {
          useDomFallback = true;
        }
        return;
      }

      for (const t of parsed.tweets) {
        if (!queuedIds.has(t.external_id)) {
          queuedIds.add(t.external_id);
          tweetQueue.push(t);
        }
      }
    } catch {
      // Ignore malformed/non-JSON responses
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
      return session;
    }

    const passes: Array<"for_you" | "following"> =
      feedMode === "both" ? ["for_you", "following"] : ["for_you"];

    for (const pass of passes) {
      if (pass === "following") {
        const followingTab = page.locator('[role="tab"]:has-text("Following")').first();
        const followingVisible = await followingTab
          .waitFor({ state: "visible", timeout: 2000 })
          .then(() => true)
          .catch(() => false);
        if (followingVisible) {
          await followingTab.click().catch(() => undefined);
          await sleepMs(1200, options.signal);
        }
      }

      let idleScrolls = 0;
      while (postsHarvested < postCap && Date.now() < deadlineMs) {
        if (options.signal?.aborted) {
          session = await repo.updateSession(session.id, {
            status: "aborted",
            ended_at: new Date().toISOString(),
            posts_harvested: postsHarvested,
            posts_scored: postsScored,
          });
          return session;
        }

        const currentWall = await browser.detectAuthWall(page);
        if (currentWall) {
          await repo.updateSettings({ x_auth_status: "auth_required" });
          session = await repo.updateSession(session.id, {
            status: "auth_required",
            ended_at: new Date().toISOString(),
            posts_harvested: postsHarvested,
            posts_scored: postsScored,
            error_message: currentWall,
          });
          return session;
        }

        if (useDomFallback && tweetQueue.length === 0) {
          const domTweets = await extractTweetsFromDom(page);
          for (const t of domTweets) {
            if (!queuedIds.has(t.external_id)) {
              queuedIds.add(t.external_id);
              tweetQueue.push(t);
            }
          }
        }

        const tweet = tweetQueue.shift();
        if (!tweet) {
          idleScrolls += 1;
          if (idleScrolls > 8) break;
          await humanScrollDown(page, settings.kinematics_config, options.signal);
          continue;
        }
        idleScrolls = 0;

        if (await repo.hasSeen(tweet.source, tweet.external_id)) {
          continue;
        }

        const expandedText = await expandShowMoreIfVisible(page, tweet.external_id);
        const finalText =
          expandedText && expandedText.length > tweet.text.length ? expandedText : tweet.text;

        let post = await repo.upsertPost({
          source: tweet.source,
          external_id: tweet.external_id,
          url: tweet.url,
          author_handle: tweet.author_handle,
          author_name: tweet.author_name,
          posted_at: tweet.posted_at,
          harvested_at: new Date().toISOString(),
          session_id: session.id,
          text: finalText,
          is_thread: tweet.has_self_thread_cue,
          thread_post_count: 1,
          is_promoted: tweet.is_promoted,
          quoted_text: tweet.quoted_text,
          external_urls: tweet.external_urls,
          article_text: null,
          article_status: "none",
          score_status: "unscored",
          jev_model: "",
          relevance: 0,
          substance_score: 0,
          substance_confidence: 0,
          substance_probs: null,
          is_thread_prob: 0,
          is_breaking_news: 0,
          is_actionable_upcoming: 0,
          watchlist_matches: [],
          pinned: false,
          feedback: "none",
          user_note: null,
          feedback_audited: false,
        });

        await repo.markSeen(tweet.source, tweet.external_id);
        postsHarvested += 1;

        let relevance = 0;
        let isThreadProb = 0;
        let isActionableUpcoming = 0;
        let watchlistTriggered = false;

        if (jev && profile) {
          try {
            const score = await jev.scorePost({
              post,
              scoutInstructions: profile.telegraphic_instructions,
              watchlistRules: rules,
              operation: "jev_post_score",
              sessionId: session.id,
            });
            relevance = score.relevance;
            isThreadProb = score.is_thread_prob;
            isActionableUpcoming = score.is_actionable_upcoming;
            watchlistTriggered = hasTriggeredWatchlist(
              score.watchlist_matches,
              rules,
              isActionableUpcoming,
            );

            post = await repo.updatePost(post.id, {
              score_status: "scored",
              jev_model: score.jev_model,
              relevance: score.relevance,
              substance_score: score.substance_score,
              substance_confidence: score.substance_confidence,
              substance_probs: score.substance_probs,
              is_thread_prob: score.is_thread_prob,
              is_breaking_news: score.is_breaking_news,
              is_actionable_upcoming: score.is_actionable_upcoming,
              watchlist_matches: score.watchlist_matches,
            });
            postsScored += 1;
          } catch (err) {
            console.warn(
              `[harvester] Jev scoring failed for ${tweet.external_id}: ${err instanceof Error ? err.message : String(err)}`,
            );
          }
        }

        const shouldExpandThread =
          (isThreadProb >= THREAD_PROB_TRIGGER || tweet.has_self_thread_cue) &&
          relevance >= THREAD_RELEVANCE_FLOOR;

        if (shouldExpandThread && !tweet.is_promoted) {
          const thread = await collectSelfThread(
            page,
            tweet,
            settings.kinematics_config,
            options.signal,
          );
          if (thread.count > 1) {
            post = await repo.updatePost(post.id, {
              text: thread.text,
              is_thread: true,
              thread_post_count: thread.count,
            });
            if (jev && profile) {
              try {
                const rescore = await jev.scorePost({
                  post,
                  scoutInstructions: profile.telegraphic_instructions,
                  watchlistRules: rules,
                  operation: "jev_thread_rescore",
                  sessionId: session.id,
                });
                relevance = rescore.relevance;
                watchlistTriggered = hasTriggeredWatchlist(
                  rescore.watchlist_matches,
                  rules,
                  rescore.is_actionable_upcoming,
                );
                post = await repo.updatePost(post.id, {
                  score_status: "scored",
                  jev_model: rescore.jev_model,
                  relevance: rescore.relevance,
                  substance_score: rescore.substance_score,
                  substance_confidence: rescore.substance_confidence,
                  substance_probs: rescore.substance_probs,
                  is_thread_prob: rescore.is_thread_prob,
                  is_breaking_news: rescore.is_breaking_news,
                  is_actionable_upcoming: rescore.is_actionable_upcoming,
                  watchlist_matches: rescore.watchlist_matches,
                });
              } catch {
                // Keep preliminary scores on rescore failure
              }
            }
          }
          await page.goto("https://x.com/home", { waitUntil: "domcontentloaded", timeout: 25000 });
        }

        const shouldFetchArticle =
          tweet.external_urls.length > 0 &&
          (relevance >= settings.default_relevance_threshold || watchlistTriggered);
        if (shouldFetchArticle) {
          await repo.updatePost(post.id, { article_status: "pending" });
        }

        if (tweet.is_promoted && watchlistTriggered) {
          await sleepMs(promotedWatchDwellMs(settings.kinematics_config), options.signal);
        } else if (relevance >= settings.default_relevance_threshold || watchlistTriggered) {
          const dwellMs = computeDwellMs(countWords(post.text), settings.kinematics_config);
          await readWithMicroScrolls(page, dwellMs, settings.kinematics_config, options.signal);
        } else {
          await sleepMs(lowAlignDwellMs(settings.kinematics_config), options.signal);
        }

        await humanScrollDown(page, settings.kinematics_config, options.signal);
      }
    }

    session = await repo.updateSession(session.id, {
      status: "completed",
      ended_at: new Date().toISOString(),
      posts_harvested: postsHarvested,
      posts_scored: postsScored,
    });

    await runBriefJob(repo, session.id).catch((err) => {
      console.warn(
        `[harvester] post-session brief failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    });

    return session;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    session = await repo.updateSession(session.id, {
      status: "failed",
      ended_at: new Date().toISOString(),
      posts_harvested: postsHarvested,
      posts_scored: postsScored,
      error_message: message,
    });
    return session;
  } finally {
    if (pageRef) {
      pageRef.off("response", onResponse);
    }
    await setViewOnly(false);
  }
}
