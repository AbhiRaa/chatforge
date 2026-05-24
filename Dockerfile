# ---- Builder stage ----
FROM node:20-alpine AS builder

RUN corepack enable && corepack prepare pnpm@9 --activate

WORKDIR /app

# Copy workspace config and lockfile first for better layer caching
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json turbo.json tsconfig.base.json ./

# Copy package.json files for each workspace package
COPY packages/core/package.json packages/core/tsconfig.json ./packages/core/
COPY packages/server/package.json packages/server/tsconfig.json ./packages/server/
COPY packages/widget/package.json ./packages/widget/
COPY packages/dashboard/package.json ./packages/dashboard/

# Install all dependencies (including devDependencies for build)
RUN pnpm install --frozen-lockfile

# Copy source code
COPY packages/core/ ./packages/core/
COPY packages/server/ ./packages/server/
COPY packages/widget/ ./packages/widget/
COPY packages/dashboard/ ./packages/dashboard/

# Dashboard bundle bakes these URLs in at build time via
# import.meta.env.VITE_*. The docker-compose.prod.yml build.args
# stanza passes them through from the host .env. Defaults preserve
# dev behaviour when the Dockerfile is built without args.
ARG VITE_API_URL=http://localhost:3000/api
ARG VITE_EMBED_WIDGET_SRC
ARG VITE_EMBED_API_URL
ENV VITE_API_URL=$VITE_API_URL \
    VITE_EMBED_WIDGET_SRC=$VITE_EMBED_WIDGET_SRC \
    VITE_EMBED_API_URL=$VITE_EMBED_API_URL

# Generate Prisma client
RUN pnpm --filter @chatforge/server db:generate

# Build all packages (turbo handles dependency order)
RUN pnpm build

# Prune to production dependencies only
RUN pnpm prune --prod


# ---- Runner stage ----
FROM node:20-alpine AS runner

RUN corepack enable && corepack prepare pnpm@9 --activate

WORKDIR /app

ENV NODE_ENV=production

# Copy workspace config
COPY pnpm-workspace.yaml package.json ./

# Copy pruned node_modules
COPY --from=builder /app/node_modules/ ./node_modules/

# Copy core package (runtime dependency of server)
COPY --from=builder /app/packages/core/package.json ./packages/core/
COPY --from=builder /app/packages/core/dist/ ./packages/core/dist/
COPY --from=builder /app/packages/core/node_modules/ ./packages/core/node_modules/

# Copy server build output + Prisma files
COPY --from=builder /app/packages/server/package.json ./packages/server/
COPY --from=builder /app/packages/server/dist/ ./packages/server/dist/
COPY --from=builder /app/packages/server/node_modules/ ./packages/server/node_modules/
COPY --from=builder /app/packages/server/prisma/ ./packages/server/prisma/

# Copy widget build output (served as static assets via Caddy)
COPY --from=builder /app/packages/widget/package.json ./packages/widget/
COPY --from=builder /app/packages/widget/dist/ ./packages/widget/dist/
# dev.html is the HTTP-only tester landing page served at /dev.html
COPY --from=builder /app/packages/widget/dev.html ./packages/widget/dev.html

# Copy dashboard build output (served as static assets via Caddy)
COPY --from=builder /app/packages/dashboard/package.json ./packages/dashboard/
COPY --from=builder /app/packages/dashboard/dist/ ./packages/dashboard/dist/

# Container entrypoint — runs prisma migrate deploy and publishes
# widget + dashboard dist into shared volumes for Caddy before
# starting the Node server.
COPY scripts/entrypoint.sh /usr/local/bin/entrypoint.sh
RUN chmod +x /usr/local/bin/entrypoint.sh

# Pre-create the shared static-asset volume mount points with node
# ownership. Named volumes inherit their initial ownership from the
# directory inside the image at the mount point, so this lets the
# entrypoint (running as the unprivileged `node` user) populate
# /srv/widget and /srv/dashboard at boot.
RUN mkdir -p /srv/widget /srv/dashboard && chown -R node:node /srv

# Run as non-root user
USER node

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget --no-verbose --tries=1 --spider http://localhost:3000/healthz || exit 1

ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
CMD ["node", "packages/server/dist/app.js"]
