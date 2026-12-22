import type { UsageTimeframe } from "./constants";
import type {
  ModelPricingMap,
  UsageBreakdownItem,
  UsageBucket,
  UsageLogRecord,
  UsageSummary,
  UsageTotals,
} from "./types";

export function isModelPriced(model: string, pricing: ModelPricingMap): boolean {
  return Object.hasOwn(pricing, model);
}

/**
 * Computes estimated USD cost from token counts using the active pricing table.
 * Returns 0 when a model is unpriced (surfaced separately in `unpriced_models`).
 */
export function estimateCostUsd(
  model: string,
  inputTokens: number,
  outputTokens: number,
  pricing: ModelPricingMap,
): number {
  const price = Object.hasOwn(pricing, model) ? pricing[model] : undefined;
  if (!price) return 0;
  const inputCost = (Math.max(0, inputTokens) / 1_000_000) * price.input_per_1m_usd;
  const outputCost = (Math.max(0, outputTokens) / 1_000_000) * price.output_per_1m_usd;
  return Number((inputCost + outputCost).toFixed(8));
}

function emptyTotals(): UsageTotals {
  return {
    input_tokens: 0,
    output_tokens: 0,
    total_tokens: 0,
    estimated_cost_usd: 0,
    calls: 0,
  };
}

function addLogToTotals(totals: UsageTotals, log: UsageLogRecord): void {
  totals.input_tokens += log.input_tokens;
  totals.output_tokens += log.output_tokens;
  totals.total_tokens += log.input_tokens + log.output_tokens;
  totals.estimated_cost_usd += log.estimated_cost_usd;
  totals.calls += 1;
}

function finalizeTotals(totals: UsageTotals): UsageTotals {
  return {
    ...totals,
    estimated_cost_usd: Number(totals.estimated_cost_usd.toFixed(8)),
  };
}

function formatDateInTz(iso: string, timeZone: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso.slice(0, 10);
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

function bucketKeyForTimeframe(iso: string, timeframe: UsageTimeframe, timeZone: string): string {
  const ymd = formatDateInTz(iso, timeZone);
  if (timeframe === "daily") {
    return ymd;
  }
  if (timeframe === "monthly") {
    return ymd.slice(0, 7);
  }
  // ISO week start (Monday) in YYYY-MM-DD
  const [y, m, d] = ymd.split("-").map(Number);
  const utc = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  const day = utc.getUTCDay();
  const diffToMonday = day === 0 ? -6 : 1 - day;
  utc.setUTCDate(utc.getUTCDate() + diffToMonday);
  return utc.toISOString().slice(0, 10);
}

/**
 * Aggregates lifetime totals plus **only** the requested timeframe buckets
 * (`daily` | `weekly` | `monthly`), along with operation and model breakdowns.
 */
export function buildUsageSummary(
  logs: UsageLogRecord[],
  timeframe: UsageTimeframe,
  timeZone: string,
  pricing: ModelPricingMap,
): UsageSummary {
  const lifetime = emptyTotals();
  const bucketMap = new Map<string, UsageTotals>();
  const opMap = new Map<string, UsageTotals>();
  const modelMap = new Map<string, UsageTotals>();
  const unpricedModels = new Set<string>();

  for (const log of logs) {
    addLogToTotals(lifetime, log);

    if (!isModelPriced(log.model, pricing)) {
      unpricedModels.add(log.model);
    }

    const bucketKey = bucketKeyForTimeframe(log.created, timeframe, timeZone);
    const bucketTotals = bucketMap.get(bucketKey) ?? emptyTotals();
    addLogToTotals(bucketTotals, log);
    bucketMap.set(bucketKey, bucketTotals);

    const opTotals = opMap.get(log.operation) ?? emptyTotals();
    addLogToTotals(opTotals, log);
    opMap.set(log.operation, opTotals);

    const modelTotals = modelMap.get(log.model) ?? emptyTotals();
    addLogToTotals(modelTotals, log);
    modelMap.set(log.model, modelTotals);
  }

  const buckets: UsageBucket[] = [...bucketMap.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([bucket, totals]) => ({ bucket, ...finalizeTotals(totals) }));

  const byOperation: UsageBreakdownItem[] = [...opMap.entries()]
    .map(([key, totals]) => ({ key, ...finalizeTotals(totals) }))
    .sort((a, b) => b.estimated_cost_usd - a.estimated_cost_usd || b.total_tokens - a.total_tokens);

  const byModel: UsageBreakdownItem[] = [...modelMap.entries()]
    .map(([key, totals]) => ({ key, ...finalizeTotals(totals) }))
    .sort((a, b) => b.estimated_cost_usd - a.estimated_cost_usd || b.total_tokens - a.total_tokens);

  return {
    lifetime: finalizeTotals(lifetime),
    timeframe,
    buckets,
    by_operation: byOperation,
    by_model: byModel,
    unpriced_models: [...unpricedModels].sort(),
  };
}
