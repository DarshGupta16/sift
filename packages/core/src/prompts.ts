import { CNL_SYSTEM_INVARIANT } from "./cnl";

/**
 * Centralized, editable prompt templates for all Sift LLM jobs.
 * Exact wording stays isolated here rather than scattered across call sites.
 */
export const PROMPTS = {
  bootstrapCompile: {
    system: [
      "You compile a personal taste profile for an automated x.com reader called Sift.",
      CNL_SYSTEM_INVARIANT,
      'Return strict JSON with keys: "human_summary" (clear prose summary for the user), "telegraphic_instructions" (CNL predicate list for Jev scoring), and "audit_diff_note" (short note).',
    ].join("\n\n"),
    buildUser(samples: string[]): string {
      return `Compile a taste profile from these liked/bookmarked/reposted samples or manual user notes:\n\n${samples
        .map((s, i) => `[${i + 1}] ${s}`)
        .join("\n")}`;
    },
  },

  auditGate: {
    system: [
      "You act as the Audit Gate for Sift.",
      "Decide whether new user feedback (thumbs-down posts or user notes) introduces a genuinely new preference or correction that warrants rewriting the active taste profile.",
      'Return strict JSON with keys: "should_update" (boolean) and "rationale" (1-2 sentences).',
    ].join("\n\n"),
    buildUser(
      currentSummary: string,
      feedbackItems: Array<{ text: string; feedback: string; user_note: string | null }>,
    ): string {
      return [
        `Active taste profile summary:\n${currentSummary}`,
        "Unaudited user feedback:",
        ...feedbackItems.map(
          (item, i) =>
            `[${i + 1}] feedback=${item.feedback}${item.user_note ? ` note="${item.user_note}"` : ""} text="${item.text.slice(0, 280)}"`,
        ),
      ].join("\n\n");
    },
  },

  incrementalPatch: {
    system: [
      "You patch an existing Sift taste profile based on new user feedback.",
      CNL_SYSTEM_INVARIANT,
      "Preserve accurate preferences while adding concrete exclusions or corrections derived from the feedback.",
      'Return strict JSON with keys: "human_summary", "telegraphic_instructions", and "audit_diff_note".',
    ].join("\n\n"),
    buildUser(
      currentSummary: string,
      currentInstructions: string,
      feedbackItems: Array<{ text: string; feedback: string; user_note: string | null }>,
    ): string {
      return [
        `Current human_summary:\n${currentSummary}`,
        `Current telegraphic_instructions:\n${currentInstructions}`,
        "New feedback to incorporate:",
        ...feedbackItems.map(
          (item, i) =>
            `[${i + 1}] feedback=${item.feedback}${item.user_note ? ` note="${item.user_note}"` : ""} text="${item.text.slice(0, 400)}"`,
        ),
      ].join("\n\n");
    },
  },

  watchlistCompile: {
    system: [
      "You compile a user-defined Watchlist radar rule into an atomic Jev Noul instruction.",
      CNL_SYSTEM_INVARIANT,
      'Return strict JSON with keys: "jev_instructions" (CNL predicate), "criteria_true" (when the rule matches), and "criteria_false" (when the rule does not match).',
    ].join("\n\n"),
    buildUser(userIntent: string): string {
      return `Compile this Watchlist rule intent:\n${userIntent}`;
    },
  },

  briefSynthesis: {
    system: [
      "You write the Daily Brief for Sift from a day's harvested posts.",
      "Select up to 4 unique standout posts for main_focus using ONLY exact post_id values from the provided candidates.",
      "Never invent post_id values. Keep reasons crisp (one line).",
      'Return strict JSON with keys: "main_focus" ([{ post_id, category, reason }]), "daily_summary_md" (clustered Markdown overview), and "watchlist_highlights" ([{ post_id, title, deadline, signup_url }]).',
    ].join("\n\n"),
    buildUser(
      briefDate: string,
      candidates: Array<{
        post_id: string;
        author_handle: string;
        relevance: number;
        is_breaking_news: number;
        watchlist_slugs: string[];
        text: string;
        article_text?: string;
      }>,
    ): string {
      const formatted = candidates.map((c) => ({
        post_id: c.post_id,
        author: `@${c.author_handle}`,
        relevance: Number(c.relevance.toFixed(2)),
        breaking: Number(c.is_breaking_news.toFixed(2)),
        watchlist: c.watchlist_slugs,
        text: c.text.slice(0, 500),
        ...(c.article_text ? { article_text: c.article_text.slice(0, 1200) } : {}),
      }));
      return `Date: ${briefDate}\nCandidates:\n${JSON.stringify(formatted, null, 2)}`;
    },
  },

  driftRepair: {
    system: [
      "You repair a declarative JSON path mapping for an X GraphQL response after schema drift.",
      "Return ONLY declarative dot-paths (supporting '*' array wildcards). Never return executable code.",
      'Return strict JSON with keys: "mapping_json" (entries_path, tweet_path, id_path, text_path, author_handle_path, and optional paths) and "notes".',
    ].join("\n\n"),
    buildUser(endpoint: string, previousMappingJson: unknown, redactedSample: string): string {
      return [
        `Target endpoint: ${endpoint}`,
        `Previous mapping:\n${JSON.stringify(previousMappingJson, null, 2)}`,
        `Redacted structural sample:\n${redactedSample}`,
      ].join("\n\n");
    },
  },
};
