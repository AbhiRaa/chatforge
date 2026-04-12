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

# Copy widget build output (served as static assets)
COPY --from=builder /app/packages/widget/package.json ./packages/widget/
COPY --from=builder /app/packages/widget/dist/ ./packages/widget/dist/

# Copy dashboard build output (served as static assets)
COPY --from=builder /app/packages/dashboard/package.json ./packages/dashboard/
COPY --from=builder /app/packages/dashboard/dist/ ./packages/dashboard/dist/

# Run as non-root user
USER node

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget --no-verbose --tries=1 --spider http://localhost:3000/healthz || exit 1

CMD ["node", "packages/server/dist/app.js"]
