import {
  type FeedMode,
  type ParsedTweet,
  type PostRecord,
  type SessionRecord,
  type SiftRepository,
  THREAD_PROB_TRIGGER,
  THREAD_RELEVANCE_FLOOR,
  UPCOMING_THRESHOLD,
} from "@sift/core";
import type { Page } from "playwright";
import { type BrowserManager, installReadOnlyGuard, setViewOnly } from "./browser";
import { resolveRuntimeClients } from "./credentials";
import { extractTweetsFromDom } from "./dom-fallback";
import { collectSelfThread, expandShowMoreIfVisible } from "./harvest/thread-expander";
import {
  bringTweetIntoView,
  findTweetInViewport,
  getVisibleTweetsInViewport,
  readTweetInViewport,
} from "./harvest/viewport-reader";
import { runBriefJob } from "./jobs/brief-job";
import {
  effectiveKinematicsForPost,
  humanScrollDown,
  lowAlignDwellMs,
  promotedWatchDwellMs,
  sleepMs,
} from "./kinematics";

export interface HarvestOptions {
  windowLabel: string;
  feedModeOverride?: FeedMode;
  postCapOverride?: number;
  signal?: AbortSignal;
  waitIfPaused?: () => Promise<boolean>;
  onSessionCreated?: (sessionId: string) => void;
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

function formatErrorDetails(err: unknown): string {
  const base = err instanceof Error ? err.message : String(err);
  if (typeof err === "object" && err !== null) {
    const resp = (err as { response?: { data?: unknown }; data?: unknown }).response;
    const data = resp?.data ?? (err as { data?: unknown }).data;
    if (data && typeof data === "object" && Object.keys(data).length > 0) {
      try {
        return `${base} (${JSON.stringify(data)})`;
      } catch {
        return base;
      }
    }
  }
  return base;
}

function enqueueUniqueTweets(
  tweets: ParsedTweet[],
  queuedIds: Set<string>,
  queue: ParsedTweet[],
): void {
  for (const tweet of tweets) {
    if (!queuedIds.has(tweet.external_id)) {
      queuedIds.add(tweet.external_id);
      queue.push(tweet);
    }
  }
}

/**
 * @arch-archetype worker
 * @arch-summary Executes one bounded Playwright harvesting session under the single-browser lock. Extracts visible DOM tweets, expands Show-more/self-reply threads, scores unseen posts via Jev, and paces human-like dwell and micro-scrolls. Triggers Daily Brief synthesis on completion.
 * @arch-assumes Single-browser lock held by caller; active taste profile and Jev client configured.
 */
export async function runHarvestSession(
  repo: SiftRepository,
  browser: BrowserManager,
  options: HarvestOptions,
): Promise<SessionRecord> {
  // @arch-flow-step [AWAIT] Rejects launch when another running session exists in PocketBase.
  const existing = await repo.getRunningSession();
  if (existing) {
    throw new Error(`Session ${existing.id} is already running.`);
  }

  // @arch-flow-step [AWAIT] Resolves Jev/LLM clients, active taste profile, and enabled Watchlist rules.
  const { settings, jev, llm } = await resolveRuntimeClients(repo);
  const profile = await repo.getActiveTasteProfile();
  const rules = await repo.listWatchlistRules(true);

  const feedMode = options.feedModeOverride ?? settings.feed_mode;
  const postCap = options.postCapOverride ?? settings.session_post_cap;
  const deadlineMs = Date.now() + settings.session_timeout_min * 60_000;
  const deadlineController = new AbortController();
  const remainingMs = Math.max(0, deadlineMs - Date.now());
  const deadlineTimer = setTimeout(() => deadlineController.abort(), remainingMs);
  const sessionSignal = options.signal
    ? AbortSignal.any([options.signal, deadlineController.signal])
    : deadlineController.signal;

  // @arch-flow-step [AWAIT] Creates running session row and enforces server-side view_only lock on x11vnc.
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
  options.onSessionCreated?.(session.id);

  await setViewOnly(true);

  const tweetQueue: ParsedTweet[] = [];
  const queuedIds = new Set<string>();
  const seenExternalIds = new Set<string>();
  let postsHarvested = 0;
  let postsScored = 0;
  let pageRef: Page | null = null;

  const markAborted = async () => {
    session = await repo.updateSession(session.id, {
      status: "aborted",
      ended_at: new Date().toISOString(),
      posts_harvested: postsHarvested,
      posts_scored: postsScored,
    });
    return session;
  };

  // @arch-flow-step [AWAIT] Persists live harvested/scored counters so PocketBase realtime listeners update immediately.
  const syncSessionProgress = async () => {
    try {
      session = await repo.updateSession(session.id, {
        posts_harvested: postsHarvested,
        posts_scored: postsScored,
      });
    } catch (err) {
      console.warn(
        `[harvester] failed to sync session progress: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  };

  const checkpoint = async (): Promise<boolean> => {
    if (sessionSignal.aborted) return false;
    if (options.waitIfPaused) {
      return options.waitIfPaused();
    }
    return true;
  };

  const handleAuthWallIfPresent = async (page: Page): Promise<SessionRecord | null> => {
    const wall = await browser.detectAuthWall(page);
    if (!wall) return null;
    await repo.updateSettings({ x_auth_status: "auth_required" });
    session = await repo.updateSession(session.id, {
      status: "auth_required",
      ended_at: new Date().toISOString(),
      posts_harvested: postsHarvested,
      posts_scored: postsScored,
      error_message: wall,
    });
    return session;
  };

  const scoreAndUpdatePost = async (
    targetPost: PostRecord,
    operation: "jev_post_score" | "jev_thread_rescore",
    externalId: string,
  ): Promise<{
    post: PostRecord;
    relevance: number;
    isThreadProb: number;
    isActionableUpcoming: number;
    watchlistTriggered: boolean;
  } | null> => {
    if (!jev || !profile) return null;
    try {
      const score = await jev.scorePost({
        post: targetPost,
        scoutInstructions: profile.telegraphic_instructions,
        watchlistRules: rules,
        operation,
        sessionId: session.id,
      });
      const updated = await repo.updatePost(targetPost.id, {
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
      return {
        post: updated,
        relevance: score.relevance,
        isThreadProb: score.is_thread_prob,
        isActionableUpcoming: score.is_actionable_upcoming,
        watchlistTriggered: hasTriggeredWatchlist(
          score.watchlist_matches,
          rules,
          score.is_actionable_upcoming,
        ),
      };
    } catch (err) {
      const label = operation === "jev_thread_rescore" ? "Jev thread rescore" : "Jev scoring";
      console.warn(
        `[harvester] ${label} failed for ${externalId}: ${err instanceof Error ? err.message : String(err)}`,
      );
      return null;
    }
  };

  try {
    const page = await browser.ensurePage();
    pageRef = page;
    await installReadOnlyGuard(page);

    // DOM-first extraction: skip GraphQL response interception and read visible DOM tweets directly.

    await page.goto("https://x.com/home", { waitUntil: "domcontentloaded", timeout: 30000 });
    if (options.signal?.aborted) {
      return await markAborted();
    }

    const initialWall = await handleAuthWallIfPresent(page);
    if (initialWall) {
      return initialWall;
    }

    const passes: Array<"for_you" | "following"> =
      feedMode === "both" ? ["for_you", "following"] : ["for_you"];

    for (const pass of passes) {
      if (postsHarvested >= postCap || Date.now() >= deadlineMs || sessionSignal.aborted) {
        break;
      }
      if (!(await checkpoint())) {
        if (options.signal?.aborted) return await markAborted();
        break;
      }

      if (pass === "following") {
        const followingTab = page.locator('[role="tab"]:has-text("Following")').first();
        const followingVisible = await followingTab
          .waitFor({ state: "visible", timeout: 2000 })
          .then(() => true)
          .catch(() => false);
        if (followingVisible && !sessionSignal.aborted) {
          await followingTab.click().catch(() => undefined);
          await sleepMs(1200, sessionSignal);
        }
      }

      let idleScrolls = 0;
      while (postsHarvested < postCap && Date.now() < deadlineMs && !sessionSignal.aborted) {
        if (!(await checkpoint())) {
          if (options.signal?.aborted) return await markAborted();
          break;
        }

        const currentWall = await handleAuthWallIfPresent(page);
        if (currentWall) {
          return currentWall;
        }

        if (tweetQueue.length === 0) {
          const domTweets = await extractTweetsFromDom(page);
          enqueueUniqueTweets(domTweets, queuedIds, tweetQueue);
        }

        const tweet = tweetQueue.shift();
        if (!tweet) {
          idleScrolls += 1;
          if (idleScrolls > 8) break;
          await humanScrollDown(page, settings.kinematics_config, sessionSignal);
          continue;
        }
        idleScrolls = 0;

        if (await repo.hasSeen(tweet.source, tweet.external_id)) {
          seenExternalIds.add(tweet.external_id);
          continue;
        }

        const existingPost = await repo.getPostByExternalId(tweet.source, tweet.external_id);
        if (existingPost) {
          await repo.markSeen(tweet.source, tweet.external_id);
          seenExternalIds.add(tweet.external_id);
          continue;
        }

        const viewportTweet = await findTweetInViewport(page, tweet.external_id);
        if (viewportTweet) {
          await bringTweetIntoView(page, viewportTweet, sessionSignal);
        }

        let post = await repo.upsertPost({
          source: tweet.source,
          external_id: tweet.external_id,
          url: tweet.url,
          author_handle: tweet.author_handle,
          author_name: tweet.author_name,
          posted_at: tweet.posted_at,
          harvested_at: new Date().toISOString(),
          session_id: session.id,
          text: tweet.text,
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
        seenExternalIds.add(tweet.external_id);
        postsHarvested += 1;
        await syncSessionProgress();

        if (!(await checkpoint())) {
          if (options.signal?.aborted) return await markAborted();
          break;
        }

        let relevance = 0;
        let isThreadProb = 0;
        let watchlistTriggered = false;

        if (jev && profile && !sessionSignal.aborted) {
          const scored = await scoreAndUpdatePost(post, "jev_post_score", tweet.external_id);
          if (scored) {
            post = scored.post;
            relevance = scored.relevance;
            isThreadProb = scored.isThreadProb;
            watchlistTriggered = scored.watchlistTriggered;
            postsScored += 1;
            await syncSessionProgress();
          }
        }

        // Only expand "Show more" on relevant or watchlist-triggered posts, then pause & refresh.
        if (
          (relevance >= settings.default_relevance_threshold || watchlistTriggered) &&
          !tweet.is_promoted &&
          !sessionSignal.aborted
        ) {
          const expandedText = await expandShowMoreIfVisible(
            page,
            tweet.external_id,
            sessionSignal,
          );
          if (expandedText && expandedText.length > post.text.length) {
            await sleepMs(1000, sessionSignal);
            try {
              post = await repo.updatePost(post.id, { text: expandedText });
            } catch (err) {
              console.warn(
                `[harvester] failed to save expanded text for ${tweet.external_id}: ${formatErrorDetails(err)}`,
              );
            }
          }
        }

        const shouldExpandThread =
          (isThreadProb >= THREAD_PROB_TRIGGER || tweet.has_self_thread_cue) &&
          relevance >= THREAD_RELEVANCE_FLOOR;

        if (shouldExpandThread && !tweet.is_promoted && !sessionSignal.aborted) {
          const thread = await collectSelfThread(
            page,
            tweet,
            settings.kinematics_config,
            sessionSignal,
          );
          if (thread.count > 1 && !sessionSignal.aborted) {
            try {
              post = await repo.updatePost(post.id, {
                text: thread.text,
                is_thread: true,
                thread_post_count: thread.count,
              });
              if (jev && profile) {
                const rescored = await scoreAndUpdatePost(
                  post,
                  "jev_thread_rescore",
                  tweet.external_id,
                );
                if (rescored) {
                  post = rescored.post;
                  relevance = rescored.relevance;
                  watchlistTriggered = rescored.watchlistTriggered;
                }
              }
            } catch (err) {
              console.warn(
                `[harvester] failed to save expanded thread for ${tweet.external_id}: ${formatErrorDetails(err)}`,
              );
            }
          }
          if (!sessionSignal.aborted) {
            await page
              .goBack({ waitUntil: "domcontentloaded", timeout: 15000 })
              .catch(() => undefined);
            await sleepMs(800, sessionSignal);
            if (!page.url().includes("/home") && !sessionSignal.aborted) {
              await page.goto("https://x.com/home", {
                waitUntil: "domcontentloaded",
                timeout: 25000,
              });
            }
            if (pass === "following" && !sessionSignal.aborted) {
              const followingTab = page.locator('[role="tab"]:has-text("Following")').first();
              const followingVisible = await followingTab
                .waitFor({ state: "visible", timeout: 4000 })
                .then(() => true)
                .catch(() => false);
              let restoredFollowing = false;
              if (followingVisible && !sessionSignal.aborted) {
                await followingTab.click().catch(() => undefined);
                await sleepMs(1200, sessionSignal);
                restoredFollowing = (await followingTab.getAttribute("aria-selected")) === "true";
              }
              if (!followingVisible || !restoredFollowing) {
                console.warn("[harvester] failed to restore Following tab; ending Following pass to avoid mixing For You posts");
                break;
              }
            }
          }
        }

        if (!(await checkpoint())) {
          if (options.signal?.aborted) return await markAborted();
          break;
        }

        if (tweet.is_promoted && watchlistTriggered) {
          await sleepMs(promotedWatchDwellMs(settings.kinematics_config), sessionSignal);
        } else if (relevance >= settings.default_relevance_threshold || watchlistTriggered) {
          const effectiveConfig = effectiveKinematicsForPost(
            settings.kinematics_config,
            relevance,
            post.text,
          );
          const readOk = await readTweetInViewport(
            page,
            tweet.external_id,
            post.text,
            effectiveConfig,
            sessionSignal,
            checkpoint,
          );
          if (!readOk && options.signal?.aborted) {
            return await markAborted();
          }
        } else {
          await sleepMs(lowAlignDwellMs(settings.kinematics_config), sessionSignal);
        }

        if (!(await checkpoint())) {
          if (options.signal?.aborted) return await markAborted();
          break;
        }

        // Only scroll down when no unread, unseen queued tweets remain visible in the viewport.
        const remainingVisible = await getVisibleTweetsInViewport(page);
        const visibleQueuedIds = new Set(
          tweetQueue
            .map((q) => q.external_id)
            .filter((id) => !seenExternalIds.has(id)),
        );
        const hasUnreadInViewport = remainingVisible.some(
          (v) => v.externalId !== tweet.external_id && visibleQueuedIds.has(v.externalId),
        );
        if (!hasUnreadInViewport) {
          await humanScrollDown(page, settings.kinematics_config, sessionSignal);
        }
      }
    }

    if (options.signal?.aborted) {
      return await markAborted();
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
    if (options.signal?.aborted) {
      return await markAborted();
    }
    const message = formatErrorDetails(err);
    session = await repo.updateSession(session.id, {
      status: "failed",
      ended_at: new Date().toISOString(),
      posts_harvested: postsHarvested,
      posts_scored: postsScored,
      error_message: message,
    });
    return session;
  } finally {
    clearTimeout(deadlineTimer);
    await browser.close().catch(() => undefined);
    await setViewOnly(false);
  }
}
