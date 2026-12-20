FROM oven/bun:1.5-slim AS builder
WORKDIR /app

COPY package.json bun.lock tsconfig.base.json ./
COPY packages/core/package.json ./packages/core/package.json
COPY apps/web/package.json ./apps/web/package.json
COPY apps/worker/package.json ./apps/worker/package.json

RUN bun install --frozen-lockfile

COPY packages/core ./packages/core
COPY apps/web ./apps/web

RUN bun run --cwd apps/web build

FROM oven/bun:1.5-slim AS prod-deps
WORKDIR /app

COPY package.json bun.lock tsconfig.base.json ./
COPY packages/core/package.json ./packages/core/package.json
COPY apps/web/package.json ./apps/web/package.json
COPY apps/worker/package.json ./apps/worker/package.json

RUN bun install --production --frozen-lockfile

FROM oven/bun:1.5-slim AS runner
ARG TARGETARCH=amd64
ARG PB_VERSION=0.40.6

ENV NODE_ENV=production
ENV PORT=3000
ENV HOST=0.0.0.0

RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates unzip curl \
  && curl -fsSL -o /tmp/pocketbase.zip \
    "https://github.com/pocketbase/pocketbase/releases/download/v${PB_VERSION}/pocketbase_${PB_VERSION}_linux_${TARGETARCH}.zip" \
  && unzip -o /tmp/pocketbase.zip pocketbase -d /usr/local/bin \
  && chmod +x /usr/local/bin/pocketbase \
  && rm -rf /tmp/pocketbase.zip \
  && apt-get purge -y --auto-remove unzip curl \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY --from=prod-deps /app/package.json /app/bun.lock ./
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=prod-deps /app/packages/core/package.json ./packages/core/package.json
COPY --from=prod-deps /app/packages/core/node_modules ./packages/core/node_modules
COPY --from=prod-deps /app/apps/web/package.json ./apps/web/package.json
COPY --from=prod-deps /app/apps/web/node_modules ./apps/web/node_modules

COPY --from=builder /app/packages/core/src ./packages/core/src
COPY --from=builder /app/packages/core/tsconfig.json ./packages/core/tsconfig.json
COPY --from=builder /app/apps/web/server.ts ./apps/web/server.ts
COPY --from=builder /app/apps/web/build ./apps/web/build
COPY apps/web/entrypoint.sh /app/apps/web/entrypoint.sh

RUN sed -i 's/\r$//' /app/apps/web/entrypoint.sh \
  && chmod +x /app/apps/web/entrypoint.sh

EXPOSE 3000 8090

ENTRYPOINT ["/app/apps/web/entrypoint.sh"]
