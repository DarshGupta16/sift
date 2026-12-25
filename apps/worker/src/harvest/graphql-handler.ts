import {
  DEFAULT_PARSER_MAPPINGS,
  type LlmClient,
  llmDriftRepairOutputSchema,
  type ParsedTweet,
  type ParserMappingJson,
  PROMPTS,
  parseGraphqlPayload,
  type SiftRepository,
  type TargetEndpoint,
} from "@sift/core";
import type { Response } from "playwright";
import { attemptDriftRepair } from "../drift-repair";

export function endpointFromBootstrapUrl(url: string): TargetEndpoint | null {
  if (url.includes("/Bookmarks")) return "Bookmarks";
  if (url.includes("/Likes")) return "Likes";
  if (url.includes("/UserTweets")) return "UserTweets";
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

export interface GraphqlHandlerOptions {
  repo: SiftRepository;
  llm: LlmClient | null;
  sessionId: string;
  detectEndpoint: (url: string) => TargetEndpoint | null;
  onTweets: (tweets: ParsedTweet[]) => void;
  onDomFallback?: () => void;
  logPrefix?: string;
}

export interface GraphqlHandlerHandle {
  onResponse: (res: Response) => Promise<void>;
  close: () => void;
}

/**
 * @arch-archetype worker
 * @arch-summary Intercepts X GraphQL responses, runs declarative mapping extraction, and serializes schema-drift repair per endpoint. Stops emitting tweets once close() sets the closed flag.
 * @arch-assumes Each TargetEndpoint has at most one active parser_mappings row or falls back to DEFAULT_PARSER_MAPPINGS.
 */
export function createGraphqlResponseHandler(options: GraphqlHandlerOptions): GraphqlHandlerHandle {
  const { repo, llm, sessionId, detectEndpoint, onTweets, onDomFallback } = options;
  const logPrefix = options.logPrefix ?? "[graphql-handler]";
  // @arch-flow-step [SHARED STATE] Tracks per-endpoint repair promise chains and closed flag.
  const repairLocks = new Map<TargetEndpoint, Promise<void>>();
  const endpointLocks = new Map<TargetEndpoint, Promise<void>>();
  const emittedIds = new Set<string>();
  let closed = false;
  const emitUnique = (tweets: ParsedTweet[]) => {
    if (closed) return;
    const fresh = tweets.filter((t) => {
      if (emittedIds.has(t.external_id)) return false;
      emittedIds.add(t.external_id);
      return true;
    });
    if (fresh.length > 0) onTweets(fresh);
  };

  // @arch-flow-step [LOCK] Serializes drift repair per endpoint, re-checks latest mapping, and falls back to DOM extraction on failure.
  const runSerializedRepair = async (endpoint: TargetEndpoint, payload: unknown): Promise<void> => {
    if (!llm || closed) return;

    const previous = repairLocks.get(endpoint) ?? Promise.resolve();
    const next = previous
      .then(async () => {
        if (closed) return;
        const latestMapping = await getMapping(repo, endpoint);
        const recheck = parseGraphqlPayload(payload, latestMapping);
        if (recheck.tweets.length > 0) {
          emitUnique(recheck.tweets);
          return;
        }
        const repair = await attemptDriftRepair({
          endpoint,
          payload,
          currentMapping: latestMapping,
          sessionId,
          repo,
          isClosed: () => closed,
          llmRepairFn: async ({
            endpoint: ep,
            previousMapping,
            redactedSample,
            sessionId: sid,
          }) => {
            const out = await llm.callStructured({
              slot: "strong",
              operation: "llm_drift_repair",
              system: PROMPTS.driftRepair.system,
              user: PROMPTS.driftRepair.buildUser(ep, previousMapping, redactedSample),
              schema: llmDriftRepairOutputSchema,
              sessionId: sid,
            });
            return out.mapping_json;
          },
        });
        if (closed) return;
        if (repair.repaired && repair.promotedMapping) {
          const retry = parseGraphqlPayload(payload, repair.promotedMapping);
          emitUnique(retry.tweets);
        } else if (repair.useDomFallback) {
          onDomFallback?.();
        }
      })
      .catch((err) => {
        console.warn(
          `${logPrefix} drift repair failed for ${endpoint}: ${err instanceof Error ? err.message : String(err)}`,
        );
      })
      .finally(() => {
        if (repairLocks.get(endpoint) === next) {
          repairLocks.delete(endpoint);
        }
      });

    repairLocks.set(endpoint, next);
    await next;
  };

  const onResponse = async (res: Response): Promise<void> => {
    if (closed) return;
    const endpoint = detectEndpoint(res.url());
    if (!endpoint) return;
    const previous = endpointLocks.get(endpoint) ?? Promise.resolve();
    const next = previous.then(async () => {
    try {
      const payload: unknown = await res.json();
      if (closed) return;
      const mapping = await getMapping(repo, endpoint);
      const parsed = parseGraphqlPayload(payload, mapping);

      if (parsed.entryCount > 0 && parsed.tweets.length === 0) {
        if (llm) {
          await runSerializedRepair(endpoint, payload);
        } else {
          onDomFallback?.();
        }
        return;
      }

      if (!closed && parsed.tweets.length > 0) {
        emitUnique(parsed.tweets);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (!message.includes("No resource with given identifier")) {
        console.warn(`${logPrefix} ignored response error on ${endpoint}: ${message}`);
      }
    }
    }).finally(() => {
      if (endpointLocks.get(endpoint) === next) endpointLocks.delete(endpoint);
    });
    endpointLocks.set(endpoint, next);
    await next;
  };

  return {
    onResponse,
    close: () => {
      closed = true;
    },
  };
}
