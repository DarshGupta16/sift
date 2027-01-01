# Sift — Architectural Specification (v1)

## 1. Purpose & Scope

Sift replaces manual doomscrolling on `x.com` with an automated, self-hosted harvesting, scoring, and briefing pipeline. A background browser session browses `x.com` on a circadian schedule, extracts unseen posts from the visible timeline DOM, scores them against a compiled taste profile and user-defined Watchlist rules using TypeSafe AI's Jev, and publishes a daily edition on a local web dashboard. Regular timeline harvesting uses DOM extraction; the declarative GraphQL parser (`packages/core/src/parser.ts`) remains available for offline tests and fixture parsing.

* **Deployment model:** Single-user, self-hosted Docker Compose stack intended for an always-on host.
* **Source scope (v1):** `x.com` exclusively. Every stored item carries a `source` tag (`"x"`) and flows through a typed ingestion seam to support a v2 Chrome Shadowing Extension and additional platforms (e.g., YouTube Shorts) without schema rewrites.
* **Account posture (v1):** Strictly read-only on `x.com`. Sift scrolls, dwells, expands `"Show more"` blocks, and opens self-reply threads; it never likes, reposts, replies, or bookmarks.

---

## 2. Canonical Domain Glossary

Use one term per concept across code, schemas, and prompts:

* **Post:** A single tweet or concatenated self-reply thread stored as one row in `posts`.
* **Session:** One bounded Playwright browsing run against `x.com` (scheduled, manual, or bootstrap).
* **Scout Instructions:** The compiled, telegraphic predicate list passed to Jev for `relevance` scoring.
* **Watchlist Rule:** A user-defined radar trigger compiled into an atomic Jev `Noul` that bypasses the main relevance cutoff.
* **Brief:** The post-session LLM synthesis for a calendar day, containing Main Focus, Daily Summary, and Watchlist Highlights.
* **Audit Gate:** The fast, low-cost LLM check that decides whether new user feedback justifies patching the active taste profile.

---

## 3. System Topology

Two Docker services run inside Docker Compose over an internal bridge network. `app` runs the SvelteKit web server and PocketBase in one container; `worker` isolates Chromium and its control/noVNC services. The app exposes the dashboard and PocketBase Admin UI only on host loopback by default; worker ports remain internal:

| Container / Component | Runtime / Stack | Responsibilities |
| --- | --- | --- |
| **`app` — Web Server + Database** | TypeScript, SvelteKit (`@sveltejs/adapter-node`), PocketBase `v0.40.6`, Bun 1.5+ | Serves the installable PWA dashboard (SWR service-worker caching, offline ops outbox, per-field LWW sync) and 5-step onboarding wizard; exposes server API routes (including `/api/ingest` and `/api/events` SSE relay from PocketBase realtime); encrypts/decrypts provider API keys; runs web-side Jev/LLM calls; proxies the `noVNC` WebSocket at `/api/novnc/ws`. PocketBase uses embedded SQLite/WAL, serves its REST API and Admin UI (`/_/`), and is reachable by the worker at `http://app:8090`. All 12 collections have superuser-only (`null`) API rules. |
| **`worker` — Harvester Worker** | TypeScript, Playwright Chromium (Bun 1.5+ on slim Debian/Bun base image), `Xvfb` + `fluxbox` + `x11vnc` + `websockify` + `noVNC` | Runs headed Chromium (`headless: false`) with a persistent user-data volume (`shm_size: "2gb"`); executes scheduled, manual, and bootstrap sessions via DOM extraction; enforces a two-layer `view_only` lock; wraps PocketBase requests with single-flight superuser re-authentication; runs Jev scoring/retries, post-session Brief synthesis, direct nightly audits, and TTL pruning. |

Workspace management, scripts, and offline tests use **Bun 1.5+** (`bun.lock`, `bun test`). Linting and formatting use **Biome** (`biome.json`). All Web Server and Worker reads and writes pass through a single typed TypeScript repository module wrapping the PocketBase SDK. Neither service scatters raw PocketBase filter strings outside this seam.

---

## 4. Core Workflows

### 4.1 First-Run Onboarding (5 Steps)

On first launch, `/` redirects to `/onboarding` until `settings.onboarding_completed == true`. The worker's circadian scheduler stays paused until **all three** hold: `settings.onboarding_completed == true`, `settings.x_auth_status == "authenticated"`, and an active `taste_profile` row exists.

1. **System, API Keys & Model Slots:** Displays health checks (PocketBase, Harvester Worker, Chromium/`noVNC`), timezone input (browser auto-detection when unset/default UTC; governs circadian windows and `brief_date`), Jev API key, LLM base URL + API key, optional separate audit LLM base URL/key overrides, and model IDs/reasoning-effort settings for both slots. **Save & Test Connections** tests configured providers. API keys are encrypted at rest in PocketBase `settings` using AES-256-GCM keyed by `SIFT_ENCRYPTION_KEY`.
2. **Connect X Account (`noVNC` Auth):** Opens the embedded browser in interactive mode (`view_only = false`) and navigates to `https://x.com/i/flow/login`. The user logs in, finishes 2FA, and solves any captcha directly in the pane. Clicking **Verify Login** confirms the `auth_token` cookie and authenticated home timeline DOM, saves `x_auth_status = "authenticated"`, and releases interactive mode.
3. **Taste Profile Bootstrap:** Offers a read-only scrape of up to 150 items across Bookmarks, Likes, and the account profile timeline, executed as a `sessions` row with `window_label = "bootstrap"` under the single-browser lock, or a manual plain-English description fallback. `llm_strong_model` compiles `human_summary` and CNL `telegraphic_instructions` for user review, editing, and confirmation.
4. **Starter Watchlist Rules *(Optional, Skippable)*:** Quick-add 0 or more Watchlist rules compiled immediately by `llm_strong_model`.
5. **Schedule & Launch:** Toggle/edit the pre-seeded circadian windows, `feed_mode`, and `session_post_cap`, then choose **Finish & Run First Session** or **Finish & Wait for Schedule**.

Onboarding intentionally excludes kinematics/WPM tuning, `parser_mappings`, `model_pricing`, TTL retention settings, and PocketBase Admin UI setup.

### 4.2 Authentication & Embedded Browser (`noVNC`)

Sift never clones host browser profiles or OS-encrypted cookies. Instead, headed Chromium maintains a genuine, long-lived profile inside a mounted Docker volume.

* **Live Watch Mode:** Whenever a session holds the single-browser lock, the dashboard's **Browser** tab enforces `view_only` on two layers (`@novnc/novnc` client `viewOnly` option and worker-side `x11vnc -R viewonly`) so the user watches Playwright scroll and expand threads without accidental cursor or wheel interference.
* **Interactive Takeover:** When no session holds the lock—or when a run halts in `auth_required`—the **Browser** tab unlocks interactive control (`view_only = false`, `x11vnc -R noviewonly`) so the user logs into `x.com`, completes 2FA, or solves captchas directly.

### 4.3 Scheduling, Manual Runs & Stopping Rules

* **Circadian Windows:** The worker reads `settings.schedule_windows` (pre-seeded with `morning`, `midday`, and `late_night`; editable, addable, and deletable) and computes a deterministic daily target minute via FNV-1a hash in `[0, Math.min(jitter_minutes, span)]` from `start_time` (or `start_time` directly when `jitter_minutes <= 0`), using `settings.timezone`. `settings.window_run_history` records completed or explicitly aborted scheduled windows by local date so they do not relaunch the same day.
* **Manual Trigger & Controls:** The **Browser** page starts sessions with `window_label = "manual"` and optional `feed_mode`/`session_post_cap` overrides. It also exposes Pause, Resume, and Stop controls and a live session/post view. Only one session may hold the browser lock at a time.
* **Feed Targets:** Scrapes `For You` by default, with an optional `both` mode that adds a `Following` pass within the same session cap and timeout.
* **Stop Condition:** Every session terminates on whichever arrives first: `session_post_cap` unique unseen posts harvested, or `session_timeout_min` elapsed wall-clock time. The worker checks `seen_items` before scoring so resurfaced posts skip straight past Jev.

### 4.4 DOM-first Extraction, Threads & External Articles

1. **Regular Timeline Harvesting (DOM-first):** Playwright reads visible `article[data-testid="tweet"]` elements from the X timeline, deduplicates by status ID, and scrolls to discover more. The current DOM extractor captures visible text, status ID, author handle, timestamp, and a basic promoted-post cue; it does not currently populate quoted text, external URLs, or a self-thread cue. `posts.text` and `posts.quoted_text` allow up to `50,000` characters. The worker-side GraphQL response handler and LLM drift-repair pipeline have been removed; `packages/core/src/parser.ts` remains for offline fixture tests.
2. **Long Posts & Self-Reply Threads:**
   * The worker scores the initially visible text first. Only posts that clear the relevance threshold or trigger a Watchlist rule are expanded with `"Show more"`; the expanded text is persisted (non-fatal warning on save error), and is not independently re-scored unless thread expansion also occurs.
   * When `(is_thread_prob >= 0.70 OR DOM/GraphQL self_thread cue)` **and** `relevance >= 0.60`, Playwright opens the status view and concatenates consecutive posts by the same author into one `posts` row (`is_thread = true`, `thread_post_count = N`). Save failures are logged with PocketBase response details without aborting the harvest. On success, it performs a follow-up Jev pass over the combined text and updates the scores. The current DOM extractor does not supply a self-thread cue, so regular timeline thread expansion depends on the Jev probability.
3. **External Linked Articles:** `packages/core/src/readability.ts` provides an SSRF-safe HTTP + `@mozilla/readability` (`jsdom`) extractor tested offline, though the background `article-fetcher` worker job has been removed and regular DOM harvesting does not queue external URLs.

### 4.5 Behavioral & Dwell Contracts

Dwell timing balances anti-bot realism against X's recommendation feedback loop:

* **Low-alignment posts & non-matching ads:** Pause for the configured interval (defaults `300–700 ms`) before scrolling past.
* **Promoted posts matching a Watchlist rule:** Pause for a randomized `1.8–7 s` (capped by the configured maximum) before scrolling past.
* **Relevant posts and threads:** Compute a minimum `1.2 s` read duration from word count and configured WPM (default `400 WPM`, ±18% jitter). Relevance ≥0.70 reduces effective WPM to 0.9×; relevance ≥0.90 with at least two paragraphs and 240 words reduces it to 0.8×. A viewport/paragraph-aware reader scrolls through long content; scroll velocity easing and viewport thresholds are currently code-defined rather than settings.

---

## 5. Jev Scoring Contract (`POST /v1/systemone`)

Uses TypeSafe AI's official `@typesafe-ai/sdk` (`TypeSafeClient`, `noul`, `score`) against `https://api.typesafe.ai/v1/systemone`. Every scoring call sends **strictly text-only** inputs (`state` + `questions`). Sift performs zero image or video scoring passes in v1. One parallel `systemOne()` request evaluates **5 fixed questions plus 1 atomic `Noul` per enabled Watchlist rule**:

| Question ID | Primitive | Captured Output | Purpose |
| --- | --- | --- | --- |
| `relevance` | `Noul` | `noul` (`0..1`) | Alignment against active `taste_profile.telegraphic_instructions`. Drives dwell behavior and dashboard filtering. |
| `substance` | `Score` (`0–2`) | `score`, `confidence`, `probabilities` | `0`: noise / engagement bait; `1`: useful news or commentary; `2`: original insight or deep technical breakdown. |
| `is_thread` | `Noul` | `noul` (`0..1`) | Detects multi-post chains alongside DOM/GraphQL cues. |
| `is_breaking_news` | `Noul` | `noul` (`0..1`) | Surfaces major developing events for Main Focus and the Daily Brief. |
| `is_actionable_upcoming` | `Noul` | `noul` (`0..1`) | Separates open/upcoming events from past recaps for Watchlist rules with `require_upcoming = true`. |
| `watch_<slug>` *(× N)* | `Noul` | `noul` (`0..1`) | Parallel radar check (ads included). Fires when `noul >= rule.threshold` (and `is_actionable_upcoming >= 0.60` when `require_upcoming = true`). |

Sift stores **every** returned Watchlist probability on the post so threshold adjustments recalculate dashboard matches retroactively without re-scoring.

---

## 6. Taste Profile, CNL Rule & LLM Routing

### 6.1 Provider-Agnostic Dual-Slot LLM Client

An OpenAI-compatible client routes generative work across two user-configured model slots (each with an optional `reasoning_effort` setting: `""` provider default, `"none"`, `"minimal"`, `"low"`, `"medium"`, `"high"`, `"xhigh"`, or `"max"` — allowing the same model ID such as `gpt-6-luna` to run cheaply on `"low"`/`"none"` for auditing and on `"high"` for strong tasks; `temperature` is omitted automatically when a reasoning effort other than `"none"` is active). By default, `llm_audit_model` shares the primary provider base URL and API key, with optional separate `llm_audit_base_url` and `llm_audit_api_key` overrides:

* **`llm_audit_model` (cheap / fast):** Executes the Incremental Audit Gate.
* **`llm_strong_model` (strong):** Executes Bootstrap/Full Profile Compilation, Incremental Profile Patching, Watchlist Rule Compilation, Post-Session Brief Synthesis, and Schema-Drift Repair.

### 6.2 Scout Instruction CNL Invariant (Strict)

Whenever the LLM writes or patches `taste_profile.telegraphic_instructions` or `watchlist_rules.jev_instructions`, the prompt enforces a strict hybrid of **E-Prime** (zero forms of *"to be"*) and **ASD-STE100** (active voice, short single-clause statements, concrete observable terms, one meaning per word). Every instruction states an actionable condition a post must satisfy (e.g., *"The post presents original benchmarks, source code, or mechanical explanations"* rather than *"The post is insightful"*).

### 6.3 Bootstrap & Profile Recompilation

* **Bootstrap:** Playwright scrapes up to 150 existing items across Bookmarks, Likes, and the user's profile timeline → `llm_strong_model` generates `human_summary` + CNL `telegraphic_instructions` → user reviews and confirms before autonomous runs begin.
* **Incremental Audit:** Selects unaudited posts where `feedback == "down"` **or** `user_note != null`. The Audit Gate decides whether the feedback justifies a profile update; a no-op marks those posts audited, while a positive decision invokes `llm_strong_model` to create a new profile version. Nightly maintenance runs at 03:30 local time using a direct synchronous call. The Audits page can trigger a run and inspect queued feedback, request payloads, results, and run history. The Settings-page incremental recompile also uses a direct call. (OpenAI Batch API polling and UI were removed.)
* **Recompile Profile — Full (manual):** Repeats the worker's bootstrap scrape and compiles a new profile version for review.

---

## 7. PocketBase Data Schema (12 Collections)

All 12 collections set PocketBase API rules to `null` (superuser-only). The Web Server and Worker authenticate as `_superusers`. The worker wraps `pb.send` with single-flight superuser re-authentication on token loss (401 or superuser 403).

| Collection | Fields & Types | Rules & Notes |
| --- | --- | --- |
| **`posts`** | `source` (`"x"`), `external_id`, `url`, `author_handle`, `author_name`, `posted_at`, `harvested_at`, `session_id` (rel → `sessions`), `text` (max `50,000`), `is_thread` (bool), `thread_post_count` (int), `is_promoted` (bool), `quoted_text` (nullable, max `50,000`), `external_urls` (JSON `string[]`), `article_text` (nullable), `article_status` (`"none"|"pending"|"ok"|"failed"`), `score_status` (`"unscored"|"scored"|"failed"`), `jev_model`, `relevance` (float), `substance_score` (float), `substance_confidence` (float), `substance_probs` (JSON), `is_thread_prob` (float), `is_breaking_news` (float), `is_actionable_upcoming` (float), `watchlist_matches` (JSON `{ rule_id, slug, prob }[]`), `pinned` (bool), `feedback` (`"none"|"up"|"down"`), `user_note` (nullable), `feedback_audited` (bool), `updated_at` / field-level LWW timestamps | Composite unique index `(source, external_id)`. Commits per post during sessions. Retains below-threshold posts for Brief synthesis until TTL pruning. |
| **`collections`** | `name`, `description`, `color`, `icon`, `created`, `updated` | User-curated folders for saved posts with custom colors and icons. |
| **`collection_items`** | `collection_id` (rel → `collections`), `post_id` (rel → `posts`), `saved_note` (Markdown, independent from `posts.user_note`), `added_at` | Membership join table. Posts belonging to at least one collection are protected from TTL pruning. |
| **`seen_items`** | `source` (`"x"`), `external_id`, `seen_at` (date) | Composite unique index `(source, external_id)`. Lightweight deduplication tombstone retained for `seen_ttl_days` (default `30`). |
| **`watchlist_rules`** | `slug` (unique), `user_intent`, `jev_instructions` (CNL), `criteria_true`, `criteria_false`, `threshold` (float, default `0.70`), `require_upcoming` (bool), `enabled` (bool) | Compiled via `llm_strong_model` on create or intent edit. |
| **`taste_profile`** | `version` (int), `is_active` (bool), `human_summary`, `telegraphic_instructions` (CNL), `compile_mode` (`"bootstrap"|"incremental"|"full"|"manual"`), `audit_diff_note`, `created` | Append-only versioning. Once onboarding completes, exactly one row holds `is_active == true`. |
| **`briefs`** | `brief_date` (`YYYY-MM-DD`, unique), `session_id` (rel → latest `sessions`), `main_focus` (JSON max 4: `{ post_id, category, reason }[]`), `daily_summary_md`, `watchlist_highlights` (JSON `{ post_id, title, deadline, signup_url }[]`), `corpus_count` (int), `updated` | Brief job runs after completed sessions when LLM credentials are configured (and on manual regenerate); it reads that local day's harvested posts (query limit 500) and sends up to 40 ranked candidates to synthesis. |
| **`sessions`** | `window_label` (string), `status` (`"running"|"completed"|"auth_required"|"failed"|"aborted"`), `feed_mode`, `post_cap` (int), `started_at`, `ended_at`, `posts_harvested`, `posts_scored`, `schema_drift_events`, `error_message`, `drift_alert` (bool) | Enforces single-browser lock: at most one row holds `status == "running"`. |
| **`parser_mappings`** | `version` (int), `is_active` (bool), `target_endpoint` (`"HomeTimeline"|"TweetDetail"|"Likes"|"Bookmarks"|"UserTweets"`), `mapping_json` (JSON), `repair_source` (`"seed"|"llm_auto"|"manual"`), `validated_sample_count`, `created` | At most one active row per `target_endpoint`. Declarative field-extraction paths only. Never stores executable code. |
| **`usage_logs`** | `created`, `session_id` (nullable rel → `sessions`), `provider`, `model`, `operation` (`"jev_post_score"|"jev_thread_rescore"|"llm_bootstrap_compile"|"llm_audit_gate"|"llm_incremental_patch"|"llm_full_compile"|"llm_digest_synthesis"|"llm_drift_repair"|"llm_watchlist_compile"`), `input_tokens` (int), `output_tokens` (int), `estimated_cost_usd` (float) | Single source of truth for token and cost analytics. **Never auto-pruned.** Snapshots `estimated_cost_usd` at write time. |
| **`audit_runs`** | `mode` (`"direct"|"manual_recompile"`), `status`, `model`, `base_url`, `post_ids`, feedback snapshot, request payload, gate result/rationale, `should_update`, resulting profile version, timestamps, estimated cost, error, created/updated | Persistent audit history for review on the Audits page. (OpenAI Batch API polling and UI were removed.) |
| **`settings`** | Singleton (`singleton_key = "default"`): `schedule_windows` (JSON `{ id, label, start_time, end_time, jitter_minutes, enabled }[]`), `window_run_history` (JSON `{ [window_id]: YYYY-MM-DD }`), `feed_mode` (`"for_you"|"both"`), `session_post_cap` (default `80`), `session_timeout_min` (default `25`), `default_relevance_threshold` (`0.75`), `curated_feed_limit` (default `40`), `post_ttl_days` (`14`), `seen_ttl_days` (`30`), `timezone`, `onboarding_completed` (bool), `onboarding_step`, `x_auth_status` (`"unknown"|"authenticated"|"auth_required"`), `last_bootstrap_at`, `kinematics_config` (JSON), `jev_model`, `llm_audit_model`, `llm_strong_model`, `llm_audit_reasoning_effort`, `llm_strong_reasoning_effort`, `llm_base_url`, `llm_audit_base_url`, `typesafe_api_key_enc`, `llm_api_key_enc`, `llm_audit_api_key_enc`, `model_pricing` (JSON `{ [model_id]: { input_per_1m_usd, output_per_1m_usd } }`) | Pre-seeds default circadian windows and pricing for Jev (`$0.042/1M` input, `$0` output), `gpt-4o-mini`, and `gpt-4o`. `*_enc` fields store AES-256-GCM ciphertext (`enc:v1:<iv>:<tag>:<ct>`) keyed by `SIFT_ENCRYPTION_KEY` and are masked on API reads. |

---

## 8. Dashboard Surfaces

The dashboard uses an editorial, reading-room aesthetic (serif display headings, readable sans body copy, monospace metadata and metrics, warm paper light theme and deep ink dark theme) with a persistent **light/dark toggle**. It ships as an installable **PWA** with SWR service-worker caching, an offline ops outbox, and per-field last-write-wins (LWW) sync for supported edits. Live updates arrive via `/api/events` (SSE relay from PocketBase realtime). Persistent banners appear across pages for `auth_required` and `drift_alert` states.

1. **Edition (`/`):** Displays the day's Markdown Daily Brief, up to **4 deduplicated Main Focus posts** in a focus carousel, and Watchlist Highlights with available deadlines/signup links. Brief links can show an in-app tweet preview on hover/focus. A manual **Regenerate Brief** action re-synthesizes the current local-day corpus.
2. **Radar (`/watchlist`):** Lists posts matching enabled Watchlist rules, labels promoted posts, and allows rules to be added, enabled/disabled, or deleted. Event titles, deadlines, and signup links appear in the Edition's Watchlist Highlights when supplied by brief synthesis.
3. **Feed (`/feed`):** Curated post list with full-text post search (across content and author fields, bypassing the default feed limit), view-local relevance and item-count sliders, relevance/newest sorting, pinned-only filter, and per-post feedback, notes, collection saving, and pin controls. Slider changes do not update saved settings or stored scores; pins bypass the relevance cutoff.
4. **Collections (`/collections` & `/collections/[id]`):** Organize saved posts into custom color/icon collections with independent Markdown notes, SWR/prefetch caching, and SSE sync.
5. **Browser (`/browser`):** Embedded `noVNC` stream proxied at `/api/novnc/ws` (`view_only` during active sessions; interactive while idle), live session/post view, recent session history, and Run Now/Pause/Resume/Stop controls. Run Now accepts per-session feed-mode and post-cap overrides.
6. **Audits (`/audits`):** Shows unaudited feedback, request preview, and direct audit run history; supports manual audit triggers.
7. **Usage (`/analytics`):** Displays lifetime token/cost totals and a selectable Daily/Weekly/Monthly timeframe with operation/model breakdowns.
8. **Settings (`/settings`):** Review/edit taste profiles and history, trigger Incremental or Full recompilation, manage API credentials/model slots and reasoning effort, configure schedule/feed/caps/retention/kinematics/pricing, manage Watchlist rules, and review parser mappings.

---

## 9. Hard Invariants

1. **Single-Browser Lock:** Never launch two Playwright sessions concurrently (`sessions` permits at most one `status == "running"` row).
2. **Read-Only X Posture:** Execute zero write mutations on `x.com` in v1.
3. **Strict Text-Only Jev Scoring:** Send only text payloads to TypeSafe Jev; never send images or videos.
4. **No Off-Domain Playwright Navigation:** Keep the Playwright tab strictly on `x.com`; fetch external URLs only via background HTTP + Readability.
5. **Data-Only Self-Healing:** Restrict schema-drift repairs to declarative JSON path configs verified by a deterministic validator; never execute LLM-generated code.
6. **Usage Ledger:** Record reported token counts for metered Jev/LLM model calls in `usage_logs` and snapshot estimated cost using configured model pricing at write time.
7. **Retention & Audit Protection:** Retain `pinned == true` posts and posts saved in any `collections` (`collection_items`) indefinitely. Auto-prune unpinned, uncollected posts older than `post_ttl_days` **only when** unaudited actionable feedback does not exist (`(feedback == "down" OR user_note != null)` requires `feedback_audited == true` before deletion). Never prune `usage_logs`.

---

## 10. Failure Modes & Degradation

| Failure Mode | Required Behavior |
| --- | --- |
| **Login wall, captcha, or account lock** | Abort the session immediately with zero retries; write `sessions.status = "auth_required"`; display a persistent recovery banner on the dashboard; unlock interactive mode on the **Browser** tab. |
| **X GraphQL schema drift** | The live worker GraphQL handler and auto-repair pipeline were removed; regular timeline and bootstrap harvesting use DOM extraction. `packages/core/src/parser.ts` remains tested offline against recorded JSON fixtures. |
| **Jev API outage or rate limit** | Persist harvested posts with `score_status = "unscored"` and score them in a decoupled retry worker pass. Never re-scrape `x.com` to recover missing scores. |
| **External link paywall, timeout, or block** | Mark `article_status = "failed"` and continue. Never block post persistence, scoring, or Brief synthesis. |
| **Mid-session worker or Playwright crash** | Commit each post individually as processed so partial runs survive intact; reconcile stale `"running"` session locks to `"failed"` on worker restart. |

---

## 11. Testing Seams & Ungrillable Parameters

### Testing Seams (Offline / Deterministic)

Every core module exposes an interface testable without hitting live `x.com` or paid APIs:

* **Repository Seam:** Typed PocketBase adapter mockable with in-memory fixtures.
* **GraphQL Parser & Drift Validator:** Pure function accepting recorded GraphQL JSON fixtures + `mapping_json` and returning normalized post DTOs or drift errors.
* **Jev Scorer Client:** Typed wrapper returning deterministic stub probabilities for threshold, thread-trigger, and Watchlist bypass tests.
* **Readability Extractor:** Pure HTML-to-text extractor tested against saved article snapshots.
* **LLM Jobs (Audit Gate, Compiler, Synthesizer, Drift Repair):** Mockable OpenAI-compatible transport asserting CNL prompts, Audit Gate no-op short-circuits, Main Focus deduplication (max 4), and `usage_logs` recording.
* **Ingest Seam (`/api/ingest`):** Typed HTTP boundary currently accepts validated `x` post/feedback payloads; the Chrome extension client remains out of scope.

### Ungrillable Parameters (Config-Owned, Not Frozen in Spec)

WPM, WPM jitter, dwell bands, and micro-scroll step/pause bounds are configurable through `settings.kinematics_config`. The cubic velocity curve, viewport/paragraph thresholds, and exact prompt wording are implementation details subject to empirical tuning rather than settings-owned parameters.

---

## 12. Out of Scope (v1)

* Multi-user accounts, authentication, or hosted multi-tenant SaaS.
* Automated likes, replies, reposts, bookmarks, or any `x.com` write actions.
* Chrome Shadowing Extension (deferred to v2 via `/api/ingest`).
* YouTube Shorts, Instagram, or other non-X platforms (deferred to v2 via the Harvester seam).
* Image, flyer, or video scoring in Jev.
* Cloning host desktop browser profiles or OS-encrypted cookies.
* Outbound notification channels (Telegram, email, push alerts).
