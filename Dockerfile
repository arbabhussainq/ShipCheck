# ShipCheck: API + website in one image. Microsoft's Playwright image already has Node, Chromium (the exact build
# Playwright 1.65.1 expects) and the system libraries Chromium needs. Keep the tag in step with the playwright
# version in apps/api/package.json.
FROM mcr.microsoft.com/playwright:v1.65.1-noble AS build
WORKDIR /app
ENV PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 \
    PLAYWRIGHT_BROWSERS_PATH=/ms-playwright

# Dependencies first, so code changes don't reinstall them.
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN npm ci --legacy-peer-deps --no-audit --no-fund

COPY tsconfig.base.json ./
COPY packages packages
COPY apps apps
COPY scripts scripts
RUN npm run build \
 && npm prune --omit=dev --legacy-peer-deps --no-audit --no-fund

FROM mcr.microsoft.com/playwright:v1.65.1-noble
WORKDIR /app
ENV NODE_ENV=production \
    PLAYWRIGHT_BROWSERS_PATH=/ms-playwright \
    DATA_DIR=/data \
    WEB_HOST=0.0.0.0 \
    WEB_PORT=8080 \
    API_PORT=4100

COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules node_modules
COPY --from=build /app/packages/shared/package.json packages/shared/
COPY --from=build /app/packages/shared/dist packages/shared/dist
COPY --from=build /app/apps/api/package.json apps/api/
COPY --from=build /app/apps/api/dist apps/api/dist
COPY --from=build /app/apps/web/dist apps/web/dist
COPY --from=build /app/scripts scripts

# Screenshots live here; mount a volume so they survive restarts.
RUN mkdir -p /data && chown -R pwuser:pwuser /data
USER pwuser
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:8080/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "scripts/start-prod.mjs"]
