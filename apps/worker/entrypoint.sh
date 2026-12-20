#!/bin/sh
set -eu

rm -f /tmp/.X99-lock /tmp/.X11-unix/X99
rm -f /data/chrome-profile/Singleton*

Xvfb :99 -screen 0 1440x900x24 -nolisten tcp &
XVFB_PID=$!
export DISPLAY=:99

# Wait until X11 socket exists so fluxbox and x11vnc never exit immediately.
i=0
while [ ! -S /tmp/.X11-unix/X99 ] && [ "$i" -lt 40 ]; do
  i=$((i + 1))
  sleep 0.25
done

fluxbox -display :99 >/dev/null 2>&1 &
x11vnc -display :99 -forever -shared -nopw -rfbport 5900 -listen 127.0.0.1 >/dev/null 2>&1 &
VNC_PID=$!

# Brief wait for x11vnc RFB listener before starting websockify.
j=0
while [ "$j" -lt 20 ]; do
  if bun -e "const s = Bun.connect({hostname:'127.0.0.1',port:5900,socket:{open(sk){sk.end();process.exit(0)},error(){process.exit(1)},data(){}}}).catch(()=>process.exit(1));" 2>/dev/null; then
    break
  fi
  j=$((j + 1))
  sleep 0.2
done

websockify --web=/usr/share/novnc 0.0.0.0:6080 127.0.0.1:5900 >/dev/null 2>&1 &

exec bun run /app/apps/worker/src/index.ts
