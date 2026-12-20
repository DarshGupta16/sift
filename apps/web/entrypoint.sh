#!/bin/sh
set -eu

if [ -z "${PB_ADMIN_EMAIL:-}" ]; then
  echo "Error: PB_ADMIN_EMAIL is required." >&2
  exit 1
fi

if [ -z "${PB_ADMIN_PASSWORD:-}" ]; then
  echo "Error: PB_ADMIN_PASSWORD is required." >&2
  exit 1
fi

mkdir -p /pb/pb_data

# Idempotent on every boot so env changes stay in sync with the superuser account.
/usr/local/bin/pocketbase superuser upsert "$PB_ADMIN_EMAIL" "$PB_ADMIN_PASSWORD" --dir=/pb/pb_data

# Start PocketBase on bridge network (host maps 127.0.0.1:8090:8090 only).
/usr/local/bin/pocketbase serve --http=0.0.0.0:8090 --dir=/pb/pb_data &
PB_PID=$!

# Wait until PocketBase accepts requests before starting SvelteKit.
i=0
while [ "$i" -lt 60 ]; do
  if bun -e "fetch('http://127.0.0.1:8090/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" 2>/dev/null; then
    break
  fi
  i=$((i + 1))
  sleep 0.25
done

bun run /app/apps/web/server.ts &
WEB_PID=$!

cleanup() {
  kill -TERM "$WEB_PID" "$PB_PID" 2>/dev/null || true
  wait "$WEB_PID" "$PB_PID" 2>/dev/null || true
  exit 0
}

trap cleanup INT TERM

# Exit container if either process terminates unexpectedly so Docker restarts cleanly.
while kill -0 "$PB_PID" 2>/dev/null && kill -0 "$WEB_PID" 2>/dev/null; do
  sleep 1
done

cleanup
