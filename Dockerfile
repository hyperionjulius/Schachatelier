# ---- Stage 1: Build frontend ----
FROM node:24-alpine AS builder
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build

# ---- Stage 2: Runtime ----
FROM node:24-alpine AS runtime
WORKDIR /app
COPY --from=builder /app/dist ./dist
COPY server ./server
COPY package.json ./package.json
RUN mkdir -p /data
VOLUME /data
ENV NODE_ENV=production \
    PORT=4848 \
    DATA_DIR=/data
EXPOSE 4848
HEALTHCHECK --interval=60s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:4848/api/health || exit 1
CMD ["node", "server/index.mjs"]
