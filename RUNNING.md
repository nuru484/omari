# Running Omari

## Requirements

- Node 24 (`.nvmrc`), npm 11
- PostgreSQL 17 or newer (`transaction_timeout`), with a superuser for the one-time setup
- Redis 6.2 or newer
- Docker, only to build the API image
- For the phone app: an Android phone on the same Wi-Fi, and to make its development build either JDK 17 with the Android SDK on this machine, or an Expo account for a cloud build

Everything runs on this machine. Phones join over the same Wi-Fi.

## 1. Install

```bash
npm install
```

This also installs the git hooks: lint-staged on commit, the message rules on the commit message, and `npm run gate` before a push.

## 2. API and worker

```bash
cp apps/api/.env.example apps/api/.env   # the local passwords in it are fine as they are
npm run db:setup -w @omari/api           # once: roles, the omari and omari_test databases, migrations
npm run seed -w @omari/api               # once a business exists: puts a demo product with stock in each of its branches
npm run demo -w @omari/api               # needs an operator: fills every screen (a shop with 90 days of trade, console queues) and makes an owner with an empty shop; prints both logins
npm run demo:today -w @omari/api         # after demo, with the API running: rings up about 45 sales for today, so today's screens have something on them
npm run demo:shop -w @omari/api -- 0246147027 "Busy Mart"   # with the API running: fills any shop on this machine, by its owner's number, with products, stock, customers, expenses and two weeks of sales
node --import tsx scripts/fill.ts        # from apps/api, on a database that already trades: puts something in each table that has nothing, and sends nothing
npm run demo:worst -w @omari/api         # after demo: copies the database to omari_worst and fills the copy with two years of trade and every text at its longest; takes about five minutes
npm run api                              # API on :4000: /health, /ready
npm run worker                           # outbox relay and scheduled jobs
```

`AUTH_SECRET` in `.env` signs access tokens and derives CSRF tokens. Each environment has its own value of at least 32 characters (`openssl rand -base64 48`); changing it signs everyone out.

`FIELD_ENCRYPTION_KEY` seals the Ghana Card number in the database: 32 random bytes in base64 (`openssl rand -base64 32`), its own value in each environment. Without it those fields cannot be read, so it is backed up apart from the database. Verification documents are kept on this machine under `apps/api/.storage` (`STORAGE_DIR`) until a private bucket replaces it at deployment.

The operator console has its own sign-in: email, password and an authenticator code, always. Its first operator is made from the terminal, once per environment, and the rest are made in the console:

```bash
npm run operator -w @omari/api -- ama@example.com "Ama Owusu"   # prints the link where they choose a password
```

At their first sign-in the console shows a secret to add to an authenticator app (Google Authenticator, Authy, 1Password), then eight recovery codes, once. Set `CONSOLE_URL` when the console is not at `http://localhost:3000/console`. Operators made in the console get the same kind of link, shown once to whoever made them, to pass on by hand until the platform sends mail.

A business can only be started once terms are published, because starting it accepts them by version. The real texts are published in the console under Legal; on a development machine this publishes a marked placeholder for the terms and the privacy notice when there is none:

```bash
npm run legal -w @omari/api
```

A business trades from sign-up and has three days to send its verification details (design 7.2). Details sent from the app are decided in the console's verification queue. The terminal still works for a quick local walk; each command acts on the details sent most recently:

```bash
npm run review -w @omari/api -- approve
npm run review -w @omari/api -- more SELFIE,GHANA_CARD "The selfie is too dark. Take it again in daylight."
npm run review -w @omari/api -- reject "The Ghana Card does not match the selfie."
```

Text messages leave through a gateway that `SMS_PROVIDER` names (`apps/api/.env.example`). Locally it is `log`: the API prints each message, sign-in codes included, to its own terminal as `[sms to +233...] ...` and sends nothing. Tests collect them in memory. Production refuses `log`. A business's own messages (receipts, reminders, campaigns) are rows the worker sends: without `npm run start:worker -w @omari/api` they stay queued. Those messages use SMS credits: add a pack in the console under SMS packs, then buy it from the business's Messages page, or give credits from the business's record in the console. Messages to many customers are handed over by the worker too, and only between 8 in the morning and 8 at night, Ghana time: started at night, one waits. A business's pages on the web open on Home, which reads the same reports. Reports read rollups, which the worker works out a day at a time as sales, returns and expenses arrive; `npm run rollups -w @omari/api` works every day out here, without the worker. A business statement's PDF and Excel file are made by the worker too: without it they stay "Making". Receipts by SMS are off until the owner turns them on under Messages; the links they carry start with `PUBLIC_PAY_URL`, which locally is the web app on port 3100.

The API counts some limits in Redis: what one address may send to the routes that need no session, what one signed-in phone or browser may send, and payment prompts to one number. They are platform settings, under Settings in the console. With Redis stopped they let everything through, and the limits kept in the database (codes, wrong passwords, prompts) still hold. `TRUST_PROXY` is the number of proxies in front of the API: locally 0, so everything from the web app counts as one address. Where the web is deployed, give the API and the web the same `WEB_PROXY_KEY` (`openssl rand -base64 48`): the web then names each visitor to the API, which counts them one by one and believes nobody else who names one.

`db:setup` connects with the default `psql` login, which must be a superuser on the local cluster. It is safe to run again.

A business is paid out to a wallet (its settlement account). A new business starts on the number its owner signed up with, and its payee is made at the provider straight away; a wallet change waits for an operator (Wallet changes in the console) and then for the cooling period, after which the worker starts it. Without `npm run worker` running, an approved change never starts. The cooling period is the platform setting `wallet.cooling_hours` (24), under Settings in the console.

The database roles: `omari_owner` owns the schema and runs migrations, `omari_app` is what the API and worker use (row-level security always applies, 30-second statement and transaction limits), `omari_ops` bypasses row-level security for operator paths and the outbox relay, and `omari_backup` reads every row and writes none. Each environment creates them with `apps/api/prisma/roles.sql`.

A backup is taken as `omari_backup` (`BACKUP_DATABASE_URL`), the only role that can: `bash apps/api/scripts/backup.sh <folder>` writes the database and the private files, each with a checksum. `bash apps/api/scripts/restore-check.sh <folder>/omari-<stamp>.dump` restores it into a database of its own, times it, and proves what came back, then drops it. An `.env` made before 11 Nov 2026 needs the `BACKUP_DATABASE_URL` line from `.env.example`, then `npm run db:setup -w @omari/api` once more. What to do when something goes wrong is in `docs/RUNBOOKS.md`.

The stock ledger has a property test (`apps/api/src/modules/stock/property.test.ts`): random sequences of receipts, sales, made-to-order sales, transfers and stocktakes, each checked against a model. The tests run 1,000 sequences every time. The full 10,000 take about four minutes: `npm run test:stock -w @omari/api`.

`SUPPORT_PHONE` is the number Help tells people to call, on the phone and the web. Without it Help names nobody.

The load test (`npm run load -w @omari/api`, or `-- 20` for 20 seconds) starts an API of its own on port 4010 against the test database, makes 60 shops, and sells at the busiest rate the design allows for: 25 sales a second, four in ten by mobile money, beside the phones' sync pulls. It prints each request's timings against the design's targets and checks that no sale or unit of stock went missing; it fails when a target is missed.

### A schema change

```bash
cd apps/api
MIGRATE_DATABASE_URL=... npx prisma migrate dev --create-only --name <what>   # then read and finish the SQL
npm run migrate:deploy                                                     # applies to the database in .env
```

A table with `business_id` needs, in its migration: `business_id NOT NULL`, a primary or unique key on `(business_id, id)`, foreign keys to other tenant tables through `business_id`, `ENABLE` and `FORCE ROW LEVEL SECURITY`, a policy on `business_id = app_business_id()`, and explicit grants to `omari_app` and `omari_ops`. The tenant guard test fails the suite otherwise. Tenant work runs inside `withTenant`.

### The worst case

`npm run demo:worst -w @omari/api` makes `omari_worst`, about 1.5 GB, and only reads the database it copies. Start the API with `DATABASE_URL` and `OPS_DATABASE_URL` naming it, sign in as the demo shop's owner, and walk any page a change touches at 1440, 1024, 768, 390 and 344. A query that is slow there will be slow for a busy shop: a list never counts a relation with Prisma's `_count` (it adds up every row the business has), and a frequent job names its statuses in SQL, since a status sent as a parameter matches no partial index.

`DB_POOL_MAX` is how many connections each of a process's two database roles may hold (10). Processes times two times this stays under what the database allows.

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

| Path            | Route group | What it is                                                                  |
| --------------- | ----------- | --------------------------------------------------------------------------- |
| `/app`          | `(owner)`   | Owner and manager web. `/app/kit` is the kit reference, never in production |
| `/console`      | `(console)` | Operator console                                                            |
| `/pay/<token>`  | `(pay)`     | Payment page: plain HTML from a route handler, no script, light only        |
| `/r/<token>`    | `(pay)`     | A sale's receipt, for whoever holds its link: plain HTML, like the pay page |
| `/shop/<token>` | `(pay)`     | A branch's own QR opens here: the customer types the amount. Plain HTML     |
| `/`             | `(legal)`   | Landing, and later terms and privacy                                        |

Each group has its own root layout, so moving between groups is a full page load. The browser calls `/api/v1/...` on its own host and Next forwards it to `API_INTERNAL_URL`. `src/proxy.ts` sets a per-request CSP nonce, so every page renders on request. Before a push that touches the web, run `npx next build` in `apps/web` once: the gate does not build.

## 4. Mobile app

The phone runs a development build: the app with its native parts (SQLCipher, SecureStore), which loads its JavaScript from this machine.

1. Start the API (section 2) and the bundler:

   ```bash
   npm run mobile        # expo start --dev-client --lan
   ```

   Leave `EXPO_PUBLIC_API_URL` unset in `apps/mobile/.env`: the app then calls the API on the machine that serves its JavaScript, at port 4000. Check from the phone's browser that `http://<machine LAN IP>:4000/health` answers. A receipt shared from the phone links to the web app on that machine at port 3000 (`/r/<token>`); set `EXPO_PUBLIC_RECEIPT_URL` to send customers elsewhere.

2. Install the development build on the phone. Once, and again after any native change (a new native package, `app.config.js`):

   ```bash
   cd apps/mobile
   npx expo run:android --device                                    # phone on USB with USB debugging; needs JDK 17 and the Android SDK
   npx eas-cli build --platform android --profile development --local   # same requirements, gives an APK to copy to other phones
   ```

   Or build it in Expo's cloud, which needs neither on this machine. The project is `@manuru/omari` (`eas whoami` must be that account); the build takes about half an hour and ends with a link to an APK, which a phone installs by opening it:

   ```bash
   npx eas-cli build --platform android --profile development
   ```

   It installs as "Omari Dev" (`app.omari.merchant.dev`), beside any other variant.

   **Updates over the air.** An installed development or preview build fetches new JavaScript and pictures by itself; only a native change needs a new build (a new native package, a changed icon, permissions in `app.config.js`). Each build listens to the channel named after its profile in `eas.json`, and takes an update only when the native parts match (`runtimeVersion` is their fingerprint). A push to `main` that touches the phone app or `packages/core` publishes to `preview` (`.github/workflows/phone-update.yml`, which needs the repository secret `EXPO_TOKEN`). By hand, from `apps/mobile`: `npm run update:preview` or `npm run update:development`. Both use an Expo access token from `EXPO_TOKEN` or `~/.config/omari/expo.env`, or else the account `eas login` left signed in, which must be `manuru`. The app looks for an update when it opens and offers a restart on Home. Builds made before `expo-updates` was added cannot take updates.

   **The phone app on an emulator.** The same development build runs on a virtual phone on this machine, which needs no phone in the hand and can be driven from a terminal: `scripts/phone.sh` starts it with no window, installs an APK, opens the app on this machine's bundler, takes a picture of the screen, lists what is on it and presses things by their label. It wants the Android SDK and a JDK under `~/Android` (the emulator, `platform-tools` and one `system-images;android-34;google_apis;x86_64`, with a virtual device named `omari`). Run `bash scripts/phone.sh` for its commands.

3. Open Omari Dev. If it does not find the bundler, choose Enter URL manually and give `http://<machine LAN IP>:8081`.

4. Create an account: the app opens on Welcome. Choose Create account, give a Ghana number (any will do locally, nothing is texted), and read the six-digit code from the API's terminal, on the line `[sms to +233...]`. Choose a password. Closing and reopening the app keeps you signed in. Signing in again on the same phone asks for no code, and a second phone is asked for one. An `apps/api/.env` made before sign-in existed needs `AUTH_SECRET` and `FIELD_ENCRYPTION_KEY` from `.env.example`.

   Start your shop: after sign-up the app opens on Your shop. Give the business name, what it sells and the network of your number, agree to the terms and choose Start selling. Nothing waits on Omari: the next screens set up the phone and Home opens. Home then carries a banner counting the days left to send the verification details; Verify opens the five steps (business details, first branch, Ghana Card with a photo of each side, selfie, business documents). Answers are saved step by step. Send them, and decide from the terminal (section 2, `npm run review`): `approve` clears the banner, `more SELFIE "..."` shows the message and reopens only that step, `reject "..."` stops the business and shows the reason. To see selling stop on the due day without waiting, move it back: `psql -d omari -c "UPDATE business SET verification_due_at = now() WHERE status = 'DRAFT'"`. Installing these screens needs a fresh development build, because the camera packages are native.

5. Set up the phone: once the business is started the app asks for two things before the counter opens. Choose your PIN (six digits, typed twice; `111111` and `123456` are refused). Then Set up this phone: with one branch there is nothing to choose, so name the phone and continue. The owner's own phone works at once, and Home opens. Closing and reopening the app now asks for the PIN first.

6. Sell: run `npm run seed -w @omari/api`, then pull down on Home so the phone fetches the product. Home shows the shop's name. Open Sell, tap Milo 400g twice, take cash. Sales shows the sale as Recorded, and the server has it within a moment. Then turn on airplane mode, sell again (the sale shows Waiting to sync and Home counts it), turn airplane mode off: it syncs by itself.

   Staff and a second phone: on Home open Staff, Invite someone, and give a second Ghana number as a Cashier. On a second phone (or after signing out), create an account with that number: the start screen shows the invitation. Join and choose a PIN: that phone's counter opens at once, and its sales are the cashier's. Five wrong PINs lock the phone until its person confirms a texted code (Forgot your PIN?) and chooses a new one. The owner removes a phone on the web, under Phones, and it stops at its next sync. Handing the business to someone else is asked for through Support; Omari confirms it with `npm run review -w @omari/api -- transfer`.

7. Mobile money by QR: start the web app too (section 3) and keep the phone online. Add `MEMORY_PROVIDER_SECRET` and `MEMORY_PROVIDER_CONFIRM_MS` to `apps/api/.env` from `.env.example` if they are missing, and restart the API. Open Sell, tap a product, choose Mobile money by QR. Scan the code with a second phone on the same Wi-Fi: the payment page names the shop and the amount. Enter any Ghana number and a network, and pay. The test provider approves after four seconds: the page turns to Paid, and the cashier's phone shows the green Paid screen. Nobody is charged: no real provider is connected.

   The number scripts the test provider: one ending `00` declines, `01` is refused at once, `02` never answers (the page keeps checking and offers no second charge). Without a second phone, open `http://localhost:3000/pay/<token>` in a browser; the token is in the `sale` table's `pay_token` column.

   To pay by USSD with no gateway, dial from the command line while the API runs: `npm run ussd -w @omari/api -- 0241234567 MTN`. It shows each screen and sends what you type (the shop code is the business's merchant code; the sale code is on the phone's waiting screen). The prompt is sent by the worker a few seconds after the session ends (`npm run start:worker -w @omari/api`). Set `USSD_DIAL_CODE` in `apps/api/.env` to see the dial instructions on the phone and the sticker.

To see the update gate: set `MIN_APP_VERSION=9.0.0` in `apps/api/.env`, restart the API, pull down on Home. The banner appears and stays through airplane mode. Sell then explains that mobile money needs an update, and cash still works. Set it back to `0.0.0` and pull again to clear it.

Tests cover `src/lib` only, on Node's SQLite. Screens and native modules are walked on the phone.

## 5. Checks

```bash
npm run gate        # format and lint on files changed since the upstream, typecheck, layer rules, affected tests
npm run coverage    # every test, with the share of the code they run and its floors
npm run gate:all    # everything, then records a pass for the exact tree under ~/.cache/omari/green/
npm test            # every test suite; the API's runs against TEST_* in apps/api/.env
```

A release looks up the record by the commit's tree: `ls ~/.cache/omari/green/$(git rev-parse HEAD^{tree})`.

## Workspaces

| Path            | Package         | What it is                                                                                                                   |
| --------------- | --------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `packages/core` | `@omari/core`   | Money, quantity, error codes, base Zod schemas, code generators. Pure TypeScript: runs in Node and under Hermes on the phone |
| `apps/api`      | `@omari/api`    | Express API and BullMQ worker, Prisma schema and migrations                                                                  |
| `apps/mobile`   | `@omari/mobile` | Expo app for merchants: encrypted local store, API client, update gate, kit                                                  |
| `apps/web`      | `@omari/web`    | Next.js web: owner web, operator console, payment page, landing and legal pages, on the kit from Docavra                     |
