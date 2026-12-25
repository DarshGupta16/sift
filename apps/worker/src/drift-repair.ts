import {
  MAX_DRIFT_REPAIR_ATTEMPTS,
  type ParserMappingJson,
  redactPayloadSample,
  type SiftRepository,
  type TargetEndpoint,
  validateMappingAgainstSample,
} from "@sift/core";

export type LlmRepairFn = (params: {
  endpoint: TargetEndpoint;
  previousMapping: ParserMappingJson;
  redactedSample: string;
  sessionId: string | null;
}) => Promise<ParserMappingJson>;

export interface DriftRepairOutcome {
  repaired: boolean;
  attemptsUsed: number;
  promotedMapping: ParserMappingJson | null;
  useDomFallback: boolean;
  errors: string[];
}

const sessionCounterLocks = new Map<string, Promise<void>>();

async function incrementDriftEvents(
  repo: SiftRepository,
  sessionId: string,
  isClosed?: () => boolean,
): Promise<void> {
  const previous = sessionCounterLocks.get(sessionId) ?? Promise.resolve();
  let next: Promise<void>;
  next = previous.then(async () => {
    if (isClosed?.()) return;
    const session = await repo.getSession(sessionId);
    if (!session || isClosed?.()) return;
    await repo.updateSession(sessionId, {
      schema_drift_events: session.schema_drift_events + 1,
    });
  }).finally(() => {
    if (sessionCounterLocks.get(sessionId) === next) sessionCounterLocks.delete(sessionId);
  });
  sessionCounterLocks.set(sessionId, next);
  await next;
}

/**
 * @arch-archetype worker
 * @arch-summary Repairs broken X GraphQL parser mappings via LLM-generated JSON path candidates. Caps auto-repair at MAX_DRIFT_REPAIR_ATTEMPTS (2) and promotes only candidates that pass deterministic sample validation. Sets drift_alert on the session when all attempts fail.
 * @arch-assumes Caller passes a redacted or raw GraphQL payload sample and a valid SiftRepository.
 */
export async function attemptDriftRepair(params: {
  endpoint: TargetEndpoint;
  payload: unknown;
  currentMapping: ParserMappingJson;
  sessionId: string | null;
  repo: SiftRepository;
  llmRepairFn: LlmRepairFn;
  isClosed?: () => boolean;
}): Promise<DriftRepairOutcome> {
  const { endpoint, payload, currentMapping, sessionId, repo, llmRepairFn, isClosed } = params;
  const redactedSample = redactPayloadSample(payload);
  const errors: string[] = [];

  if (isClosed?.()) {
    return {
      repaired: false,
      attemptsUsed: 0,
      promotedMapping: null,
      useDomFallback: false,
      errors,
    };
  }

  if (sessionId) {
    await incrementDriftEvents(repo, sessionId, isClosed);
  }

  let latestMapping = currentMapping;
  for (let attempt = 1; attempt <= MAX_DRIFT_REPAIR_ATTEMPTS; attempt++) {
    if (isClosed?.()) {
      return {
        repaired: false,
        attemptsUsed: attempt - 1,
        promotedMapping: null,
        useDomFallback: false,
        errors,
      };
    }
    let candidate: ParserMappingJson;
    try {
      candidate = await llmRepairFn({
        endpoint,
        previousMapping: latestMapping,
        redactedSample,
        sessionId,
      });
    } catch (err) {
      errors.push(`attempt ${attempt}: ${err instanceof Error ? err.message : String(err)}`);
      continue;
    }

    const validation = validateMappingAgainstSample(payload, candidate);
    if (validation.valid) {
      if (isClosed?.()) {
        return {
          repaired: false,
          attemptsUsed: attempt,
          promotedMapping: null,
          useDomFallback: false,
          errors,
        };
      }
      await repo.promoteParserMapping({
        target_endpoint: endpoint,
        mapping_json: candidate,
        repair_source: "llm_auto",
        validated_sample_count: validation.extractedCount,
      });
      return {
        repaired: true,
        attemptsUsed: attempt,
        promotedMapping: candidate,
        useDomFallback: false,
        errors,
      };
    }

    errors.push(`attempt ${attempt}: ${validation.errors.join("; ")}`);
    latestMapping = candidate;
  }

  if (sessionId && !isClosed?.()) {
    await repo.updateSession(sessionId, { drift_alert: true });
  }

  return {
    repaired: false,
    attemptsUsed: MAX_DRIFT_REPAIR_ATTEMPTS,
    promotedMapping: null,
    useDomFallback: true,
    errors,
  };
}
