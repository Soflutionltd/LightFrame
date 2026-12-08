FROM node:24-alpine

WORKDIR /app

COPY src/lib/utils/semver.js ./src/lib/utils/semver.js
COPY src/lib/release/manifest.js ./src/lib/release/manifest.js
COPY relay/src ./relay/src

RUN mkdir -p /cache && chown -R node:node /app /cache

USER node

ENV NODE_ENV=production
ENV PORT=8787
ENV HOST=0.0.0.0
ENV RELAY_CACHE_DIR=/cache

EXPOSE 8787

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:8787/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "relay/src/server.mjs"]
