# Running Omari

## Requirements

- Node 24 (`.nvmrc`), npm 11
- PostgreSQL 17 or newer (`transaction_timeout`), with a superuser for the one-time setup
- Redis 6.2 or newer
- Docker, only to build the API image

The mobile section arrives with its Phase 0 work package (0.7).

## 1. Install

```bash
npm install
```

This also installs the git hooks: lint-staged on commit, the message rules on the commit message, and `npm run gate` before a push.

## 2. API and worker

```bash
cp apps/api/.env.example apps/api/.env   # the local passwords in it are fine as they are
npm run db:setup -w @omari/api           # once: roles, the omari and omari_test databases, migrations
npm run api                              # API on :4000: /health, /ready
npm run worker                           # outbox relay and scheduled jobs
```

`db:setup` connects with the default `psql` login, which must be a superuser on the local cluster. It is safe to run again.

The database roles: `omari_owner` owns the schema and runs migrations, `omari_app` is what the API and worker use (row-level security always applies, 30-second statement and transaction limits), and `omari_ops` bypasses row-level security for operator paths and the outbox relay. Each environment creates them with `apps/api/prisma/roles.sql`.

### A schema change

```bash
cd apps/api
MIGRATE_DATABASE_URL=... npx prisma migrate dev --create-only --name <what>   # then read and finish the SQL
npm run migrate:deploy                                                     # applies to the database in .env
```

A table with `business_id` needs, in its migration: `business_id NOT NULL`, a primary or unique key on `(business_id, id)`, foreign keys to other tenant tables through `business_id`, `ENABLE` and `FORCE ROW LEVEL SECURITY`, a policy on `business_id = app_business_id()`, and explicit grants to `omari_app` and `omari_ops`. The tenant guard test fails the suite otherwise. Tenant work runs inside `withTenant`.

### Image

```bash
docker build -f apps/api/Dockerfile -t omari-api .
docker run --env-file apps/api/.env omari-api npx prisma migrate deploy   # before a new API starts
docker run --env-file apps/api/.env -p 4000:4000 omari-api                # API
docker run --env-file apps/api/.env omari-api node --import tsx src/worker.ts
```

## 3. Web

```bash
cp apps/web/.env.example apps/web/.env   # API_INTERNAL_URL: where /api is forwarded
npm run web                              # web on :3000
```

| Path           | Route group | What it is                                                                  |
| -------------- | ----------- | --------------------------------------------------------------------------- |
| `/app`         | `(owner)`   | Owner and manager web. `/app/kit` is the kit reference, never in production |
| `/console`     | `(console)` | Operator console                                                            |
| `/pay/<token>` | `(pay)`     | Payment page: light only, no custom font, works with scripts blocked        |
| `/`            | `(legal)`   | Landing, and later terms and privacy                                        |

Each group has its own root layout, so moving between groups is a full page load. The browser calls `/api/v1/...` on its own host and Next forwards it to `API_INTERNAL_URL`. `src/proxy.ts` sets a per-request CSP nonce, so every page renders on request. Before a push that touches the web, run `npx next build` in `apps/web` once: the gate does not build.

## 4. Checks

```bash
npm run gate        # format and lint on files changed since the upstream, typecheck, layer rules, affected tests
npm run gate:all    # everything, then records a pass for the exact tree under ~/.cache/omari/green/
npm test            # every test suite; the API's runs against TEST_* in apps/api/.env
```

A release looks up the record by the commit's tree: `ls ~/.cache/omari/green/$(git rev-parse HEAD^{tree})`.

## Workspaces

| Path            | Package       | What it is                                                                                                                   |
| --------------- | ------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `packages/core` | `@omari/core` | Money, quantity, error codes, base Zod schemas, code generators. Pure TypeScript: runs in Node and under Hermes on the phone |
| `apps/api`      | `@omari/api`  | Express API and BullMQ worker, Prisma schema and migrations                                                                  |
| `apps/web`      | `@omari/web`  | Next.js web: owner web, operator console, payment page, landing and legal pages, on the kit from Docavra                     |
