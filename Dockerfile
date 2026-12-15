# =============================================================================
# ZeroTrack by Hrishabh Divya Jha  —  self-hosted personal budget manager
# One container, zero config, no API keys. All data lives on a mounted volume.
#   build:  docker build -t zerotrack .        (or:  podman build -t zerotrack .)
#   run:    docker run -d --name zerotrack -p 9100:8080 \
#               -v zt-data:/data -v zt-backups:/backups zerotrack
#   open:   http://localhost:9100   (LAN: http://<machine-IP>:9100)
# =============================================================================

# ---------- Stage 1: build (deps + frontend) --------------------------------
FROM node:22-slim AS builder
# build tools only needed to compile the native better-sqlite3 binding if no prebuilt is found
RUN apt-get update && apt-get install -y --no-install-recommends \
      python3 make g++ ca-certificates \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# workspace manifests first (layer cache)
COPY package.json package-lock.json ./
COPY server/package.json server/
COPY web/package.json web/
RUN npm ci --no-audit --no-fund

# FULL application source (server/ code + web/ source) — no local data, ever
COPY server/ server/
COPY web/ web/

# build the frontend into web/dist
RUN npm run build -w web

# keep only production dependencies for a smaller image
RUN npm prune --production

# ---------- Stage 2: slim runtime -------------------------------------------
FROM node:22-slim AS runtime
ENV NODE_ENV=production \
    PORT=8080 \
    ZEROTRACK_DATA=/data \
    ZEROTRACK_BACKUPS=/backups

# non-root user; data is writable via the mounted volume
RUN groupadd -r zt && useradd -r -g zt -m zt \
    && mkdir -p /data /backups && chown -R zt:zt /data /backups

WORKDIR /app
COPY --from=builder --chown=zt:zt /app/package.json /app/package-lock.json ./
COPY --from=builder --chown=zt:zt /app/server        server/
COPY --from=builder --chown=zt:zt /app/web/dist      web/dist
COPY --from=builder --chown=zt:zt /app/node_modules  node_modules

USER zt
VOLUME ["/data", "/backups"]
EXPOSE 8080

# health check: the API must answer /api/health
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://localhost:8080/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "server/src/index.js"]
