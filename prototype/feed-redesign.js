// Mock data + interactions for the feed redesign prototype.
// All posts are fictional and for visual review only.

const posts = [
  {
    id: "1001",
    author_name: "Maya Chen",
    author_handle: "mayachen",
    posted_at: "2026-12-23T16:05:00Z",
    date_label: "Dec 23",
    url: "https://x.com/mayachen/status/1001",
    relevance: 0.94,
    substance_score: 1.9,
    is_breaking_news: 0.25,
    is_promoted: false,
    is_thread: true,
    thread_post_count: 6,
    matched_rules: ["watch_ai_infra · 88%"],
    highlightReason: "",
    text: "Spent the morning reading through the new sparse-attention kernel paper and then reproduced the benchmark on a single 80GB card. The headline 2.3x throughput gain holds for sequence lengths above 32k, though the memory savings are much smaller than the abstract suggests.\n\nThe interesting part is not the kernel itself but the scheduling pass around it. They batch by attention head density rather than request order, which is why decode latency stays flat as concurrency climbs. A few of the ablations are missing, but the released code is clean enough to verify the main claim in an afternoon.",
    quoted_text:
      "Early results from our inference team — structured sparsity finally beats dense flash attention at long context without a quality regression on retrieval evals.",
    article_text: "",
    external_urls: ["https://arxiv.org/abs/2612.04417", "https://github.com/lab/scheduler-kernels"],
    pinned: false,
    feedback: null,
    user_note: null,
  },
  {
    id: "1002",
    author_name: "Priya Nair",
    author_handle: "priyaecon",
    posted_at: "2026-12-23T15:20:00Z",
    date_label: "Dec 23",
    url: "https://x.com/priyaecon/status/1002",
    relevance: 0.91,
    substance_score: 1.8,
    is_breaking_news: 0.86,
    is_promoted: false,
    is_thread: false,
    thread_post_count: 0,
    matched_rules: [],
    highlightReason: "",
    text: "Breaking: EU regulators just published the final implementation timeline for the AI transparency register. Model providers with more than 10 million monthly users must file training-data summaries by March 31, with third-party audits phased in over the following two quarters. The full annex is worth reading before the compliance teams summarize it.",
    quoted_text: "",
    article_text: "",
    external_urls: [],
    pinned: false,
    feedback: null,
    user_note: null,
  },
  {
    id: "1003",
    author_name: "Tomas Lindqvist",
    author_handle: "tomasl",
    posted_at: "2026-12-23T13:40:00Z",
    date_label: "Dec 23",
    url: "https://x.com/tomasl/status/1003",
    relevance: 0.88,
    substance_score: 1.7,
    is_breaking_news: 0.1,
    is_promoted: false,
    is_thread: false,
    thread_post_count: 0,
    matched_rules: [],
    highlightReason: "Long-form primary source — strong substance signal",
    text: "A field report from the port of Rotterdam on how automated customs triage actually works in practice. The system does not replace inspectors; it reorders the queue and flags mismatches between manifest weight and crane load cells.",
    quoted_text: "",
    article_text:
      "The pilot began with a narrow goal: reduce the share of containers sent to manual inspection from 14% to 9% without letting the miss rate rise. Eighteen months in, the inspection share sits at 8.6% and the false-negative rate has fallen slightly, mostly because the model was paired with random audits that keep the training signal honest.\n\nThe report's most useful section is the failure taxonomy: stale shipper addresses, split bills of lading, and transshipment manifests that arrive after the vessel. None of those are model problems, which is why the port authority treats the system as a scheduling tool rather than an oracle.",
    external_urls: ["https://www.portofrotterdam.com/automated-triage-field-report"],
    pinned: false,
    feedback: null,
    user_note: null,
  },
  {
    id: "1004",
    author_name: "Elena Rossi",
    author_handle: "elena_rossi",
    posted_at: "2026-12-23T12:10:00Z",
    date_label: "Dec 23",
    url: "https://x.com/elena_rossi/status/1004",
    relevance: 0.86,
    substance_score: 1.5,
    is_breaking_news: 0.05,
    is_promoted: false,
    is_thread: false,
    thread_post_count: 0,
    matched_rules: [],
    highlightReason: "",
    text: "The best editorial redesigns this year all did the same unglamorous thing: they tightened the vertical rhythm before touching color. When line-height, section rules, and heading spacing share a scale, you can add ornament without it feeling busy. The reverse rarely works.",
    quoted_text: "",
    article_text: "",
    external_urls: [],
    pinned: false,
    feedback: "up",
    user_note: null,
  },
  {
    id: "1005",
    author_name: "Sam Okafor",
    author_handle: "samokafor",
    posted_at: "2026-12-23T10:55:00Z",
    date_label: "Dec 23",
    url: "https://x.com/samokafor/status/1005",
    relevance: 0.83,
    substance_score: 1.6,
    is_breaking_news: 0.2,
    is_promoted: false,
    is_thread: true,
    thread_post_count: 4,
    matched_rules: ["watch_climate_policy · 79%"],
    highlightReason: "",
    text: "Thread on the new grid interconnection rule: the headline is faster queue processing, but the real change is that storage projects can now share a single interconnection study. That quietly removes the biggest cost advantage gas peakers had in the queue.\n\nUtilities I have spoken with are split. One sees it as a way to absorb a backlog of 400+ solar-plus-storage applications. Another worries that shared study groups will become a new bottleneck when one project in the cluster withdraws late. The rule takes effect in April, and the first cluster window closes in June.",
    quoted_text: "",
    article_text: "",
    external_urls: [],
    pinned: false,
    feedback: null,
    user_note: null,
  },
  {
    id: "1006",
    author_name: "Rowan Patel",
    author_handle: "rowanbuilds",
    posted_at: "2026-12-23T09:30:00Z",
    date_label: "Dec 23",
    url: "https://x.com/rowanbuilds/status/1006",
    relevance: 0.81,
    substance_score: 1.4,
    is_breaking_news: 0.1,
    is_promoted: true,
    is_thread: false,
    thread_post_count: 0,
    matched_rules: [],
    highlightReason: "",
    text: "We rebuilt our internal changelog as a plain markdown feed and cut the time from merged PR to published note from two days to four minutes. The whole tool is about 300 lines, and the biggest win was deleting three approval steps nobody could justify.",
    quoted_text: "",
    article_text: "",
    external_urls: ["https://github.com/rowanbuilds/tiny-changelog"],
    pinned: false,
    feedback: null,
    user_note: null,
  },
  {
    id: "1007",
    author_name: "Hana Suzuki",
    author_handle: "hanasuzuki",
    posted_at: "2026-12-23T08:45:00Z",
    date_label: "Dec 23",
    url: "https://x.com/hanasuzuki/status/1007",
    relevance: 0.79,
    substance_score: 1.3,
    is_breaking_news: 0.05,
    is_promoted: false,
    is_thread: false,
    thread_post_count: 0,
    matched_rules: [],
    highlightReason: "",
    text: "Public transit agencies are quietly becoming the largest buyers of small electric shuttle fleets, not because the shuttles are cheaper per seat-mile, but because they can run on routes that were never profitable enough to justify a full bus. That changes the planning question from 'can we afford it' to 'where does it unlock service?'",
    quoted_text: "",
    article_text: "",
    external_urls: [],
    pinned: false,
    feedback: null,
    user_note: null,
  },
  {
    id: "1008",
    author_name: "Nora Ibrahim",
    author_handle: "norais",
    posted_at: "2026-12-23T07:50:00Z",
    date_label: "Dec 23",
    url: "https://x.com/norais/status/1008",
    relevance: 0.77,
    substance_score: 1.2,
    is_breaking_news: 0.05,
    is_promoted: false,
    is_thread: false,
    thread_post_count: 0,
    matched_rules: [],
    highlightReason: "",
    text: "A small programming note that saved me hours: Postgres partial indexes can include a WHERE clause on a JSONB flag, and the planner will use them even when the column is nullable. We cut a 40M-row scan to 1.2M rows by indexing only the active rows instead of adding a second table.",
    quoted_text: "",
    article_text: "",
    external_urls: [],
    pinned: false,
    feedback: null,
    user_note: null,
  },
  {
    id: "1009",
    author_name: "Daniel Brooks",
    author_handle: "dbrooks",
    posted_at: "2026-12-23T06:20:00Z",
    date_label: "Dec 23",
    url: "https://x.com/dbrooks/status/1009",
    relevance: 0.76,
    substance_score: 1.1,
    is_breaking_news: 0.15,
    is_promoted: false,
    is_thread: false,
    thread_post_count: 0,
    matched_rules: [],
    highlightReason: "",
    text: "Morning markets: copper is up 3% on supply disruptions in Chile, while freight rates on the Asia-Europe route have eased for the third straight week. Watch the inventory report on Friday — it usually moves more than the headline numbers suggest.",
    quoted_text: "",
    article_text: "",
    external_urls: [],
    pinned: false,
    feedback: null,
    user_note: null,
  },
  {
    id: "1010",
    author_name: "Aisha Rahman",
    author_handle: "aisharahman",
    posted_at: "2026-12-22T22:15:00Z",
    date_label: "Dec 22",
    url: "https://x.com/aisharahman/status/1010",
    relevance: 0.72,
    substance_score: 1.4,
    is_breaking_news: 0.05,
    is_promoted: false,
    is_thread: false,
    thread_post_count: 0,
    matched_rules: [],
    highlightReason: "",
    text: "Long read worth setting aside: how three cities built shared data trusts for mobility data, and why the governance structure mattered more than the dashboards. The Bristol example in particular has a clear template for consent receipts that actually gets used.",
    quoted_text: "",
    article_text: "",
    external_urls: ["https://civicdatatrust.example.org/mobility-report"],
    pinned: true,
    feedback: null,
    user_note: "Save for the weekend — useful civic data trust examples.",
  },
  {
    id: "1011",
    author_name: "Kenji Watanabe",
    author_handle: "kenjiw",
    posted_at: "2026-12-22T18:05:00Z",
    date_label: "Dec 22",
    url: "https://x.com/kenjiw/status/1011",
    relevance: 0.74,
    substance_score: 1.3,
    is_breaking_news: 0.05,
    is_promoted: false,
    is_thread: false,
    thread_post_count: 0,
    matched_rules: [],
    highlightReason: "",
    text: "If you are designing a settings page, the hardest part is not grouping controls. It is showing the consequence of a change before the user commits to it. A one-line preview under each toggle does more than any amount of helper copy.",
    quoted_text: "",
    article_text: "",
    external_urls: [],
    pinned: false,
    feedback: null,
    user_note: null,
  },
  {
    id: "1012",
    author_name: "Lucas Meyer",
    author_handle: "lucasmeyer",
    posted_at: "2026-12-22T16:40:00Z",
    date_label: "Dec 22",
    url: "https://x.com/lucasmeyer/status/1012",
    relevance: 0.68,
    substance_score: 1.1,
    is_breaking_news: 0.05,
    is_promoted: false,
    is_thread: false,
    thread_post_count: 0,
    matched_rules: [],
    highlightReason: "",
    text: "A roundup of twelve AI productivity tools that promise to rewrite your entire workflow this quarter. Most of the list is repackaged autocomplete with a new pricing page, but two of the meeting-notes tools are worth a trial if your team already records calls.",
    quoted_text: "",
    article_text: "",
    external_urls: [],
    pinned: false,
    feedback: "down",
    user_note: null,
  },
];

const state = {
  threshold: 75,
  limit: 10,
  pinnedOnly: false,
  sort: "relevance",
  noteOpenId: null,
  noteDraft: "",
};

const cardsEl = document.getElementById("cards");
const emptyEl = document.getElementById("emptyState");
const shownCountEl = document.getElementById("shownCount");
const streamFootEl = document.getElementById("streamFoot");
const harvestListEl = document.getElementById("harvestList");
const thresholdInput = document.getElementById("threshold");
const limitInput = document.getElementById("limit");
const thresholdVal = document.getElementById("thresholdVal");
const limitVal = document.getElementById("limitVal");
const pinnedOnlyBtn = document.getElementById("pinnedOnly");
const sortBtns = Array.from(document.querySelectorAll("[data-sort]"));
const resetBtn = document.getElementById("resetFilters");
const emptyResetBtn = document.getElementById("emptyReset");
const themeToggle = document.getElementById("themeToggle");

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (c) => {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
  });
}

function pct(value) {
  return `${Math.round(value * 100)}%`;
}

function hasLongContent(post) {
  return post.text.length > 360 || Boolean(post.article_text) || Boolean(post.quoted_text);
}

function visiblePosts() {
  const matching = posts.filter((post) => {
    if (state.pinnedOnly) return post.pinned;
    return post.relevance >= state.threshold / 100 || post.pinned;
  });

  matching.sort((a, b) => {
    if (state.sort === "newest") {
      return new Date(b.posted_at).getTime() - new Date(a.posted_at).getTime();
    }
    return b.relevance - a.relevance;
  });

  return { matching, visible: matching.slice(0, state.limit) };
}

function renderCard(post) {
  const expanded = Boolean(post.expanded);
  const hasLong = hasLongContent(post);

  const badges = [];
  if (post.is_promoted) badges.push('<span class="badge promoted">Promoted</span>');
  if (post.is_breaking_news >= 0.7) badges.push('<span class="badge breaking">Breaking</span>');
  if (post.is_thread) {
    const count = post.thread_post_count > 1 ? ` · ${post.thread_post_count}` : "";
    badges.push(`<span class="badge thread">Thread${count}</span>`);
  }
  badges.push(`<span class="score" title="Relevance score">${pct(post.relevance)}</span>`);
  badges.push(`<span class="score" title="Substance score (0–2)">S${post.substance_score.toFixed(1)}</span>`);

  const reason = post.highlightReason ? `<p class="reason">${esc(post.highlightReason)}</p>` : "";

  const rules = post.matched_rules.length
    ? `<div class="rule-row">${post.matched_rules
        .map((label) => `<span class="rule-chip">${esc(label)}</span>`)
        .join("")}</div>`
    : "";

  const extras = [];
  if (post.quoted_text) {
    extras.push(
      `<blockquote class="quoted"><span class="label">Quoted post</span><p>${esc(post.quoted_text)}</p></blockquote>`,
    );
  }
  if (post.article_text) {
    extras.push(
      `<div class="article-box"><span class="label">Extracted article</span><p>${esc(post.article_text)}</p></div>`,
    );
  }
  const extraHtml = expanded && extras.length ? `<div class="feed-extra">${extras.join("")}</div>` : "";

  const links = post.external_urls.length
    ? `<div class="feed-links">${post.external_urls
        .slice(0, 3)
        .map(
          (url) =>
            `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(
              url.replace(/^https?:\/\//, ""),
            )}</a>`,
        )
        .join("")}</div>`
    : "";

  const textClass = expanded ? "card-text" : "card-text clamped";
  const expandButton = hasLong
    ? `<button type="button" class="linkish" data-action="expand" aria-expanded="${expanded}">${
        expanded ? "Collapse" : "Expand"
      }</button>`
    : "";

  const noteOpen = state.noteOpenId === post.id;
  const noteComposer = noteOpen
    ? `<div class="feed-note">
        <input
          class="sift-input"
          data-note-input
          type="text"
          value="${esc(state.noteDraft)}"
          placeholder="Why does this match or miss your taste?"
          aria-label="Private note"
        />
        <button type="button" class="sift-btn-primary" data-action="save-note">Save</button>
        <button type="button" class="linkish" data-action="close-note">Cancel</button>
      </div>`
    : "";

  return `<article class="card feed-card" data-id="${esc(post.id)}">
    <div class="card-top">
      <div class="author-line">
        <span class="author-name">${esc(post.author_name || post.author_handle)}</span>
        <span class="author-handle">@${esc(post.author_handle)}</span>
        <span class="author-date">· ${esc(post.date_label)}</span>
      </div>
      <div class="badges">${badges.join("")}</div>
    </div>
    ${reason}
    ${rules}
    <div class="card-body">
      <p class="${textClass}">${esc(post.text)}</p>
      ${extraHtml}
      ${links}
    </div>
    <div class="card-footer">
      <div class="actions">
        <button type="button" class="chip-btn keep ${post.feedback === "up" ? "active" : ""}" data-action="up" aria-pressed="${
          post.feedback === "up"
        }" title="Keep — more like this">↑ Keep</button>
        <button type="button" class="chip-btn less ${post.feedback === "down" ? "active" : ""}" data-action="down" aria-pressed="${
          post.feedback === "down"
        }" title="Less — fewer like this">↓ Less</button>
        <button type="button" class="chip-btn note ${post.user_note ? "has-note" : ""}" data-action="note" title="Add a private note">${
          post.user_note ? "Note saved" : "Note"
        }</button>
        <button type="button" class="chip-btn pin ${post.pinned ? "active" : ""}" data-action="pin" aria-pressed="${
          post.pinned
        }" title="Pin">Pin</button>
      </div>
      <div class="meta-actions">
        ${expandButton}
        <a class="linkish" href="${esc(post.url)}" target="_blank" rel="noopener noreferrer">Original ↗</a>
      </div>
    </div>
    ${noteComposer}
  </article>`;
}

function renderHarvest() {
  const stats = [
    ["Posts harvested", posts.length],
    ["Above 85% relevance", posts.filter((post) => post.relevance >= 0.85).length],
    ["Radar matches", posts.filter((post) => post.matched_rules.length > 0).length],
    ["Pinned for later", posts.filter((post) => post.pinned).length],
  ];
  harvestListEl.innerHTML = stats
    .map(
      ([label, value]) =>
        `<li class="stat-row"><span class="stat-label">${esc(label)}</span><span class="stat-value">${value}</span></li>`,
    )
    .join("");
}

function renderControls() {
  thresholdVal.textContent = `${state.threshold}%`;
  limitVal.textContent = String(state.limit);

  const pinnedTotal = posts.filter((post) => post.pinned).length;
  pinnedOnlyBtn.textContent = `Pinned only (${pinnedTotal})`;
  pinnedOnlyBtn.classList.toggle("active", state.pinnedOnly);
  pinnedOnlyBtn.setAttribute("aria-pressed", String(state.pinnedOnly));

  for (const btn of sortBtns) {
    const active = btn.dataset.sort === state.sort;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-pressed", String(active));
  }
}

function render() {
  const { visible } = visiblePosts();
  cardsEl.innerHTML = visible.map(renderCard).join("");
  cardsEl.hidden = visible.length === 0;
  emptyEl.hidden = visible.length !== 0;

  shownCountEl.textContent = `Showing ${visible.length} of ${posts.length}`;
  streamFootEl.textContent = `${posts.length} posts harvested · ${posts.filter((p) => p.pinned).length} pinned`;

  renderControls();
  renderHarvest();
}

function paintRange(input) {
  const min = Number(input.min);
  const max = Number(input.max);
  const value = Number(input.value);
  const fill = ((value - min) / (max - min)) * 100;
  input.style.setProperty("--fill", `${fill}%`);
}

function syncRangeInputs() {
  thresholdInput.value = String(state.threshold);
  limitInput.value = String(state.limit);
  paintRange(thresholdInput);
  paintRange(limitInput);
}

function resetFilters() {
  state.threshold = 75;
  state.limit = 10;
  state.pinnedOnly = false;
  state.sort = "relevance";
  state.noteOpenId = null;
  syncRangeInputs();
  render();
}

thresholdInput.addEventListener("input", () => {
  state.threshold = Number(thresholdInput.value);
  paintRange(thresholdInput);
  render();
});

limitInput.addEventListener("input", () => {
  state.limit = Number(limitInput.value);
  paintRange(limitInput);
  render();
});

pinnedOnlyBtn.addEventListener("click", () => {
  state.pinnedOnly = !state.pinnedOnly;
  state.noteOpenId = null;
  render();
});

for (const btn of sortBtns) {
  btn.addEventListener("click", () => {
    state.sort = btn.dataset.sort;
    state.noteOpenId = null;
    render();
  });
}

resetBtn.addEventListener("click", resetFilters);
emptyResetBtn.addEventListener("click", resetFilters);

cardsEl.addEventListener("input", (event) => {
  const target = event.target;
  if (target instanceof HTMLInputElement && target.matches("[data-note-input]")) {
    state.noteDraft = target.value;
  }
});

cardsEl.addEventListener("click", (event) => {
  const target = event.target;
  if (!(target instanceof Element)) return;
  const btn = target.closest("[data-action]");
  if (!(btn instanceof HTMLElement)) return;
  const card = btn.closest(".feed-card");
  if (!card) return;
  const post = posts.find((p) => p.id === card.dataset.id);
  if (!post) return;

  const action = btn.dataset.action;
  if (action === "up" || action === "down") {
    const next = action;
    post.feedback = post.feedback === next ? null : next;
    render();
  } else if (action === "pin") {
    post.pinned = !post.pinned;
    render();
  } else if (action === "expand") {
    post.expanded = !post.expanded;
    render();
  } else if (action === "note") {
    if (state.noteOpenId === post.id) {
      state.noteOpenId = null;
    } else {
      state.noteOpenId = post.id;
      state.noteDraft = post.user_note ?? "";
    }
    render();
    if (state.noteOpenId === post.id) {
      const input = cardsEl.querySelector("[data-note-input]");
      if (input instanceof HTMLInputElement) input.focus();
    }
  } else if (action === "save-note") {
    const trimmed = state.noteDraft.trim();
    post.user_note = trimmed.length > 0 ? trimmed : null;
    state.noteOpenId = null;
    state.noteDraft = "";
    render();
  } else if (action === "close-note") {
    state.noteOpenId = null;
    state.noteDraft = "";
    render();
  }
});

// Theme toggle (same behavior as ThemeToggle.svelte)
function updateThemeButton() {
  const dark = document.documentElement.getAttribute("data-theme") === "dark";
  themeToggle.setAttribute(
    "aria-label",
    dark ? "Switch to Warm Paper light theme" : "Switch to Deep Ink dark theme",
  );
  themeToggle.title = dark ? "Warm Paper (light)" : "Deep Ink (dark)";
  themeToggle.innerHTML = dark
    ? `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true">
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
      </svg>`
    : `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true">
        <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79Z" />
      </svg>`;
}

themeToggle.addEventListener("click", () => {
  const next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
  document.documentElement.setAttribute("data-theme", next);
  try {
    localStorage.setItem("sift-theme", next);
  } catch {
    // Ignore storage failures.
  }
  updateThemeButton();
});

updateThemeButton();
syncRangeInputs();
render();
