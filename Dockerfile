# The game server. The website is separate and runs anywhere Next.js does.
FROM oven/bun:1.4.5-alpine AS build
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --ignore-scripts
COPY shared ./shared
COPY server ./server
RUN bun build server/index.ts --target=bun --minify --outfile dist/server.js

FROM oven/bun:1.4.5-alpine
WORKDIR /app
COPY --from=build /app/dist/server.js ./server.js
# Reports from players are written here. Mount a volume to keep them.
RUN mkdir -p /data && chown bun:bun /data
USER bun
ENV PORT=4100 REPORT_FILE=/data/reports.jsonl
EXPOSE 4100
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- "http://127.0.0.1:$PORT/health" || exit 1
CMD ["bun", "server.js"]
