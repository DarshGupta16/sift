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
}

type Listener = (msg: SseEventMessage) => void;

const listeners = new Set<Listener>();
let subscribed = false;
let subscribingPromise: Promise<void> | null = null;
let disconnectHookInstalled = false;

const WATCHED_COLLECTIONS = [
  COLLECTIONS.sessions,
  COLLECTIONS.posts,
  COLLECTIONS.briefs,
  COLLECTIONS.tasteProfile,
  COLLECTIONS.watchlistRules,
  COLLECTIONS.settings,
  COLLECTIONS.usageLogs,
];

function broadcast(msg: SseEventMessage): void {
  for (const listener of listeners) {
    listener(msg);
  }
}

async function ensureRealtimeSubscribed(): Promise<void> {
  if (subscribed) return;
  if (subscribingPromise) return subscribingPromise;

  subscribingPromise = (async () => {
    try {
      const pb = await getPocketBaseClient();
      if (!disconnectHookInstalled) {
        disconnectHookInstalled = true;
        const origOnDisconnect = pb.realtime.onDisconnect;
        pb.realtime.onDisconnect = (activeSubscriptions) => {
          subscribed = false;
          subscribingPromise = null;
          origOnDisconnect?.(activeSubscriptions);
        };
      }
      for (const collection of WATCHED_COLLECTIONS) {
        await pb.collection(collection).subscribe("*", (e) => {
          broadcast({
            collection,
            action: e.action,
            id: e.record?.id,
            timestamp: new Date().toISOString(),
          });
        });
      }
      subscribed = true;
    } catch {
      // Realtime subscription retries lazily on next SSE client connect.
      subscribed = false;
    } finally {
      subscribingPromise = null;
    }
  })();

  return subscribingPromise;
}

export async function addSseListener(listener: Listener): Promise<() => void> {
  listeners.add(listener);
  await ensureRealtimeSubscribed();
  return () => {
    listeners.delete(listener);
  };
}
