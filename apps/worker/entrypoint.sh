#!/bin/sh
set -eu

rm -f /tmp/.X99-lock
rm -f /data/chrome-profile/Singleton*

Xvfb :99 -screen 0 1440x900x24 -nolisten tcp &
export DISPLAY=:99

fluxbox -display :99 &
x11vnc -display :99 -forever -shared -nopw -rfbport 5900 -listen 0.0.0.0 &
websockify --web=/usr/share/novnc 0.0.0.0:6080 localhost:5900 &

exec bun run /app/apps/worker/src/index.ts
