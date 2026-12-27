# ── Stage 1: Build PWA Mobile-First (React + Vite + Tailwind) ────────────────
FROM node:22-alpine AS web-builder
WORKDIR /web

COPY app/web/package*.json ./
RUN npm ci

COPY app/web/ ./
RUN npm run build

# ── Stage 2: Runtime cloud-agnostic (Node.js + CAP + SQLite) ─────────────────
# Excluye dependencias opcionales pesadas (@huggingface/transformers ~757 MB RSS)
# para operar con bajo consumo de RAM (~136 MB RSS, evidencia PI4).
FROM node:22-alpine AS runtime
WORKDIR /app

ENV NODE_ENV=production \
    PORT=4004 \
    EMBEDDINGS_PROVIDER=tfidf \
    AI_LLM_PROVIDER=none \
    CDS_REQUIRES_DB_KIND=sqlite \
    CDS_REQUIRES_DB_CREDENTIALS_URL=/app/data/watch.sqlite

COPY package*.json ./
RUN npm ci --omit=dev --omit=optional

COPY db/ ./db/
COPY srv/ ./srv/
COPY app/watches/webapp/ ./app/watches/webapp/
COPY --from=web-builder /web/dist ./app/web/dist

RUN mkdir -p /app/data && chown -R node:node /app

USER node
EXPOSE 4004

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD wget -qO- http://127.0.0.1:${PORT}/auth/health || exit 1

CMD ["npx", "cds-serve"]
