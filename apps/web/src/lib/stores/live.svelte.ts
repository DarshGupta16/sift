export interface LiveEventPayload {
  collection: string;
  action: string;
  id?: string;
  timestamp: string;
}

class LiveStore {
  connected = $state(false);
  lastEvent = $state<LiveEventPayload | null>(null);
  revision = $state(0);

  private source: EventSource | null = null;

  connect(): () => void {
    if (typeof window === "undefined") return () => {};
    if (this.source) return () => this.disconnect();

    const es = new EventSource("/api/events");
    this.source = es;

    es.onopen = () => {
      this.connected = true;
    };

    es.onerror = () => {
      this.connected = false;
    };

    es.addEventListener("pb", (event) => {
      try {
        const data = JSON.parse((event as MessageEvent).data) as LiveEventPayload;
        this.lastEvent = data;
        this.revision += 1;
      } catch {
        // Ignore malformed SSE frames.
      }
    });

    return () => this.disconnect();
  }

  disconnect(): void {
    if (this.source) {
      this.source.close();
      this.source = null;
    }
    this.connected = false;
  }
}

export const liveStore = new LiveStore();
