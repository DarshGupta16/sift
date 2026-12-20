FROM oven/bun:1.5 AS builder
WORKDIR /app

COPY package.json bun.lock tsconfig.base.json ./
COPY packages/core/package.json ./packages/core/package.json
COPY apps/web/package.json ./apps/web/package.json
COPY apps/worker/package.json ./apps/worker/package.json

RUN bun install --frozen-lockfile

COPY packages/core ./packages/core
COPY apps/web ./apps/web

RUN bun run --cwd apps/web build

FROM oven/bun:1.5 AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000
ENV HOST=0.0.0.0

COPY --from=builder /app/package.json /app/bun.lock ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages/core ./packages/core
COPY --from=builder /app/apps/web/package.json ./apps/web/package.json
COPY --from=builder /app/apps/web/server.ts ./apps/web/server.ts
COPY --from=builder /app/apps/web/build ./apps/web/build

EXPOSE 3000
CMD ["bun", "run", "apps/web/server.ts"]
