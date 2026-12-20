# Sift — Architectural Specification (v1)

## 1. Purpose & Scope

Sift replaces manual doomscrolling on `x.com` with an automated, self-hosted harvesting, scoring, and briefing pipeline. A background browser session browses `x.com` on human-like circadian schedules, classifies every post against a compiled taste profile and user-defined Watchlist rules using TypeSafe AI's Jev, and publishes a finite daily edition on a local web dashboard.

* **Deployment model:** Single-user, self-hosted Docker Compose stack running 24/7 on an always-on Linux host.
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

Two decoupled Docker services run inside Docker Compose over an internal bridge network (`app` co-locates the lightweight Web Server and PocketBase SQLite engine; `worker` isolates Chromium so browser crashes or restarts never disturb the database or dashboard):

| Container / Component | Runtime / Stack | Responsibilities |
| --- | --- | --- |
| **`app` — Web Server** | TypeScript, SvelteKit (Bun 1.5+, `@sveltejs/adapter-node`) | Serves the local dashboard UI (editorial reading-room theme with light/dark toggle) and 5-step onboarding wizard; exposes server API routes (including `/api/ingest` v2 seam and `/api/events` SSE relay from PocketBase realtime); encrypts/decrypts provider API keys; runs Jev/LLM calls server-side; proxies the `noVNC` WebSocket at `/api/novnc/ws`. |
| **`app` — Database** | PocketBase `v0.40.6` (pinned) | Runs alongside the Web Server inside `app` (loopback `127.0.0.1:8090` on host only, reachable internally by `worker` at `http://app:8090`). Owns the embedded SQLite WAL database, single-writer serialization, realtime event stream, REST API, and Admin UI (`/_/`). All 9 collections set API rules to `null` (superuser-only). |
| **`worker` — Harvester Worker** | TypeScript, Playwright Chromium-only (Bun 1.5+ on slim Debian/Bun base image), `Xvfb` + `fluxbox` + `x11vnc` + `websockify` + `noVNC` | Isolated container running headed Chromium (`headless: false`) backed by a persistent user-data volume (`shm_size: "2gb"`); executes scheduled, manual, and bootstrap sessions; intercepts GraphQL responses; enforces two-layer `view_only` lock; runs Jev scoring, background `@mozilla/readability` fetches, post-session Brief synthesis, nightly incremental audits, and TTL pruning. |

Workspace management, scripts, and offline tests use **Bun 1.5+** (`bun.lock`, `bun test`). Linting and formatting use **Biome** (`biome.json`). All Web Server and Worker reads and writes pass through a single typed TypeScript repository module wrapping the PocketBase SDK. Neither service scatters raw PocketBase filter strings outside this seam.

---

## 4. Core Workflows

### 4.1 First-Run Onboarding (5 Steps)

On first launch, `/` redirects to `/onboarding` until `settings.onboarding_completed == true`. The worker's circadian scheduler stays paused until **all three** hold: `settings.onboarding_completed == true`, `settings.x_auth_status == "authenticated"`, and an active `taste_profile` row exists.

1. **System, API Keys & Model Slots:** Displays live health checks (PocketBase, Harvester Worker, Chromium/`noVNC`), timezone selector (auto-detected from browser, governs circadian windows and `brief_date`), Jev API key input, LLM base URL + API key input, optional separate audit LLM base URL/key overrides, model IDs for both slots (`llm_audit_model`, `llm_strong_model`), and a **Test Connections** button. API keys are encrypted at rest in PocketBase `settings` using AES-256-GCM keyed by `SIFT_ENCRYPTION_KEY` from `.env` (with optional `.env` fallback).
2. **Connect X Account (`noVNC` Auth):** Opens the embedded browser in interactive mode (`view_only = false`) and navigates to `https://x.com/i/flow/login`. The user logs in, finishes 2FA, and solves any captcha directly in the pane. Clicking **Verify Login** confirms the `auth_token` cookie and authenticated home timeline DOM, saves `x_auth_status = "authenticated"`, and releases interactive mode.
3. **Taste Profile Bootstrap:** Offers the recommended read-only scrape (~150 items across Likes, Bookmarks, and Reposts, executed as a `sessions` row with `window_label = "bootstrap"` under the single-browser lock) or a manual plain-English description fallback for new/sparse accounts. `llm_strong_model` compiles `human_summary` and CNL `telegraphic_instructions` for user review, editing, and confirmation as version 1.
4. **Starter Watchlist Rules *(Optional, Skippable)*:** Quick-add 0 or more Watchlist rules compiled immediately by `llm_strong_model`.
5. **Schedule & Launch:** Toggle/edit the pre-seeded circadian windows, `feed_mode`, and `session_post_cap`, then choose **Finish & Run First Session** or **Finish & Wait for Schedule**.

Onboarding intentionally excludes kinematics/WPM tuning, `parser_mappings`, `model_pricing`, TTL retention settings, and PocketBase Admin UI setup.

### 4.2 Authentication & Embedded Browser (`noVNC`)

Sift never clones host browser profiles or OS-encrypted cookies. Instead, headed Chromium maintains a genuine, long-lived profile inside a mounted Docker volume.

* **Live Watch Mode:** Whenever a session holds the single-browser lock, the dashboard's **Browser** tab enforces `view_only` on two layers (`@novnc/novnc` client `viewOnly` option and worker-side `x11vnc -R viewonly`) so the user watches Playwright scroll and expand threads without accidental cursor or wheel interference.
* **Interactive Takeover:** When no session holds the lock—or when a run halts in `auth_required`—the **Browser** tab unlocks interactive control (`view_only = false`, `x11vnc -R noviewonly`) so the user logs into `x.com`, completes 2FA, or solves captchas directly.

### 4.3 Scheduling, Manual Runs & Stopping Rules

* **Circadian Windows:** The worker reads `settings.schedule_windows` (pre-seeded with `morning`, `midday`, and `late_night`; freely editable, addable, and deletable) and schedules each enabled window in `settings.timezone` with deterministic daily randomized jitter inside its configured range. `settings.window_run_history` records the last local date each window ran so container restarts do not double-fire.
* **Manual Trigger:** A **Run Now** button on the dashboard starts a session with `window_label = "manual"` and optional per-run overrides (`feed_mode`, `session_post_cap`). The button disables while any session holds the browser lock.
* **Feed Targets:** Scrapes `For You` by default, with an optional `both` mode that appends a short `Following` pass.
* **Stop Condition:** Every session terminates on whichever arrives first: `session_post_cap` unique unseen posts harvested, or `session_timeout_min` elapsed wall-clock time. The worker checks `seen_items` before scoring so resurfaced posts skip straight past Jev.

### 4.4 Hybrid Extraction, Threads & External Articles

1. **Viewport & GraphQL Interception:** Playwright executes human-paced scrolling and DOM clicks (`"Show more"`, thread status links) while passively intercepting X GraphQL responses (`HomeTimeline`, `TweetDetail`, plus `Likes`, `Bookmarks`, and `UserTweets` during bootstrap). A declarative JSON mapping in `parser_mappings` extracts structured fields (`external_id`, `author_handle`, `text` including `note_tweet` long-form text, `is_promoted` via `promotedMetadata`, `self_thread`, `quoted_text`, `external_urls`, timestamps).
2. **Long Posts & Self-Reply Threads:**
* If a post displays `"Show more"`, Playwright clicks it before scoring so Jev sees the complete text.
* When `(is_thread_prob >= 0.70 OR DOM/GraphQL self_thread cue)` **and** `relevance >= 0.60` (relaxed hook floor), Playwright opens the status view, walks consecutive posts matching `author_handle == root_author_handle` until hitting a different handle or X's reply divider, concatenates the chain into one `posts` row (`is_thread = true`, `thread_post_count = N`), executes one follow-up Jev pass over the combined text, and overwrites the preliminary scores.


3. **External Linked Articles:** Only after a post clears the active relevance threshold or triggers a Watchlist rule does the worker fetch its `external_urls` asynchronously via background HTTP + `@mozilla/readability` (`jsdom`). Playwright never navigates away from `x.com` to third-party domains.

### 4.5 Behavioral & Dwell Contracts

Dwell timing balances anti-bot realism against X's recommendation feedback loop:

* **Low-alignment posts & non-matching ads:** Pause `300–700 ms` (brief eye-scan) before scrolling past.
* **Promoted posts matching a Watchlist rule:** Capture immediately, pause up to `7 s` with randomized jitter (never a full long-read dwell), and scroll past.
* **Relevant normal posts, expanded native articles & threads:** Compute read duration from total word count (`base_wpm` ± jitter, default `238 WPM` with `±26%` jitter spanning `~176–300 WPM` per Brysbaert 2019 adult silent non-fiction reading rate) and perform slow micro-scrolls across long content before advancing.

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

* **Bootstrap:** Playwright scrapes up to ~150 existing items across the user's Likes, Bookmarks, and Reposts → `llm_strong_model` generates `human_summary` + CNL `telegraphic_instructions` → user reviews and confirms before autonomous runs begin.
* **Recompile Profile — Incremental (manual + nightly):** Selects only unaudited posts where `feedback == "down"` **or** `user_note != null`. `llm_audit_model` first runs the **Audit Gate** to determine whether the feedback introduces a genuinely new preference or correction. If not, Sift skips compilation entirely and marks those posts `feedback_audited = true`. If warranted, `llm_strong_model` writes a new active `taste_profile` version, records `audit_diff_note`, and marks the posts audited.
* **Recompile Profile — Full (manual):** Repeats the Playwright bootstrap scrape from scratch and compiles a fresh active `taste_profile` version.

---

## 7. PocketBase Data Schema (9 Collections)

All 9 collections set PocketBase API rules to `null` (superuser-only). The Web Server and Worker authenticate as `_superusers`.

| Collection | Fields & Types | Rules & Notes |
| --- | --- | --- |
| **`posts`** | `source` (`"x"`), `external_id`, `url`, `author_handle`, `author_name`, `posted_at`, `harvested_at`, `session_id` (rel → `sessions`), `text`, `is_thread` (bool), `thread_post_count` (int), `is_promoted` (bool), `quoted_text` (nullable), `external_urls` (JSON `string[]`), `article_text` (nullable), `article_status` (`"none"|"pending"|"ok"|"failed"`), `score_status` (`"unscored"|"scored"|"failed"`), `jev_model`, `relevance` (float), `substance_score` (float), `substance_confidence` (float), `substance_probs` (JSON), `is_thread_prob` (float), `is_breaking_news` (float), `is_actionable_upcoming` (float), `watchlist_matches` (JSON `{ rule_id, slug, prob }[]`), `pinned` (bool), `feedback` (`"none"|"up"|"down"`), `user_note` (nullable), `feedback_audited` (bool) | Composite unique index `(source, external_id)`. Commits per post during sessions. Retains below-threshold posts for Brief synthesis until TTL pruning. |
| **`seen_items`** | `source` (`"x"`), `external_id`, `seen_at` (date) | Composite unique index `(source, external_id)`. Lightweight deduplication tombstone retained for `seen_ttl_days` (default `30`). |
| **`watchlist_rules`** | `slug` (unique), `user_intent`, `jev_instructions` (CNL), `criteria_true`, `criteria_false`, `threshold` (float, default `0.70`), `require_upcoming` (bool), `enabled` (bool) | Compiled via `llm_strong_model` on create or intent edit. |
| **`taste_profile`** | `version` (int), `is_active` (bool), `human_summary`, `telegraphic_instructions` (CNL), `compile_mode` (`"bootstrap"|"incremental"|"full"|"manual"`), `audit_diff_note`, `created` | Append-only versioning. Once onboarding completes, exactly one row holds `is_active == true`. |
| **`briefs`** | `brief_date` (`YYYY-MM-DD`, unique), `session_id` (rel → latest `sessions`), `main_focus` (JSON max 4: `{ post_id, category, reason }[]`), `daily_summary_md`, `watchlist_highlights` (JSON `{ post_id, title, deadline, signup_url }[]`), `corpus_count` (int), `updated` | Upserted after every completed session (and on manual regenerate) over that day's full post corpus. |
| **`sessions`** | `window_label` (string), `status` (`"running"|"completed"|"auth_required"|"failed"|"aborted"`), `feed_mode`, `post_cap` (int), `started_at`, `ended_at`, `posts_harvested`, `posts_scored`, `schema_drift_events`, `error_message`, `drift_alert` (bool) | Enforces single-browser lock: at most one row holds `status == "running"`. |
| **`parser_mappings`** | `version` (int), `is_active` (bool), `target_endpoint` (`"HomeTimeline"|"TweetDetail"|"Likes"|"Bookmarks"|"UserTweets"`), `mapping_json` (JSON), `repair_source` (`"seed"|"llm_auto"|"manual"`), `validated_sample_count`, `created` | At most one active row per `target_endpoint`. Declarative field-extraction paths only. Never stores executable code. |
| **`usage_logs`** | `created`, `session_id` (nullable rel → `sessions`), `provider`, `model`, `operation` (`"jev_post_score"|"jev_thread_rescore"|"llm_bootstrap_compile"|"llm_audit_gate"|"llm_incremental_patch"|"llm_full_compile"|"llm_digest_synthesis"|"llm_drift_repair"|"llm_watchlist_compile"`), `input_tokens` (int), `output_tokens` (int), `estimated_cost_usd` (float) | Single source of truth for token and cost analytics. **Never auto-pruned.** Snapshots `estimated_cost_usd` at write time. |
| **`settings`** | Singleton (`singleton_key = "default"`): `schedule_windows` (JSON `{ id, label, start_time, end_time, jitter_minutes, enabled }[]`), `window_run_history` (JSON `{ [window_id]: YYYY-MM-DD }`), `feed_mode` (`"for_you"|"both"`), `session_post_cap`, `session_timeout_min`, `default_relevance_threshold` (`0.75`), `curated_feed_limit`, `post_ttl_days` (`14`), `seen_ttl_days` (`30`), `timezone`, `onboarding_completed` (bool), `onboarding_step`, `x_auth_status` (`"unknown"|"authenticated"|"auth_required"`), `last_bootstrap_at`, `kinematics_config` (JSON), `jev_model`, `llm_audit_model`, `llm_strong_model`, `llm_audit_reasoning_effort`, `llm_strong_reasoning_effort`, `llm_base_url`, `llm_audit_base_url`, `typesafe_api_key_enc`, `llm_api_key_enc`, `llm_audit_api_key_enc`, `model_pricing` (JSON `{ [model_id]: { input_per_1m_usd, output_per_1m_usd } }`) | Pre-seeds default circadian windows and Jev pricing (`$0.042/1M` input, `$0` output). `*_enc` fields store AES-256-GCM ciphertext (`enc:v1:<iv>:<tag>:<ct>`) keyed by `SIFT_ENCRYPTION_KEY` in `.env` and are always masked on API reads. |

---

## 8. Dashboard Surfaces

The dashboard uses an editorial, reading-room aesthetic (serif display headings, readable sans body copy, monospace metadata and metrics, warm paper light theme and deep ink dark theme) with a persistent **light/dark toggle**. Live updates arrive via `/api/events` (SSE relay from PocketBase realtime). Persistent banners appear across all pages for `auth_required` and `drift_alert` states.

1. **Main Focus:** Top spotlight displaying up to **4 deduplicated standout posts** selected by the Brief synthesizer from the day's top relevance, breaking-news, and Watchlist candidates, each carrying a 1-line focus reason.
2. **Daily Brief:** Clustered Markdown synthesis of the day's macro developments drawn from the full corpus (including below-threshold posts), paired with a manual **Regenerate Brief** action.
3. **Watchlist / Radar:** Parallel lane surfacing all posts matching enabled Watchlist rules (including promoted posts clearly badged `Promoted`), plus extracted event titles, deadlines, and signup links.
4. **Curated Feed:** Live-adjustable relevance threshold and item-count sliders operating purely on stored scores; per-post thumbs-up/down, inline user note input, and **Pin** toggle.
5. **Browser Tab:** Embedded `noVNC` stream proxied at `/api/novnc/ws` (`view_only` during active sessions, interactive when idle or `auth_required`), session status indicator, and **Run Now** manual trigger.
6. **Token & Cost Analytics:** Displays **Lifetime totals** (tokens and estimated USD) alongside a **single selectable timeframe toggle** (`Daily` | `Weekly` | `Monthly` — never rendering all timeframes simultaneously), plus breakdowns by `operation` and `model`.
7. **Profile, Watchlist & Settings:** Review/edit `taste_profile`, trigger **Incremental** or **Full** recompilation, manage Watchlist rules, edit circadian windows, update encrypted provider API keys and model slots, adjust `model_pricing`, and tune kinematics/caps.

---

## 9. Hard Invariants

1. **Single-Browser Lock:** Never launch two Playwright sessions concurrently (`sessions` permits at most one `status == "running"` row).
2. **Read-Only X Posture:** Execute zero write mutations on `x.com` in v1.
3. **Strict Text-Only Jev Scoring:** Send only text payloads to TypeSafe Jev; never send images or videos.
4. **No Off-Domain Playwright Navigation:** Keep the Playwright tab strictly on `x.com`; fetch external URLs only via background HTTP + Readability.
5. **Data-Only Self-Healing:** Restrict schema-drift repairs to declarative JSON path configs verified by a deterministic validator; never execute LLM-generated code.
6. **Complete Usage Ledger:** Record every Jev and LLM API response into `usage_logs` with write-time cost snapshotting.
7. **Retention & Audit Protection:** Retain `pinned == true` posts indefinitely. Auto-prune unpinned posts older than `post_ttl_days` **only when** unaudited actionable feedback does not exist (`(feedback == "down" OR user_note != null)` requires `feedback_audited == true` before deletion). Never prune `usage_logs`.

---

## 10. Failure Modes & Degradation

| Failure Mode | Required Behavior |
| --- | --- |
| **Login wall, captcha, or account lock** | Abort the session immediately with zero retries; write `sessions.status = "auth_required"`; display a persistent recovery banner on the dashboard; unlock interactive mode on the **Browser** tab. |
| **X GraphQL schema drift** | Log a `schema_drift` event on the session; capture a redacted structural sample of the payload; request a patched declarative JSON mapping from `llm_strong_model`; run a deterministic validation gate verifying required fields extract cleanly across the sample. Allow at most **2 auto-repair attempts**; promote only on pass. If both fail, degrade to minimal DOM text extraction and raise a dashboard alert. |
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
* **Ingest Seam (`/api/ingest`):** Typed HTTP boundary ready to accept external post/feedback payloads from the v2 Chrome extension.

### Ungrillable Parameters (Config-Owned, Not Frozen in Spec)

Exact kinematic velocity curves, acceleration plateaus, micro-scroll step profiles, personal WPM reading constants, and exact prompt wording belong to empirical tuning. Sift exposes these constants in `settings.kinematics_config` and prompt templates rather than hardcoding them in this blueprint.

---

## 12. Out of Scope (v1)

* Multi-user accounts, authentication, or hosted multi-tenant SaaS.
* Automated likes, replies, reposts, bookmarks, or any `x.com` write actions.
* Chrome Shadowing Extension (deferred to v2 via `/api/ingest`).
* YouTube Shorts, Instagram, or other non-X platforms (deferred to v2 via the Harvester seam).
* Image, flyer, or video scoring in Jev.
* Cloning host desktop browser profiles or OS-encrypted cookies.
* Outbound notification channels (Telegram, email, push alerts).