# The web. Build from the repository root, naming where it forwards /api:
# Next writes that address into the build, so it cannot change at start.
#   docker build -f apps/web/Dockerfile --build-arg API_INTERNAL_URL=http://omari-api:4000 -t omari-web .
FROM node:24-slim
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

COPY package.json package-lock.json ./
COPY packages/core/package.json packages/core/
COPY apps/web/package.json apps/web/
RUN npm ci --workspace @omari/web --include=dev --ignore-scripts && npm cache clean --force

COPY tsconfig.base.json ./
COPY packages/core/src packages/core/src
COPY apps/web apps/web

ARG API_INTERNAL_URL
ENV API_INTERNAL_URL=$API_INTERNAL_URL NODE_ENV=production
WORKDIR /app/apps/web
RUN test -n "$API_INTERNAL_URL" && npx next build && chown -R node:node .next

USER node
EXPOSE 3000
CMD ["npx", "next", "start", "-p", "3000"]
