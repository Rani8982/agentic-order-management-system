# syntax=docker/dockerfile:1
# Build context is the REPO ROOT (see docker-compose.yml).

FROM node:22-alpine AS base
WORKDIR /app
ENV npm_config_update_notifier=false

# ── deps ─────────────────────────────────────────────────────
FROM base AS deps
COPY package.json package-lock.json ./
COPY backend/package.json backend/package.json
COPY frontend/package.json frontend/package.json
RUN npm ci

# ── dev: Vite dev server with HMR ────────────────────────────
FROM deps AS dev
COPY . .
EXPOSE 5173
CMD ["npm", "run", "dev", "--workspace", "frontend", "--", "--host", "0.0.0.0"]

# ── build ────────────────────────────────────────────────────
FROM deps AS build
COPY . .
# Vite inlines VITE_* at build time, so the API URL must be known here.
ARG VITE_API_BASE_URL=http://localhost:4000
ENV VITE_API_BASE_URL=$VITE_API_BASE_URL
RUN npm run build --workspace frontend

# ── prod: static files behind nginx ──────────────────────────
FROM nginx:1.27-alpine AS prod
COPY frontend/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/frontend/dist /usr/share/nginx/html
EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
