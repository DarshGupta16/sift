import { COLLECTIONS } from "@sift/core";
import { EventSource } from "eventsource";
import { getPocketBaseClient } from "./repo";

// Bun does not expose a global EventSource, which PocketBase SDK realtime requires.
if (typeof globalThis.EventSource === "undefined") {
  globalThis.EventSource = EventSource as unknown as typeof globalThis.EventSource;
}

export interface SseEventMessage {
  collection: string;
  action: string;
  id?: string;
  timestamp: string;
  record?: Record<string, unknown>;
}

const SECRET_SETTINGS_FIELDS = new Set([
  "typesafe_api_key_enc",
  "llm_api_key_enc",
  "llm_audit_api_key_enc",
]);

function sanitizeRecord(
  collection: string,
  record: Record<string, unknown> | undefined,
): Record<string, unknown> | undefined {
  if (!record) return undefined;
  if (collection !== COLLECTIONS.settings) {
    return record;
  }
  const safe: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(record)) {
    if (!SECRET_SETTINGS_FIELDS.has(key)) {
      safe[key] = value;
    }
  }
  return safe;
}

type Listener = (msg: SseEventMessage) => void;

const listeners = new Set<Listener>();
let subscribed = false;
let subscribingPromise: Promise<void> | null = null;
const hookedClients = new WeakSet<Awaited<ReturnType<typeof getPocketBaseClient>>>();
let generation = 0;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let reconnectAttempt = 0;

const WATCHED_COLLECTIONS = [
  COLLECTIONS.sessions,
  COLLECTIONS.posts,
  COLLECTIONS.collections,
  COLLECTIONS.collectionItems,
  COLLECTIONS.briefs,
  COLLECTIONS.tasteProfile,
  COLLECTIONS.watchlistRules,
  COLLECTIONS.settings,
  COLLECTIONS.usageLogs,
  COLLECTIONS.auditRuns,
  COLLECTIONS.parserMappings,
];

function broadcast(msg: SseEventMessage): void {
  for (const listener of listeners) {
    try {
      listener(msg);
    } catch (err) {
      console.warn("[sift-events] listener callback failed:", err);
    }
  }
}

function scheduleReconnect(): void {
  if (listeners.size === 0 || reconnectTimer !== null) return;
  const delayMs = Math.min(30_000, 1000 * 2 ** reconnectAttempt);
  reconnectAttempt += 1;
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    if (listeners.size > 0) void ensureRealtimeSubscribed();
  }, delayMs);
}

async function unsubscribeAll(): Promise<void> {
  generation += 1;
  subscribed = false;
  subscribingPromise = null;
  try {
    const pb = await getPocketBaseClient();
    await Promise.allSettled(
      WATCHED_COLLECTIONS.map((collection) => pb.collection(collection).unsubscribe("*")),
    );
  } catch (err) {
    console.warn("[sift-events] failed to unsubscribe PocketBase topics:", err);
  }
}

async function ensureRealtimeSubscribed(): Promise<void> {
  if (subscribed) return;
  if (subscribingPromise) return subscribingPromise;

  const currentGen = ++generation;
  subscribingPromise = (async () => {
    try {
      const pb = await getPocketBaseClient();
      if (!hookedClients.has(pb)) {
        hookedClients.add(pb);
        const origOnDisconnect = pb.realtime.onDisconnect;
        pb.realtime.onDisconnect = (activeSubscriptions) => {
          subscribed = false;
          subscribingPromise = null;
          scheduleReconnect();
          origOnDisconnect?.(activeSubscriptions);
        };
      }
      // Unsubscribe existing topics before re-subscribing to prevent duplicate callbacks.
      await Promise.allSettled(
        WATCHED_COLLECTIONS.map((collection) => pb.collection(collection).unsubscribe("*")),
      );
      if (currentGen !== generation || listeners.size === 0) {
        return;
      }
      for (const collection of WATCHED_COLLECTIONS) {
        await pb.collection(collection).subscribe("*", (e) => {
          if (currentGen !== generation) return;
          const rawRecord =
            e.record && typeof e.record === "object"
              ? (e.record as unknown as Record<string, unknown>)
              : undefined;
          broadcast({
            collection,
            action: e.action,
            id: e.record?.id,
            timestamp: new Date().toISOString(),
            record: sanitizeRecord(collection, rawRecord),
          });
        });
      }
      if (currentGen === generation) {
        subscribed = true;
        reconnectAttempt = 0;
      }
    } catch (err) {
      console.warn("[sift-events] realtime subscription failed:", err);
      // Realtime subscription retries lazily on next SSE client connect.
      subscribed = false;
    } finally {
      if (currentGen === generation) {
        subscribingPromise = null;
      }
    }
  })();

  return subscribingPromise;
}

export async function addSseListener(listener: Listener): Promise<() => void> {
  listeners.add(listener);
  await ensureRealtimeSubscribed();
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      if (reconnectTimer !== null) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      void unsubscribeAll();
    }
  };
}
