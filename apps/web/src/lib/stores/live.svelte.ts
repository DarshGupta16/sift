export interface LiveEventPayload {
  collection: string;
  action: string;
  id?: string;
  timestamp: string;
  record?: Record<string, unknown>;
}

type EventListener = (event: LiveEventPayload) => void;

const MAX_RECENT_EVENTS = 120;

class LiveStore {
  connected = $state(false);
  lastEvent = $state<LiveEventPayload | null>(null);
  revision = $state(0);
  recentEvents = $state<LiveEventPayload[]>([]);

  private source: EventSource | null = null;
  private refCount = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectAttempts = 0;
  private listeners = new Set<EventListener>();

  connect(): () => void {
    if (typeof window === "undefined") return () => {};
    this.refCount += 1;
    if (!this.source) {
      this.openSource();
    }
    return () => this.disconnect();
  }

  /**
   * Registers a callback invoked for every incoming PocketBase SSE frame
   * (unlike $effect on `lastEvent`, this never coalesces rapid bursts).
   */
  subscribe(listener: EventListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  clearEvents(): void {
    this.recentEvents = [];
  }

  private openSource(): void {
    if (this.source || this.refCount <= 0) return;

    const es = new EventSource("/api/events");
    this.source = es;

    es.onopen = () => {
      this.connected = true;
      this.reconnectAttempts = 0;
    };

    es.onerror = () => {
      this.connected = false;
      if (es.readyState === EventSource.CLOSED) {
        if (this.source === es) {
          this.source = null;
        }
        this.scheduleReconnect();
      }
    };

    es.addEventListener("pb", (event) => {
      try {
        const data = JSON.parse((event as MessageEvent).data) as LiveEventPayload;
        this.lastEvent = data;
        this.revision += 1;
        this.recentEvents = [data, ...this.recentEvents.slice(0, MAX_RECENT_EVENTS - 1)];
        for (const listener of this.listeners) {
          try {
            listener(data);
          } catch {
            // Keep delivering events to remaining subscribers.
          }
        }
      } catch {
        // Ignore malformed SSE frames.
      }
    });
  }

  private scheduleReconnect(): void {
    if (this.refCount <= 0 || this.reconnectTimer) return;
    const delay = Math.min(1000 * 2 ** this.reconnectAttempts, 30000);
    this.reconnectAttempts += 1;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.openSource();
    }, delay);
  }

  disconnect(): void {
    if (this.refCount > 0) {
      this.refCount -= 1;
    }
    if (this.refCount > 0) return;

    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.reconnectAttempts = 0;
    if (this.source) {
      this.source.close();
      this.source = null;
    }
    this.connected = false;
  }
}

export const liveStore = new LiveStore();
