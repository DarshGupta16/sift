FROM oven/bun:1.5-slim

ENV DEBIAN_FRONTEND=noninteractive
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright

RUN apt-get update && apt-get install -y --no-install-recommends \
  ca-certificates \
  curl \
  xvfb \
  fluxbox \
  x11vnc \
  websockify \
  novnc \
  procps \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package.json bun.lock tsconfig.base.json ./
COPY packages/core/package.json ./packages/core/package.json
COPY apps/web/package.json ./apps/web/package.json
COPY apps/worker/package.json ./apps/worker/package.json

RUN bun install --production --frozen-lockfile \
  && bunx playwright install chromium --with-deps \
  && rm -rf /var/lib/apt/lists/* /root/.bun/install/cache /tmp/*

COPY packages/core ./packages/core
COPY apps/worker ./apps/worker

RUN sed -i 's/\r$//' /app/apps/worker/entrypoint.sh \
  && chmod +x /app/apps/worker/entrypoint.sh

EXPOSE 4100 6080

ENTRYPOINT ["/app/apps/worker/entrypoint.sh"]
