FROM node:22-alpine AS builder
WORKDIR /app

# Install all deps (including devDeps for the build).
# We copy the root package.json + lockfile so npm workspaces resolve correctly.
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
RUN npm ci --workspace=@luizianne/api --include=dev

COPY apps/api ./apps/api
COPY db ./db

RUN cd apps/api && npx nest build

# Drop devDependencies at workspace root to slim runtime layer.
RUN npm prune --workspace=@luizianne/api --omit=dev && npm cache clean --force

# ── runtime ──────────────────────────────────────────────────────────────────
FROM node:22-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production

COPY --chown=node:node --from=builder /app/package.json            ./
COPY --chown=node:node --from=builder /app/node_modules            ./node_modules
COPY --chown=node:node --from=builder /app/apps/api/package.json   ./apps/api/
COPY --chown=node:node --from=builder /app/apps/api/dist           ./apps/api/dist
COPY --chown=node:node --from=builder /app/apps/api/scripts        ./apps/api/scripts
COPY --chown=node:node --from=builder /app/db                      ./db

# Entrypoint somente-leitura/execução sob usuário não-privilegiado (anti-rootkit)
COPY --chown=node:node apps/api/docker-entrypoint.sh /docker-entrypoint.sh
RUN chmod 0555 /docker-entrypoint.sh

USER node
WORKDIR /app/apps/api
EXPOSE 8000
ENTRYPOINT ["/docker-entrypoint.sh"]
