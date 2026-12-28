# The API and the worker, one image. Build from the repository root:
#   docker build -f apps/api/Dockerfile -t omari-api .
# Run the API with the default command, the worker with
#   node --import tsx src/worker.ts
# and migrations, before a new API starts, with
#   npx prisma migrate deploy        (MIGRATE_DATABASE_URL on the direct address)
FROM node:24-slim
RUN apt-get update && apt-get install -y --no-install-recommends openssl \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NODE_ENV=production

COPY package.json package-lock.json ./
COPY packages/core/package.json packages/core/
COPY packages/paper/package.json packages/paper/
COPY apps/api/package.json apps/api/prisma.config.ts apps/api/
COPY apps/api/prisma apps/api/prisma
RUN npm ci --workspace @omari/api --omit=dev && npm cache clean --force

COPY packages/core/src packages/core/src
COPY packages/paper/src packages/paper/src
COPY apps/api/src apps/api/src
# The one-off commands: the first operator, the placeholder terms.
COPY apps/api/scripts apps/api/scripts
COPY apps/api/tsconfig.json apps/api/
COPY tsconfig.base.json ./

WORKDIR /app/apps/api
# A volume mounted here takes this folder's owner, so the API can write to it.
RUN mkdir .storage && chown node:node .storage
USER node
EXPOSE 4000
CMD ["node", "--import", "tsx", "src/server.ts"]
