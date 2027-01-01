# Sift

**Stop doomscrolling X. Read a daily edition instead.**

Sift is a self-hosted, single-user pipeline that browses `x.com` for you on a schedule, scores unseen posts against your taste profile with [TypeSafe AI's Jev](https://typesafe.ai), and publishes a curated daily brief in an editorial web dashboard.

- **Read-only on X:** scrolls, dwells, expands *"Show more"*, and opens self-reply threads. Never likes, reposts, replies, or bookmarks.
- **No cookie cloning:** runs a dedicated headed Chromium session inside Docker with an embedded `noVNC` viewer for login, 2FA, and live watching.
- **Bring your own models:** uses Jev for fast text-only scoring and any OpenAI-compatible LLM endpoint for profile compilation, watchlist rules, daily briefs, and taste audits.
- **Self-hosted & local-first:** runs as two Docker Compose containers bound to `127.0.0.1` by default, with API keys encrypted at rest using AES-256-GCM.

> **Status & disclaimer:** Sift is an experimental personal tool. Automating a logged-in `x.com` session carries the risk of rate limits, captchas, or account restrictions under X's Terms of Service. Use it conservatively and at your own risk.

![Sift Daily Edition dashboard showing the Daily Brief and Main Focus carousel](docs/screenshots/edition.png)

![Sift Browser view showing the embedded live noVNC Chromium window and realtime SSE harvest stream](docs/screenshots/browser.png)

---

## Why Sift exists

X still has some of the best real-time technical writing, research drops, and announcements on the internet. Getting to them usually means trading 45 minutes of attention to rage-bait, engagement farming, and infinite scroll.

Sift separates **collection** from **consumption**:

1. A background browser checks your feed a few times a day during windows you pick.
2. Every unseen post is scored in parallel against a compiled, plain-statement taste profile and any custom Watchlist rules you care about (hackathons, grants, releases, specific topics).
3. Your thumbs-down feedback and notes feed an audit loop that updates your taste profile over time.
4. You open one calm page once a day, read what mattered, save the keepers into Collections, and close the tab.

---

## What's inside

### Pipeline
- **Scheduled & manual harvesting:** runs configurable circadian windows (default: morning, midday, late night) in your local timezone with deterministic daily `jitter_minutes` so runs don't fire on the exact same minute. Also supports manual runs with `For You` or `For You + Following` mode and per-session post caps.
- **DOM-first extraction with thread expansion:** reads visible timeline posts, deduplicates against `seen_items` before calling any API, expands *"Show more"* on relevant posts, and opens high-signal self-reply threads to concatenate them into one row before re-scoring.
- **Parallel Jev scoring (text-only):** one `/v1/systemone` call evaluates `relevance`, `substance` (`0–2`), `is_thread`, `is_breaking_news`, `is_actionable_upcoming`, and one atomic probability per enabled Watchlist rule. Every rule probability is stored so changing a threshold retroactively updates matches without re-scoring.
- **Human-like pacing:** dwell durations scale with word count, relevance, and configured WPM/jitter bounds. Matching promoted posts still linger briefly so Watchlist radar doesn't miss sponsor/event announcements.
- **Daily Brief synthesis:** after completed sessions (or on demand), a strong LLM synthesizes a Markdown daily brief, picks up to 4 deduplicated **Main Focus** posts, and extracts **Watchlist Highlights** with deadlines and signup links.
- **Incremental taste auditing:** nightly maintenance (03:30 local time) and manual triggers evaluate unaudited thumbs-downs and notes. A cheap audit model decides whether the feedback warrants patching your taste profile before invoking the strong model.
- **Retention with guardrails:** pinned posts are kept forever. Unpinned posts older than `post_ttl_days` are pruned only if they have no unaudited actionable feedback. Token/cost analytics in `usage_logs` are never pruned.

### Dashboard (8 views)

| Route | Tab | What it does |
| --- | --- | --- |
| `/` | **Edition** | Daily Markdown brief, up to 4 Main Focus posts in a carousel, Watchlist Highlights, hover/focus tweet previews, and manual **Regenerate Brief**. |
| `/watchlist` | **Radar** | Posts matching enabled Watchlist rules (including promoted posts), plus rule creation, thresholds, `require_upcoming` toggles, and enable/delete controls. |
| `/feed` | **Feed** | Full-text search, view-local relevance and count sliders, relevance/newest sort, pinned filter, feedback buttons, notes, and pins. |
| `/collections` | **Collections** | Organize saved posts into color/icon collections with Markdown notes. |
| `/browser` | **Browser** | Embedded `noVNC` stream (view-only while harvesting, interactive when idle or on `auth_required`), live session feed, run history, and Run / Pause / Resume / Stop controls. |
| `/audits` | **Audits** | Inspect unaudited feedback, request previews, and audit run history; trigger incremental audits manually. |
| `/analytics` | **Usage** | Lifetime token and estimated USD cost totals with Daily / Weekly / Monthly breakdowns by model and operation. |
| `/settings` | **Settings** | Edit taste profiles and history, trigger incremental or full recompilation, configure API keys/model slots/reasoning effort, schedules, retention, kinematics, pricing, and parser mappings. |

The dashboard also ships as an installable **PWA** with a warm paper / deep ink theme toggle, Server-Sent Events (`/api/events`) for live updates, service-worker caching, and an offline outbox with per-field last-write-wins sync for supported edits.

---

## Architecture

Sift runs as two containers on an internal Docker bridge network (`sift_net`):

```mermaid
flowchart LR
  User["Browser / PWA"] -->|"127.0.0.1:3000"| App["app (SvelteKit + Bun)"]
  App <-->|"127.0.0.1:8090"| PB["PocketBase (SQLite/WAL)"]
  Worker["worker (Playwright Chromium)"] <-->|"http://app:8090"| PB
  App <-->|"http://worker:4100 (token auth)"| Worker
  App <-->|"WS proxy /api/novnc/ws"| VNC["Xvfb + x11vnc + noVNC"]
  Worker --- VNC
  Worker -->|"read-only DOM"| X["x.com"]
  Worker --> Jev["TypeSafe AI Jev"]
  Worker --> LLM["OpenAI-compatible LLM"]
  App --> Jev
  App --> LLM
```

- **`app` container:** SvelteKit (`@sveltejs/adapter-node`), Bun 1.5+, and PocketBase `v0.40.6` (SQLite/WAL). All 12 collections use superuser-only (`null`) API rules. Proxies the `noVNC` WebSocket at `/api/novnc/ws` and relays PocketBase realtime events over SSE at `/api/events`.
- **`worker` container:** Bun 1.5+, Playwright Chromium (`headless: false`, `shm_size: 2gb`), `Xvfb`, `fluxbox`, `x11vnc`, and `websockify`. Enforces a two-layer `view_only` lock during active sessions (`@novnc/novnc` client flag + `x11vnc -R viewonly`) so accidental mouse movement never interrupts a harvest. Only one session may hold the browser lock at a time.
- **`packages/core`:** shared TypeScript schemas, PocketBase repository seam (plus an in-memory implementation for offline tests), AES-256-GCM credential crypto, CNL prompt builders, Jev/LLM clients, GraphQL bootstrap parser, Readability extractor, and usage accounting.

---

## Prerequisites

- **Docker** and **Docker Compose** (v2)
- **~2–4 GB RAM** free for the Chromium worker container (configured with `shm_size: "2gb"`)
- A **TypeSafe AI API key** for Jev scoring
- An **OpenAI-compatible LLM API key & base URL** (OpenAI, OpenRouter, or any compatible endpoint)
- An **X account** you're comfortable logging into inside the isolated container browser

---

## Quick Start (Docker Compose)

### 1. Clone the repository

```bash
git clone https://github.com/DarshGupta16/sift.git
cd sift
```

### 2. Create your `.env`

```bash
cp .env.example .env
```

Generate two random secrets:

```bash
# If you have OpenSSL:
openssl rand -hex 32   # -> SIFT_ENCRYPTION_KEY
openssl rand -hex 32   # -> WORKER_CONTROL_TOKEN

# Or with Node / Bun:
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Edit `.env` and fill in at minimum:

```env
PB_ADMIN_EMAIL=admin@sift.local
PB_ADMIN_PASSWORD=your-strong-password
SIFT_ENCRYPTION_KEY=<64-char-hex-key>
WORKER_CONTROL_TOKEN=<64-char-hex-token>
TZ=UTC   # e.g. America/New_York, Europe/London, Asia/Kolkata
```

You can leave the LLM/Jev keys blank in `.env` and enter them during the web onboarding wizard (where they're encrypted at rest with `SIFT_ENCRYPTION_KEY`), or supply them in `.env` as fallbacks.

### 3. Build and start

```bash
docker compose up -d --build
```

Verify both services are healthy:

```bash
docker compose ps
```

Open **`http://localhost:3000`**. On first launch you'll be redirected to `/onboarding`.

> PocketBase's Admin UI is bound to `http://127.0.0.1:8090/_/` for local inspection only. The worker ports (`4100` control API, `6080` noVNC/websockify) are not exposed to the host.

---

## First-Run Onboarding (5 steps)

The circadian scheduler stays paused until **onboarding is complete**, **X is authenticated**, and an **active taste profile** exists.

1. **System, API Keys & Model Slots:** confirms PocketBase, Worker, and Chromium/`noVNC` health. Set your timezone, TypeSafe Jev key, primary LLM base URL/key, optional separate audit LLM overrides, and model IDs/reasoning-effort settings. Run **Save & Test Connections**.
2. **Connect X Account (`noVNC`):** opens the embedded container browser on `x.com/i/flow/login`. Log in, finish 2FA, and clear any captcha directly inside the pane, then click **Verify Login**.
3. **Taste Profile Bootstrap:** either run a read-only scrape of up to 150 items across your Bookmarks, Likes, and profile timeline, or describe what you want in plain English. The strong model compiles a human summary and telegraphic scout instructions (written in strict active-voice, no-fluff CNL rules) for you to review and edit.
4. **Starter Watchlist Rules *(optional)*:** add radar triggers like *"upcoming AI hackathons or grant deadlines"* or *"open-source inference engine releases"*.
5. **Schedule & Launch:** adjust your circadian windows, `feed_mode`, and `session_post_cap`, then either **Finish & Run First Session** or **Finish & Wait for Schedule**.

---

## Configuration Reference

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `PB_ADMIN_EMAIL` | Yes | `admin@sift.local` | PocketBase superuser email (internal). |
| `PB_ADMIN_PASSWORD` | Yes | — | PocketBase superuser password. |
| `SIFT_ENCRYPTION_KEY` | Yes | — | 32-byte hex master key for AES-256-GCM encryption of API keys stored in PocketBase. **Back this up** — losing it makes stored keys unreadable. |
| `WORKER_CONTROL_TOKEN` | Yes | — | Shared bearer token between `app` and `worker` control APIs. |
| `PUBLIC_PORT` | No | `3000` | Host loopback port for the SvelteKit dashboard. |
| `TZ` | No | `UTC` | IANA timezone for scheduled windows and `brief_date`. |
| `TYPESAFE_API_KEY` | No | — | Optional `.env` fallback for TypeSafe AI Jev. |
| `TYPESAFE_BASE_URL` | No | `https://api.typesafe.ai` | TypeSafe AI base URL. |
| `LLM_BASE_URL` | No | `https://api.openai.com/v1` | OpenAI-compatible base URL for primary LLM. |
| `LLM_API_KEY` | No | — | Optional `.env` fallback for primary LLM. |
| `LLM_AUDIT_BASE_URL` / `LLM_AUDIT_API_KEY` | No | — | Optional separate provider/key for the cheaper Audit Gate model. |
| `DEFAULT_JEV_MODEL` | No | `jev-latest` | Default Jev model ID. |
| `DEFAULT_LLM_AUDIT_MODEL` | No | `gpt-4o-mini` | Default fast/cheap model for taste audits. |
| `DEFAULT_LLM_STRONG_MODEL` | No | `gpt-4o` | Default strong model for briefs, profiles, and watchlist compilation. |
| `DEFAULT_LLM_*_REASONING_EFFORT` | No | `""` | Optional reasoning effort (`none`, `minimal`, `low`, `medium`, `high`, `xhigh`, `max`). `temperature` is omitted automatically when active. |

---

## Local Development

Workspace scripts use **Bun 1.5+** and **Biome**.

```bash
bun install

# Core unit tests (offline, deterministic — no live X or paid APIs)
bun test

# Lint / format / check
bun run check
bun run lint
bun run format

# Typecheck
bun run typecheck
bun run --cwd apps/worker typecheck
bun run --cwd apps/web check
```

### Repository layout

```text
sift/
├── apps/
│   ├── web/         # SvelteKit 5 dashboard, API routes, SSE relay, noVNC WS proxy, PocketBase container
│   └── worker/      # Playwright Chromium harvester, scheduler, brief & audit jobs, Xvfb/x11vnc/noVNC
├── packages/
│   └── core/        # Shared schemas, PB repository (+ in-memory fake), crypto, Jev & LLM clients, parser
├── docker-compose.yml
├── .env.example
└── SPEC.md          # Original v1 architectural spec
```

---

## Security & Remote Access

Sift is built as a **single-user** app with **no built-in user login screen**. By default `docker-compose.yml` binds both `3000` (dashboard) and `8090` (PocketBase Admin UI) strictly to `127.0.0.1`.

- **Do not expose port `3000` or `8090` directly to the public internet.**
- If you want to read Sift from your phone, put it behind a private network (e.g., Tailscale/WireGuard) or an authenticated reverse proxy (e.g., Caddy/Authelia/Cloudflare Access).
- All provider API keys saved through the UI are encrypted with `SIFT_ENCRYPTION_KEY` (`enc:v1:...`) and masked on API reads.
- `app` verifies `Origin` headers on mutating requests; `worker` requires `WORKER_CONTROL_TOKEN` and is never exposed on the host.

---

## Updates, Backups & Troubleshooting

### Updating
```bash
git pull
docker compose up -d --build
```
Your data lives in two named Docker volumes:
- `pb_data` — PocketBase SQLite database (posts, briefs, taste profiles, collections, settings, usage logs)
- `chrome_profile` — persistent Chromium profile and X login session

### Backing up
Save `.env` (especially `SIFT_ENCRYPTION_KEY`) alongside backups of the `pb_data` volume. You can inspect or back up volumes cleanly by stopping the stack first:
```bash
docker compose stop
docker run --rm -v sift_pb_data:/data -v "$PWD":/backup alpine tar czf /backup/pb_data.tar.gz -C /data .
docker compose start
```

### Common issues
- **`auth_required` banner / harvest aborted immediately:** X showed a login wall, captcha, or lock. Sift stops immediately with zero retries. Open **Browser**, complete verification interactively, then click **Verify Login** in Settings/Onboarding (or start a manual run).
- **Stored API keys fail to decrypt after moving hosts:** make sure `SIFT_ENCRYPTION_KEY` matches the key used when the keys were saved, or re-enter them in **Settings**.
- **Chromium crashes or runs out of memory:** confirm `shm_size: "2gb"` is active and your host has enough free RAM. Check `docker compose logs -f worker`.
- **Resetting completely:** `docker compose down -v` deletes both `pb_data` and `chrome_profile` (irreversible).

---

## License

Copyright (c) 2026-2027 Darsh Gupta

Sift is dual-licensed:

- **Open Source — [GNU AGPLv3](LICENSE):** free to use, self-host, modify, and redistribute under the terms of the GNU Affero General Public License v3.0. Modifications distributed or made available to users over a network must also be released under AGPLv3 with attribution preserved.
- **Commercial License:** if you want to host, embed, or redistribute Sift as part of a proprietary/closed-source product or service without AGPLv3's copyleft obligations, open an issue or reach out to the maintainer on GitHub ([@DarshGupta16](https://github.com/DarshGupta16)) for a commercial license.

> **Note for contributors:** By submitting a pull request, you agree that your contribution may be licensed under both the GNU AGPLv3 and Sift's commercial license.
