# syntax=docker/dockerfile:1
# Build context is the REPO ROOT (see docker-compose.yml) because this is an
# npm-workspaces monorepo — the lockfile and hoisted node_modules live there.

FROM node:22-alpine AS base
WORKDIR /app
# Prisma's query engine needs openssl on Alpine.
RUN apk add --no-cache openssl
ENV npm_config_update_notifier=false

# ── deps ─────────────────────────────────────────────────────
FROM base AS deps
COPY package.json package-lock.json ./
COPY backend/package.json backend/package.json
COPY frontend/package.json frontend/package.json
COPY backend/prisma backend/prisma
RUN npm ci

# ── dev: hot reload; compose bind-mounts the source over this ─
FROM deps AS dev
COPY . .
RUN npm run db:generate
EXPOSE 4000
CMD ["npm", "run", "dev", "--workspace", "backend"]

# ── build ────────────────────────────────────────────────────
FROM deps AS build
COPY . .
RUN npm run db:generate && npm run build --workspace backend

# ── prod ─────────────────────────────────────────────────────
FROM base AS prod
ENV NODE_ENV=production
COPY package.json package-lock.json ./
COPY backend/package.json backend/package.json
COPY frontend/package.json frontend/package.json
COPY backend/prisma backend/prisma
RUN npm ci --omit=dev --workspace backend --include-workspace-root
# The generated Prisma client is hoisted to the workspace root.
COPY --from=build /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=build /app/backend/dist ./backend/dist
EXPOSE 4000
CMD ["node", "backend/dist/server.js"]
