import http from "node:http";
import { WebSocket, WebSocketServer } from "ws";
import { handler } from "./build/handler.js";

const PORT = Number(process.env.PORT || process.env.PUBLIC_PORT || 3000);
const HOST = process.env.HOST || "0.0.0.0";
const UPSTREAM_OPEN_TIMEOUT_MS = 10_000;
const MAX_BUFFERED_BYTES = 8 * 1024 * 1024;
const WORKER_NOVNC_WS_URL = (process.env.WORKER_NOVNC_WS_URL || "ws://worker:6080").replace(
  /\/+$/,
  "",
);

/**
 * @arch-archetype gateway
 * @arch-summary Serves the built SvelteKit HTTP handler and proxies /api/novnc/ws WebSocket upgrades to the worker noVNC endpoint. Enforces origin allowlist checks on WebSocket upgrades and rejects unauthorized origins with 403. Closes both sockets on any upstream or client error.
 * @arch-assumes SvelteKit build/handler.js exists and WORKER_NOVNC_WS_URL points to the worker websockify port.
 */
// @arch-flow-step [SHARED STATE] Creates HTTP server wrapping SvelteKit handler and detached WebSocketServer for noVNC upgrades.
const server = http.createServer(handler);
const wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 * 1024 });

const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

function isAllowedUpgradeOrigin(req: http.IncomingMessage): boolean {
  const origin = req.headers.origin;
  if (!origin) return false;
  if (ALLOWED_ORIGINS.includes(origin)) return true;
  try {
    const originUrl = new URL(origin);
    const reqHost = req.headers.host;
    if (!reqHost) return false;
    return originUrl.host === reqHost;
  } catch {
    return false;
  }
}

// @arch-flow-step Gates WebSocket upgrades on /api/novnc/ws path and origin allowlist; destroys unauthorized sockets with 403.
server.on("upgrade", (req, socket, head) => {
  let url: URL;
  try {
    url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);
  } catch {
    socket.write("HTTP/1.1 400 Bad Request\r\n\r\n");
    socket.destroy();
    return;
  }
  if (url.pathname !== "/api/novnc/ws") {
    socket.destroy();
    return;
  }

  if (!isAllowedUpgradeOrigin(req)) {
    socket.write("HTTP/1.1 403 Forbidden\r\n\r\n");
    socket.destroy();
    return;
  }

  // @arch-flow-step Upgrades client socket and bridges bidirectional binary frames with worker websockify upstream.
  wss.handleUpgrade(req, socket, head, (clientWs) => {
    const upstreamUrl = `${WORKER_NOVNC_WS_URL}/websockify`;
    const upstreamWs = new WebSocket(upstreamUrl, ["binary"]);
    const upstreamTimer = setTimeout(() => {
      if (upstreamWs.readyState === WebSocket.CONNECTING) {
        closeBoth(1011, "Worker noVNC WebSocket timed out");
      }
    }, UPSTREAM_OPEN_TIMEOUT_MS);

    const closeBoth = (code = 1000, reason = "") => {
      clearTimeout(upstreamTimer);
      if (clientWs.readyState === WebSocket.OPEN || clientWs.readyState === WebSocket.CONNECTING) {
        clientWs.close(code, reason);
      }
      if (
        upstreamWs.readyState === WebSocket.OPEN ||
        upstreamWs.readyState === WebSocket.CONNECTING
      ) {
        upstreamWs.close(code, reason);
      }
    };

    clientWs.on("message", (data, isBinary) => {
      if (upstreamWs.readyState === WebSocket.OPEN) {
        if (upstreamWs.bufferedAmount > MAX_BUFFERED_BYTES) {
          closeBoth(1013, "Backpressure limit exceeded");
          return;
        }
        upstreamWs.send(data, { binary: isBinary });
      }
    });

    upstreamWs.on("open", () => clearTimeout(upstreamTimer));
    upstreamWs.on("message", (data, isBinary) => {
      if (clientWs.readyState === WebSocket.OPEN) {
        if (clientWs.bufferedAmount > MAX_BUFFERED_BYTES) {
          closeBoth(1013, "Backpressure limit exceeded");
          return;
        }
        clientWs.send(data, { binary: isBinary });
      }
    });

    clientWs.on("close", () => closeBoth());
    upstreamWs.on("close", () => closeBoth());

    clientWs.on("error", () => closeBoth(1011, "Client WebSocket error"));
    upstreamWs.on("error", () => closeBoth(1011, "Worker noVNC WebSocket unreachable"));
  });
});

server.listen(PORT, HOST, () => {
  console.log(`[sift-web] listening on http://${HOST}:${PORT}`);
});

function shutdown() {
  for (const client of wss.clients) {
    client.terminate();
  }
  wss.close();
  server.close(() => process.exit(0));
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
process.on("unhandledRejection", (reason) => {
  console.error("[sift-web] unhandledRejection:", reason);
});
