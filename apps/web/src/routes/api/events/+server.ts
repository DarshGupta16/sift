import { addSseListener } from "$lib/server/events";
import type { RequestHandler } from "./$types";

/**
 * @arch-archetype gateway
 * @arch-summary Streams PocketBase realtime collection updates to dashboard clients over Server-Sent Events (/api/events). Emits 25-second keepalive pings and unsubscribes listeners on stream cancellation.
 * @arch-assumes PocketBase realtime subscription hub runs in $lib/server/events.
 */
export const GET: RequestHandler = async () => {
  const encoder = new TextEncoder();
  let cancelled = false;
  let cleanup: (() => void) | null = null;
  let heartbeat: ReturnType<typeof setInterval> | null = null;

  const stream = new ReadableStream({
    async start(controller) {
      controller.enqueue(encoder.encode(": connected\n\n"));

      const unsub = await addSseListener((msg) => {
        if (cancelled) return;
        try {
          controller.enqueue(encoder.encode(`event: pb\ndata: ${JSON.stringify(msg)}\n\n`));
        } catch {
          // Stream closed.
        }
      });

      if (cancelled) {
        unsub();
        return;
      }
      cleanup = unsub;

      heartbeat = setInterval(() => {
        if (cancelled) {
          if (heartbeat) clearInterval(heartbeat);
          return;
        }
        try {
          controller.enqueue(encoder.encode(": ping\n\n"));
        } catch {
          if (heartbeat) clearInterval(heartbeat);
        }
      }, 25000);
    },
    cancel() {
      cancelled = true;
      if (heartbeat) clearInterval(heartbeat);
      cleanup?.();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
};
