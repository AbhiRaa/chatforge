#!/bin/sh
set -e

# Populate shared static-asset volumes for Caddy, if mounted.
# /srv/widget and /srv/dashboard are expected to be named volumes
# mounted read-only into the caddy container and read-write here.
# Overwritten on every boot so a fresh image always wins.
if [ -d /srv/widget ]; then
  echo "[entrypoint] Publishing widget dist to /srv/widget"
  cp -r /app/packages/widget/dist/. /srv/widget/ 2>/dev/null || true
  # dev.html is the tester landing page; copied from the image if the
  # Dockerfile runner stage included it.
  if [ -f /app/packages/widget/dev.html ]; then
    cp /app/packages/widget/dev.html /srv/widget/dev.html
  fi
fi
if [ -d /srv/dashboard ]; then
  echo "[entrypoint] Publishing dashboard dist to /srv/dashboard"
  cp -r /app/packages/dashboard/dist/. /srv/dashboard/ 2>/dev/null || true
fi

echo "[entrypoint] Running prisma migrate deploy..."
# Run in a subshell so the `cd` doesn't persist into `exec "$@"` —
# Dockerfile CMD is a relative path (`node packages/server/dist/app.js`)
# resolved from WORKDIR /app, and a lingering cd to /app/packages/server
# corrupts that into /app/packages/server/packages/server/dist/app.js
# (MODULE_NOT_FOUND).
(cd /app/packages/server && npx prisma migrate deploy)

echo "[entrypoint] Starting server."
exec "$@"
