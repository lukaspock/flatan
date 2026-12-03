# syntax=docker/dockerfile:1
# Catan: Seas & Conquest, production image (Plan section 13).
#   docker build -t catan-seas .
#   docker run -p 3000:3000 -v catan-data:/data catan-seas
# Stage 1 builds everything, stage 2 keeps only what is needed to run.

# ---------- stage 1: build ----------
FROM node:22-bookworm-slim AS build
WORKDIR /app
ENV PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 \
    HUSKY=0

# Toolchain for better-sqlite3, used only when no prebuilt binary matches (e.g. arm64 + new Node).
RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 make g++ \
 && rm -rf /var/lib/apt/lists/*

# Dependency layer: only the package files, so code changes do not reinstall everything.
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/server/package.json apps/server/
COPY apps/client/package.json apps/client/
RUN npm ci

COPY . .
RUN npm run build \
 # Drop devDependencies; better-sqlite3 stays, already built for this OS and CPU.
 && npm prune --omit=dev

# ---------- stage 2: runtime ----------
FROM node:22-bookworm-slim AS runtime
ENV NODE_ENV=production \
    PORT=3000 \
    HOST=0.0.0.0 \
    DATA_DIR=/data
WORKDIR /app

COPY --from=build /app/package.json ./package.json
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/apps/server/package.json ./apps/server/package.json
COPY --from=build /app/apps/server/dist ./apps/server/dist
COPY --from=build /app/apps/client/dist ./apps/client/dist

# SQLite lives in /data. Mount a volume there or the games vanish with the container.
RUN mkdir -p /data && chown -R node:node /data
VOLUME ["/data"]
USER node

EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]

CMD ["node", "apps/server/dist/index.js"]
