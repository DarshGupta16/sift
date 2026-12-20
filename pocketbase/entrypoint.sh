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

exec /usr/local/bin/pocketbase serve --http=0.0.0.0:8090 --dir=/pb/pb_data
