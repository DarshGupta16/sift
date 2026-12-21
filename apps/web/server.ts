import http from "node:http";
import { WebSocket, WebSocketServer } from "ws";
import { handler } from "./build/handler.js";

const PORT = Number(process.env.PORT || process.env.PUBLIC_PORT || 3000);
const HOST = process.env.HOST || "0.0.0.0";
const WORKER_NOVNC_WS_URL = (process.env.WORKER_NOVNC_WS_URL || "ws://worker:6080").replace(
  /\/+$/,
  "",
);

const server = http.createServer(handler);
const wss = new WebSocketServer({ noServer: true });

const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

function isAllowedUpgradeOrigin(req: http.IncomingMessage): boolean {
  const origin = req.headers.origin;
  if (!origin) return true;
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

server.on("upgrade", (req, socket, head) => {
  const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);
  if (url.pathname !== "/api/novnc/ws") {
    socket.destroy();
    return;
  }

  if (!isAllowedUpgradeOrigin(req)) {
    socket.write("HTTP/1.1 403 Forbidden\r\n\r\n");
    socket.destroy();
    return;
  }

  wss.handleUpgrade(req, socket, head, (clientWs) => {
    const upstreamUrl = `${WORKER_NOVNC_WS_URL}/websockify`;
    const upstreamWs = new WebSocket(upstreamUrl, ["binary"]);

    const closeBoth = (code = 1000, reason = "") => {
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
        upstreamWs.send(data, { binary: isBinary });
      }
    });

    upstreamWs.on("message", (data, isBinary) => {
      if (clientWs.readyState === WebSocket.OPEN) {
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
