FROM mcr.microsoft.com/playwright:v1.52.0-noble

ENV DEBIAN_FRONTEND=noninteractive

RUN apt-get update && apt-get install -y --no-install-recommends \
  unzip \
  curl \
  xvfb \
  fluxbox \
  x11vnc \
  websockify \
  novnc \
  procps \
  && rm -rf /var/lib/apt/lists/*

RUN curl -fsSL https://bun.sh/install | bash -s "bun-v1.5.0"
ENV PATH="/root/.bun/bin:${PATH}"

WORKDIR /app

COPY package.json bun.lock tsconfig.base.json ./
COPY packages/core ./packages/core
COPY apps/worker/package.json ./apps/worker/package.json

RUN bun install --frozen-lockfile

COPY apps/worker ./apps/worker

RUN sed -i 's/\r$//' /app/apps/worker/entrypoint.sh \
  && chmod +x /app/apps/worker/entrypoint.sh

EXPOSE 4100 6080

ENTRYPOINT ["/app/apps/worker/entrypoint.sh"]
