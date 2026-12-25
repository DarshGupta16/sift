import { type NoulQuestion, noul, type Questions, score, TypeSafeClient } from "@typesafe-ai/sdk";
import { DEFAULT_JEV_MODEL, DEFAULT_TYPESAFE_BASE_URL, type UsageOperation } from "./constants";
import type {
  JevScoreResult,
  ModelPricingMap,
  PostRecord,
  SiftRepository,
  SubstanceProbs,
  WatchlistMatch,
  WatchlistRuleRecord,
} from "./types";
import { estimateCostUsd } from "./usage";

export interface JevTextPayload {
  author_handle: string;
  author_name: string;
  is_promoted: boolean;
  is_thread: boolean;
  text: string;
  quoted_text?: string;
  article_text?: string;
}

export interface JevSystemOneInput {
  state: JevTextPayload;
  questions: Questions;
  model: string;
}

export interface JevSystemOneOutput {
  model: string;
  answers: Record<string, { type: string; [key: string]: unknown }>;
  usage: {
    input_tokens: number | null;
    output_tokens: number | null;
  };
}

export type JevTransport = (input: JevSystemOneInput) => Promise<JevSystemOneOutput>;

/**
 * Builds a strictly text-only payload for Jev scoring (Hard Invariant #3).
 * Never includes image, video, or avatar URLs.
 */
export function buildJevTextPayload(
  post: Pick<
    PostRecord,
    | "author_handle"
    | "author_name"
    | "is_promoted"
    | "is_thread"
    | "text"
    | "quoted_text"
    | "article_text"
  >,
): JevTextPayload {
  const payload: JevTextPayload = {
    author_handle: post.author_handle,
    author_name: post.author_name,
    is_promoted: post.is_promoted,
    is_thread: post.is_thread,
    text: post.text,
  };
  if (post.quoted_text) {
    payload.quoted_text = post.quoted_text;
  }
  if (post.article_text) {
    payload.article_text = post.article_text.slice(0, 6000);
  }
  return payload;
}

export function buildJevQuestions(
  scoutInstructions: string,
  enabledWatchlistRules: WatchlistRuleRecord[],
): Questions {
  const questions: Questions = {
    relevance: noul(scoutInstructions),
    substance: score(
      "Score the technical depth, originality, and informational value of the post.",
      [
        "Noise, engagement bait, filler, or generic promotion.",
        "Useful news, announcement, or grounded commentary.",
        "Original insight, benchmark, source code, or deep mechanical explanation.",
      ],
    ),
    is_thread: noul(
      "The post introduces a multi-post thread or self-reply chain (for example, numbered markers, 'thread', or an incomplete opening hook).",
    ),
    is_breaking_news: noul(
      "The post announces a major developing event, release, outage, or policy shift happening now.",
    ),
    is_actionable_upcoming: noul(
      "The post refers to an open or upcoming opportunity, event, deadline, registration, or release rather than a past recap.",
    ),
  };

  for (const rule of enabledWatchlistRules) {
    if (!rule.enabled) continue;
    const question: NoulQuestion = noul(
      rule.jev_instructions || rule.user_intent,
      rule.criteria_true || rule.criteria_false
        ? {
            true: rule.criteria_true || undefined,
            false: rule.criteria_false || undefined,
          }
        : undefined,
    );
    questions[`watch_${rule.slug}`] = question;
  }

  return questions;
}

/**
 * @arch-archetype service
 * @arch-summary Wraps @typesafe-ai/sdk TypeSafeClient into the JevTransport contract for parallel Noul and Score evaluation. Sends strictly text-only state and questions to /v1/systemone.
 * @arch-assumes Valid TypeSafe AI API key and text-only payload.
 */
export function createSdkJevTransport(
  apiKey: string,
  baseURL = DEFAULT_TYPESAFE_BASE_URL,
): JevTransport {
  const client = new TypeSafeClient({ apiKey, baseURL });
  return async (input) => {
    const result = await client.systemOne({
      state: input.state as unknown as Record<string, string | boolean>,
      questions: input.questions,
      model: input.model,
    });
    return {
      model: result.model,
      answers: result.answers as unknown as Record<
        string,
        { type: string; [key: string]: unknown }
      >,
      usage: result.usage,
    };
  };
}

export interface JevScorerOptions {
  apiKey: string;
  baseUrl?: string;
  model?: string;
  repo: SiftRepository;
  pricing: ModelPricingMap;
  transport?: JevTransport;
}

/**
 * Typed wrapper around TypeSafe AI's Jev (`POST /v1/systemone`).
 * Always sends text-only payloads and records every response in `usage_logs`.
 */
export class JevScorer {
  private readonly model: string;
  private readonly repo: SiftRepository;
  private readonly pricing: ModelPricingMap;
  private readonly transport: JevTransport;

  constructor(options: JevScorerOptions) {
    this.model = options.model || DEFAULT_JEV_MODEL;
    this.repo = options.repo;
    this.pricing = options.pricing;
    this.transport =
      options.transport ??
      createSdkJevTransport(options.apiKey, options.baseUrl || DEFAULT_TYPESAFE_BASE_URL);
  }

  async scorePost(params: {
    post: Pick<
      PostRecord,
      | "author_handle"
      | "author_name"
      | "is_promoted"
      | "is_thread"
      | "text"
      | "quoted_text"
      | "article_text"
    >;
    scoutInstructions: string;
    watchlistRules: WatchlistRuleRecord[];
    operation?: Extract<UsageOperation, "jev_post_score" | "jev_thread_rescore">;
    sessionId?: string | null;
  }): Promise<JevScoreResult> {
    const enabledRules = params.watchlistRules.filter((r) => r.enabled);
    const state = buildJevTextPayload(params.post);
    const questions = buildJevQuestions(params.scoutInstructions, enabledRules);

    const response = await this.transport({
      state,
      questions,
      model: this.model,
    });

    const inputTokens = response.usage.input_tokens ?? 0;
    const outputTokens = response.usage.output_tokens ?? 0;
    const resolvedModel = response.model || this.model;

    await this.repo.recordUsage({
      session_id: params.sessionId ?? null,
      provider: "typesafe",
      model: resolvedModel,
      operation: params.operation ?? "jev_post_score",
      input_tokens: inputTokens,
      output_tokens: outputTokens,
      estimated_cost_usd: estimateCostUsd(resolvedModel, inputTokens, outputTokens, this.pricing),
    });

    const readFiniteUnit = (v: unknown): number =>
      typeof v === "number" && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0;

    const readNoul = (key: string): number => {
      const answer = response.answers[key];
      return readFiniteUnit(answer?.noul);
    };

    const substanceAnswer = response.answers.substance;
    const rawProbs = (substanceAnswer?.probabilities ?? {}) as Record<string, number>;
    const substanceProbs: SubstanceProbs = {
      "0": readFiniteUnit(rawProbs["0"]),
      "1": readFiniteUnit(rawProbs["1"]),
      "2": readFiniteUnit(rawProbs["2"]),
    };

    const watchlistMatches: WatchlistMatch[] = enabledRules.map((rule) => ({
      rule_id: rule.id,
      slug: rule.slug,
      prob: readNoul(`watch_${rule.slug}`),
    }));

    return {
      jev_model: resolvedModel,
      relevance: readNoul("relevance"),
      substance_score:
        typeof substanceAnswer?.score === "number" && Number.isFinite(substanceAnswer.score)
          ? Math.min(2, Math.max(0, substanceAnswer.score))
          : 0,
      substance_confidence: readFiniteUnit(substanceAnswer?.confidence),
      substance_probs: substanceProbs,
      is_thread_prob: readNoul("is_thread"),
      is_breaking_news: readNoul("is_breaking_news"),
      is_actionable_upcoming: readNoul("is_actionable_upcoming"),
      watchlist_matches: watchlistMatches,
      input_tokens: inputTokens,
      output_tokens: outputTokens,
    };
  }

  /**
   * Minimal connectivity test for onboarding/settings.
   */
  async testConnection(): Promise<{ ok: boolean; model: string; error?: string }> {
    try {
      const response = await this.transport({
        state: {
          author_handle: "sift_check",
          author_name: "Sift Check",
          is_promoted: false,
          is_thread: false,
          text: "Connectivity check post.",
        },
        questions: {
          ping: noul("The text checks connectivity."),
        },
        model: this.model,
      });
      return { ok: true, model: response.model || this.model };
    } catch (err) {
      return {
        ok: false,
        model: this.model,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }
}
