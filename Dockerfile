# =============================================================================
# Multi-stage Dockerfile for Next.js 16 standalone production build
# =============================================================================

# ---------------------------------------------------------------------------
# Stage 1 -- Install dependencies
# ---------------------------------------------------------------------------
FROM node:20-alpine AS deps

RUN apk add --no-cache libc6-compat

WORKDIR /app

# Copy dependency manifests first to leverage Docker layer caching
COPY package.json package-lock.json ./

RUN npm ci --ignore-scripts

# ---------------------------------------------------------------------------
# Stage 2 -- Build the Next.js application
# ---------------------------------------------------------------------------
FROM node:20-alpine AS builder

WORKDIR /app

COPY --from=deps /app/node_modules ./node_modules
COPY . .

# -----------------------------------------------------------------------------
# Build-time env vars — loaded from .env.prod, which Next.js auto-reads as
# .env.production during `next build`. Edit .env.prod to update addresses or
# feature flags without touching this Dockerfile.
# NEXT_PUBLIC_* values are visible to every browser visitor; never put secrets
# in .env.prod (secrets stay in AWS SSM and are injected at docker run time).
# -----------------------------------------------------------------------------

# Copy deployment env BEFORE build so Next.js inlines NEXT_PUBLIC_* into bundle.
COPY .env.prod ./.env.production

ENV NEXT_TELEMETRY_DISABLED=1

RUN npm run build

# ---------------------------------------------------------------------------
# Stage 3 -- Production image (standalone output)
# ---------------------------------------------------------------------------
FROM node:20-alpine AS runner

WORKDIR /app

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1

# Run as non-root for security
RUN addgroup --system --gid 1001 nodejs && \
    adduser --system --uid 1001 nextjs

# Copy the standalone server and static assets produced by `next build`
COPY --from=builder /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static

USER nextjs

EXPOSE 3000

ENV PORT=3000
ENV HOSTNAME="0.0.0.0"

# The standalone output produces a minimal server.js entry point
CMD ["node", "server.js"]
