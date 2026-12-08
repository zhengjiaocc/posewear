FROM node:24-alpine AS catalogs
WORKDIR /app
COPY scripts/catalog-source.mjs scripts/snapshot-catalogs.mjs ./scripts/
RUN node scripts/snapshot-catalogs.mjs

FROM python:3.12-alpine AS site
WORKDIR /app
ENV PYTHONUTF8=1
ARG SITE_URL=https://yizi.zhengjiao.cc
ENV POSEWEAR_SITE=$SITE_URL
COPY src ./src
COPY functions ./functions
COPY post.py seo.py LICENSE ./
COPY scripts/build-container-site.py ./scripts/
COPY tests/check_csp.py ./tests/
COPY --from=catalogs /app/catalog-snapshot ./catalog-snapshot
RUN python scripts/build-container-site.py && python tests/check_csp.py dist

FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production PORT=8080
# Sharp/librsvg renders MCP contact sheet labels in the server runtime.
RUN apk add --no-cache fontconfig font-dejavu font-noto-cjk && fc-cache -f
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund && npm cache clean --force
ARG BUILD_HASH=unknown
ENV BUILD_HASH=$BUILD_HASH
LABEL org.opencontainers.image.source="https://github.com/zhengjiaocc/posewear"
COPY --from=site --chown=node:node /app/dist ./dist
COPY --chown=node:node functions ./functions
COPY --chown=node:node deploy/server.mjs deploy/public-fetch.mjs deploy/private-store.mjs deploy/admin-api.mjs deploy/id-registry.mjs ./deploy/
COPY --chown=node:node mcp ./mcp
COPY --chown=node:node scripts/catalog-source.mjs ./scripts/
COPY --chown=node:node src/references.js ./src/
USER node
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 CMD node -e "fetch('http://127.0.0.1:8080/health').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"
CMD ["node", "deploy/server.mjs"]
