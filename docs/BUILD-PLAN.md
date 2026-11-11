# Build Plan: Omari

Companion to `SYSTEM-DESIGN.md` v0.1. That document says what the system is. This one says what to build, in what order, and what "finished" means for each item.

| Field | Value |
|---|---|
| Version | 0.1 |
| Phases | 0 to 9 reach the first pilot. 10 to 12 follow the source plan's bank stages. Tracks are after the pilot |
| Ordering rule | A phase may not start until the previous phase's exit criteria pass. Within a phase, work packages are ordered by dependency |
| Sessions | Each numbered work package, or a small group of them, is one working session. Push at the end of a milestone, update the handoff memory, and start fresh |
| Status marker | `[ ]` not started, `[~]` in progress, `[x]` done and exit criteria met |
| Where it runs | Everything is built and tested locally (local Postgres, Redis, API, web, and phones on the local network) until the owner calls for deployment (10 Nov 2026). Hosting, staging, store and monitoring-account work is collected in 9.0 and blocks no earlier phase |
| Owner labels | **(client)** the client acts, **(owner)** the technical owner acts. Unlabelled items are build work |

---

## Definition of done

This applies to **every** item in this plan. An item is not done until all of it is true.

1. **Validated.** Zod schema at the HTTP boundary rejecting unknown keys, and a domain-level check for meaning, not just shape.
2. **Authorised.** An explicit `authorize(actor, permission, resource)` call in the use case. Permission constant declared and seeded. Branch scope and business status evaluated.
3. **Tenant safe.** Table has `business_id`, composite keys and a forced RLS policy. Use case runs in a scoped transaction. The schema-scanning guard passes.
4. **Audited.** Writes produce an audit entry in the same transaction, with before and after. Sensitive reads are audited.
5. **Transactional.** One transaction per use case. Domain events go to the outbox in it. No external call inside it.
6. **Idempotent** where it touches money, stock or a sync operation.
7. **Concurrency safe.** Version check on the aggregate root, or the row lock the design names, in the design's lock order.
8. **Errored properly.** Stable code from the catalogue in `packages/core`, mapped to a plain message on web and phone.
9. **Tested.** Failing test first. Domain unit tests, an endpoint test including unauthorised and forbidden cases, and whatever the phase names. Money, permissions, tenant isolation, state transitions and idempotency need negative-path tests.
10. **Indexed.** Every query behind a list has a covering index, led by `business_id`.
11. **Paginated.** No unbounded list. Maximum page size 100, or 500 on sync pull.
12. **Documented.** OpenAPI generated. `packages/core` contracts updated. `RUNNING.md` updated if running or testing changed.
13. **Usable.** Loading, empty, error and forbidden states. On phone, also an offline state that says what still works. Works at 344 px on web, and at the smallest supported phone. Longest realistic names and largest amounts do not break layout.
14. **Walked.** On web, in the browser at 1440, 1024, 768, 390 and 344. On mobile, on the real phone set (design 14.2), including airplane mode where the feature works offline.

**Non-negotiables that apply everywhere:** money is `BIGINT` pesewas, quantity is `BIGINT` thousandths, strings on the wire, never floats. Timestamps are `timestamptz`, business dates come through `Africa/Accra`. No Prisma import in the domain layer. No business logic in a route handler. Sale, tax and quantity rules live in `packages/core`, once. No emoji or em dashes in code, UI or docs. No comment that explains provenance.

---

# Phase 0: Partner validation and walking skeleton

**Goal:** prove the money route before anything depends on it, and prove one thin path from the phone through the server to the customer's page and back.

**Source gate:** "Obtain sandbox access and document supported end-to-end payment flows before committing to integrations."

### 0.1 Commercial and legal **(client, owner)**
- [x] Reuse of Docavra modules: owner has it in hand (9 Nov 2026)
- [x] Bank of Ghana: no licence needed for this model (9 Nov 2026)
- [ ] Lawyer answers the rest of design 1.8 enough to proceed: data protection registration, controller split, hosting location, consent wording **(client)**
- [x] Provider: Paystack (9 Nov 2026). Whether it passes 8.2 is OPEN-2, proved in 0.2
- [ ] Domain purchased (OPEN-6) **(client)**
- [ ] Apple Developer and Google Play access granted to the owner **(client)**
- [ ] OMARI sender ID application submitted to the SMS providers **(client)**

### 0.2 Provider proof **(owner, with the client's sandbox keys)**
- [ ] Read the provider's live documentation first (design 8.3 notes it could not be opened during planning)
- [ ] Throwaway script outside the app: create subaccounts for two test wallets, charge with a split and platform fee, capture each webhook payload and status response
- [ ] Prove `percentage_charge`, `transaction_charge` and `bearer` semantics, and record the net amounts
- [ ] Prove refund behaviour on a split, if the sandbox allows
- [ ] Inspect settlement reporting and how it maps to transactions
- [ ] USSD gateway chosen. Prove the shared-code flow, and whether the session must close before a MoMo prompt appears, on all three networks
- [ ] Answers to design 8.2 items 1 to 23 written into the design, with sanitised payloads saved as test fixtures
- [ ] **Decision point:** if items 1, 8 or 12 fail, stop and take it to the owner. D3 is decided on these answers

### 0.3 Repository foundation
- [~] `omari/` npm workspaces on Node 24: `apps/api`, `apps/web`, `apps/mobile`, `packages/core`. Root and `packages/core` done; each app is created by its own package (0.5 to 0.7)
- [~] Current stable versions checked for Expo, React Native, Next.js and Prisma, and their docs read, rather than assuming what Docavra and Laafia pinned. Checked 9 Nov 2026: Expo 58.0, React Native 0.88, Next.js 16.4, Prisma 7.10 (npm's `latest` tag points at 8.0 RC; stay on 7 until 8 is stable). TypeScript 6.0, because typescript-eslint supports below 6.1 and not TypeScript 7. Docs are read at the package that uses each
- [x] TypeScript, ESLint, Prettier, commitlint, husky, dependency-cruiser rule for layers. The rule keeps `packages/core` free of Node built-ins, app code and every npm package but Zod; the API's layer rules arrive with 0.5
- [x] `npm run gate`: affected lint, typecheck, tests. `npm run gate:all`: everything, with a recorded pass
- [x] `RUNNING.md` started, in Laafia's format

### 0.4 `packages/core`
- [x] `Money` and `Quantity` with property tests. No float paths. Price times quantity rounds half away from zero, so a negated line gives the negated amount
- [x] Error code catalogue
- [x] Zod base schemas: ids, phone, money string, quantity string
- [ ] Verified to run under Hermes on a real phone, not only Node: open Phone checks in the development build (RUNNING.md 4) **(owner walks)**. The Android bundle compiles to Hermes bytecode, and Expo's Babel leaves BigInt `**` alone (10 Nov 2026)
- [x] Merchant code (Luhn), sale code and token generators

### 0.5 API foundation
- [x] Express 5, `pino`, request ids, error envelope, health and readiness, graceful shutdown, Sentry
- [x] Prisma with `@prisma/adapter-pg`. Roles `omari_owner` (migrations), `omari_app`, `omari_ops`
- [x] `withTenant` helper: transaction plus `set_config('app.business_id', ..., true)`
- [x] 30-second statement and transaction timeouts on `omari_app`. `transaction_timeout` needs PostgreSQL 17 or newer
- [x] Guard test: every table with `business_id` has forced RLS and composite foreign keys. The check that no Prisma call runs outside a scoped transaction in tenant modules comes with the first tenant module (Phase 1)
- [x] Outbox, relay, BullMQ, schedule writer, dead-letter alerting. `omari_app` may only insert outbox rows; the relay runs as `omari_ops`
- [x] Audit module. `omari_app` has no `UPDATE` or `DELETE` on `audit_event`
- [x] Idempotency middleware
- [x] Docker image built and run locally, migrations run from it. Deploying it is in 9.0

### 0.6 Web foundation
- [x] Next.js, RTK Query, Tailwind, the kit copied and cleaned of Docavra identifiers. Next.js 16.4, React 19.3, Tailwind 4.3, Base UI 1.9. Tokens from UI-SPEC 3.1 with a derived dark theme, every text pair at AA. API errors map to the core catalogue's messages (`src/lib/api-error.ts`). Kit reference at `/app/kit` (UI-SPEC item 2), error set (item 4), payment link not found (item 5). Walked at 1440, 1024, 768, 390 and 344, light and dark (10 Nov 2026)
- [x] Route groups `(owner)`, `(console)`, `(pay)`, `(legal)` with separate root layouts, under `/app`, `/console`, `/pay` and `/`. Per-request CSP nonce in `src/proxy.ts`

### 0.7 Mobile foundation
- [x] Expo 58 app with Expo Router, SQLCipher through `expo-sqlite`, migrations by `PRAGMA user_version`, a random 256-bit key in SecureStore, `allowBackup: false`. The app refuses to open a store that is not encrypted
- [x] EAS profiles `development`, `preview`, `production` in `eas.json`, each with its own app identifier. Builds are made locally for now
- [ ] Development build installed on low-end Android and mid-range Samsung from a local build, and Phone checks all passed **(owner walks)**. The iPhone build needs the Apple account and is in 9.0
- [x] Vitest on `src/lib` with the Node SQLite shim
- [x] App version gate from the API: `GET /v1/app-config` reports `MIN_APP_VERSION`, the phone remembers it so the gate holds offline, and the comparison lives in `packages/core`. Every call carries `X-App-Version`; refusing digital sales on it arrives with digital sales (0.8)
- [x] App kit (UI-SPEC item 1) for the foundation set: screen, buttons, field, banner, status badges, money line, card, row, empty, loading, toast, confirmation sheet. Counter components (number pad, product row, basket footer, scanner, stepper, tab bar) arrive with their screens. Update required (item 3) as a banner and a screen

### 0.8 Walking skeleton
- [~] A seeded business and product. The phone records a cash sale in SQLite, queues it, pushes it. The server applies it in a tenant-scoped transaction and writes a movement. Built and tested (10 Nov 2026): `npm run seed -w @omari/api`; `POST /v1/sync/push` and `GET /v1/sync/pull` behind a device token; the sale contract in `packages/core`; on the phone a Sell screen, a Sales list, a local queue and sync on foreground, on reconnect, after each sale and every five minutes. `phone.e2e.test.ts` runs the phone's own code against the API over HTTP. The seed hands the phone its token until activation exists (1.3); staff and permissions on an operation arrive with Phase 1. Open: the walk on a real phone **(owner walks)**
- [~] The same in airplane mode: queues, then pushes on reconnect. Covered by the same end-to-end test (two sales offline, then one sync, each recorded once). Open: the walk on a real phone **(owner walks)**
- [~] The phone creates a digital sale. Its QR opens the local payment page, the memory provider confirms by a signed event, and the phone shows Paid. Built and tested (10 Nov 2026): `POST /v1/sales/digital` (refused below the minimum app version), the payment page at `/pay/<token>` as a plain form with a meta refresh, `payment_attempt` with one live attempt per tender (INV-6), `provider_event` stored before it is acted on, the webhook with an HMAC on the raw body, and completion that deducts stock once under duplicate and concurrent events (INV-5). A wrong amount (INV-12) or money after expiry (INV-13) leaves the sale uncompleted and marks the event. On the phone: Mobile money by QR on Sell, the QR, Checking, Paid, Failed and Expired states, polling every two seconds. The page was walked in a browser at five widths; `payments/phone.e2e.test.ts` runs the phone's code through the whole path. Left for Phase 4, each marked `ponytail:` in the code: stock reservation and the expiry sweep (4.4), the event queue, status queries and the exception queue (4.3), the provider port and scripted scenarios (4.2), rate limits, opt-in, receipt and the 100 KB budget (4.5), brightness, sound and push (4.4). Open: the walk on a real phone **(owner walks)**

**Exit criteria:** provider answers are written and the decision point passed. Legal go-ahead for the model is recorded. The walking skeleton works on the Android phones against the local API. Secrets stay out of the repository.

---

# Phase 1: Identity, onboarding, staff, devices, console

**Goal:** a real business can sign up, be reviewed and approved, add staff and activate phones. Nobody can do anything before approval.

**Source gate:** "Separate development, staging and production; use managed secrets and automated deployments; verify business-data isolation."

### 1.1 Person and sessions
- [x] `person`, credentials, OTP challenges, rate limits per number, device and IP. Codes are six digits, hashed, single use, five minutes, five tries; sends are limited to 5 an hour per number, 10 per phone or browser and 30 per address, with a one-minute resend timer. Wrong passwords pause a number after 5 in 15 minutes and an address after 30. The limits are constants in `identity/domain/policy.ts` until the settings screen (1.4) makes them data. `login_attempt` and old codes are swept hourly to Appendix B. SMS has no provider until 6.4: locally the API prints each message to its terminal
- [~] Phone sign-up with OTP and password (argon2). Built and tested (10 Nov 2026): argon2id from Node's own `crypto` at 19 MiB, 2 passes; `POST /v1/auth/otp`, `/auth/otp/check`, `/auth/sign-up`, `/auth/sign-in`, `/auth/password-reset`. The answer never shows whether a number has an account. On the phone: Welcome, phone number, code, password, sign in and reset password (UI-SPEC 4.1 items 6 to 11), gated on being signed in; `identity/phone.e2e.test.ts` runs the phone's session code against the API. Choose business and Waiting for approval (items 12, 13) arrive with memberships and devices (1.3). Open: the walk on a real phone **(owner walks)**
- [x] Device activation, access and rotating refresh tokens, reuse detection. A 15-minute access token and a refresh token rotated at each use, per install. The token just replaced works for one minute, so a phone that lost the answer can ask again; any older token revokes the session and makes the phone return a code at its next sign-in. A phone new to the person must return a code. Tying a session to a registered device of a business is 1.3
- [x] Web sessions, cookie, CSRF, new-browser OTP. An httpOnly, SameSite=Lax, host-only session cookie backed by `web_session`, a derived CSRF token demanded on every cookie request that changes something, and a browser cookie that marks a browser the person has used. Sign in (UI-SPEC item 38) at `/app/sign-in`, with `/app` behind it; walked at 1440, 1024, 768, 390 and 344 (10 Nov 2026)
- [x] Step-up OTP helper: `requireStepUp` after `requirePerson`, good for five minutes on the one session that confirmed the code
- [x] **INVARIANT:** realms cannot cross, by token audience. Test each direction. A console-audience token is refused by the merchant API and the reverse, and each merchant credential is refused where another is expected. The console's own sessions arrive with 1.4

### 1.2 Business and verification
- [x] `business`, `verification_case`, documents, checks, settings. Also `membership`, with the owner's row and one owner per business by partial unique index; invitations, branch scope and the rest of staff are 1.3. `business_settings` holds the offline window; settings are added with the features that read them. `POST /v1/businesses` starts a draft (one draft per person at a time), `GET /v1/me/businesses` lists a person's businesses through a second, person-scoped policy
- [~] Onboarding flow on phone: details, branch, Ghana Card, business documents, wallet, submit. Built and tested (10 Nov 2026): the application's list with what each step holds, the six step screens, photos by camera or gallery shrunk to about a quarter megabyte before upload, terms and send, and the reviewed, more-information and not-approved states (UI-SPEC 4.1 items 14 to 24). `verification/phone.e2e.test.ts` runs the phone's code through the whole path. The wallet is confirmed by a code texted to its number and lives on the application; the provider's name check and `settlement_account` are 4.1. The selfie uses the phone's own camera screen, so it has no guide frame. Help content and support contacts are the client's to supply. Terms are accepted against a draft version until 1.5 supplies the text. Open: the walk on a real phone **(owner walks)**
- [~] Private upload to R2, sniffing, size limits, scanner adapter. Files are typed by their first bytes (JPEG and PNG for photos, PDF for a certificate only), capped at 5 MB and ten uploads per kind, and kept under random names with replaced ones retained. Storage is this machine's disk behind `putPrivate` and `getPrivate`; the R2 bucket and presigned links are 9.0. The scanner port recognises only the EICAR test file until a real scanner is wired in 9.1
- [x] Field-level encryption for the Ghana Card number: AES-256-GCM under `FIELD_ENCRYPTION_KEY`, bound to the business id, versioned for key rotation, masked to its owner and absent from the audit trail
- [x] State machine per design 4.6, one test per legal and illegal transition: the table in `packages/core`, a database trigger that refuses every other move for every role, and all 64 pairs tested at both
- [x] App locked to onboarding, status, help and deletion until approved. The phone shows the application screens until a business of the person's is approved, then the counter, and remembers the last answer so an approved shop opens offline. Help and account deletion arrive with their content (above) and with 1.5
- [x] **INVARIANT (INV-15):** an unapproved business cannot create a sale or payment, through the API or sync. Tested for every status but APPROVED on sync push and on digital sale creation, and for a business suspended after a sale was made on payment start
- [x] The reviewer's decisions (start review, approve, ask for more on named steps, decline) as use cases, each with its event and audit entry. The console that calls them is 1.4; until then `npm run review -w @omari/api` decides the latest application locally

### 1.3 Staff, branches and devices
- [x] Branch management, with close rules. Owner only. A branch cannot be closed while it holds stock, has a phone registered, or is the last one open; open transfers join the rule with 5.2
- [~] Memberships with fixed roles and branch scope. Invitation by SMS. Members have a role, a standing (active, suspended, removed) and all branches or named ones. An offer is texted to a number and whoever signs in with that number may accept it; one open offer per number, seven days. A Manager manages only Cashiers and Stock keepers, and a Manager of some branches only people who work within them. Making someone a Manager needs a fresh code. A removed member's row stays, and they rejoin on it. On the phone: Staff, Invite, the member's screen and the invitation on the start screen (UI-SPEC items 28 to 31). Open: the walk on a real phone **(owner walks)**
- [~] Device registration, approval, revocation, device code. A phone is known by the hash of its install and registered to one branch with a letter-and-digit code; one live registration per install across all businesses. The Owner's phone is active at once, anyone else's waits for an Owner or Manager. Whichever active member is signed in on it acts through it: the seeded device token is gone. A revoked phone stops at its next contact. Held operations and the wipe after a final push are 3.5. On the phone: Set up this phone, Waiting for approval, Phones and the phone's screen (items 13, 34, 35). Open: the walk on a real phone **(owner walks)**
- [~] PIN set, switch staff, biometrics, offline verifier, lockout. Six digits, with the easiest refused. The server keeps a salt and SHA-256 of salt and PIN; a phone receives the verifiers of people at or below the member signed in on it and checks a PIN with no network. Five wrong PINs lock that person on that phone until their PIN is reset and chosen again. The app opens shut once it has staff, shuts after two minutes out of sight, and Switch staff shuts it on purpose. Fingerprint or face is offered once after a right PIN, per person per phone. Each sale carries who was active. On the phone: Choose your PIN, the unlock screen, Switch staff, Change my PIN (items 25 to 27). Open: the walk on a real phone, where the fingerprint path can only be tried **(owner walks)**
- [~] Ownership transfer. Exactly one owner, always. The Owner asks with a fresh code; nothing changes until an operator confirms, which demotes and promotes in one transaction under a one-owner index. The console's side is 1.4; until then `npm run review -w @omari/api -- transfer` confirms locally. On the phone: Transfer ownership (item 36)
- [x] Permission catalogue seeded from Appendix A. A route with no declared permission fails at startup. The catalogue is a table in `packages/core`, read by the server and the phone, and tested against the appendix row by row. Every route declares its access as its first handler and mounting refuses a route that does not. `authorize` checks role, branch and that the business was approved; a suspended business reads and changes nothing
- [x] Web: Choose business, Staff, Branches and Phones for the owner and manager (UI-SPEC items 39 to 42), at `/app` and `/app/b/<business>`. Each register is a table from tablet width and a row list below it, with what a role may not do left out. Promoting to Manager opens the code dialog. Tabs on routes stand in for the left rail until the pages it lists exist (Phase 2 on). Walked at 1440, 1024, 768, 390 and 344 with the longest names (10 Nov 2026)

### 1.4 Operator console
- [x] Console realm: email, password, mandatory TOTP. Its own tables, reachable only by the operator database role, and its own httpOnly, SameSite=Strict cookie. An operator chooses a password from a one-time link good for seven days, adds the secret to an authenticator at first sign-in and is shown eight recovery codes once. A code works once; five wrong tries lock the account for 15 minutes. The first operator of an environment is made by `npm run operator -w @omari/api`. Sign in and set-up at `/console/sign-in` and `/console/setup` (UI-SPEC item 44)
- [x] Operators and data-driven operator roles. A role is a name and a set of permissions from the catalogue in `packages/core`; the built-in Administrator holds all of them and cannot be changed or removed. Nobody changes their own role or standing, and a role in use cannot be removed. Operators and Roles screens (items 55, 56). There is no mail yet, so a new operator's link is shown once to whoever made them and passed on by hand
- [x] Verification queue: checklist, document viewer with audited views, approve, request more, reject. Oldest first with its age. The case shows every answer, the card number masked until asked for, each photo with turn and enlarge, a certificate in the browser's own PDF viewer, and a checklist whose marks are kept. Opening a document or the whole card number writes an audit entry. More information names the steps to reopen and the message the owner reads; declining needs a reason (items 45 to 48). An ownership change waits on the business's page for an operator to confirm
- [x] Business list and detail, suspend and reinstate, with reasons. Search by name or merchant code, filter by status, a page at a time. The record behind the summary (staff, phones, branches, wallet) opens only against a typed reason (items 49, 50)
- [x] Platform settings screen. Audit browser. The limits of 1.1 and the invitation's days are data: each has a default and a range it cannot leave, takes effect within half a minute, and its change is audited with before and after. The audit browser filters by business, by who acted and by the start of an action's name (items 53, 57). Feature flags (item 54) wait for the first flag, in Phase 4; Legal versions (item 58) is 1.5
- [x] `withOperatorScope` with reasons on sensitive reads. Every console use case runs through it: it checks the role's permission, and a read of a business's private record is refused without a reason and audited with it
- [x] Walked in a browser at 1440, 1024, 768, 390 and 344 with the longest names (10 Nov 2026). The sections sit in a bar that wraps, in place of the left rail, until there are enough of them to need one

### 1.5 Account closure and legal pages
- [~] Close a business and delete an account from the app, retaining records under Appendix B. Built and tested (10 Nov 2026). The Owner closes an approved business, or withdraws an application before a decision (design 4.6 widened for this), with a fresh code: every phone loses its registration, open offers and a waiting owner change end, and nothing is deleted. A suspended or declined business cannot be closed by its owner. Deleting an account ends every session and the password, takes the person out of the businesses they work for and withdraws the applications they own, in one transaction; the row and its number stay on the records, marked deleted, and the number can sign up again as a new account. The owner of an open business closes it or hands it on first. On the phone: Close or delete (UI-SPEC item 37), from the application and from Home. Money in flight will hold a closure open once settlement exists (4.x); erasing a deleted person who left no business record belongs with the retention jobs (9.1). Open: the walk on a real phone **(owner walks)**
- [~] Terms and privacy pages from lawyer-supplied text, versioned, with acceptance recorded. The mechanism is built (10 Nov 2026): an operator with the new `legal.publish` permission publishes a named version of the terms or the privacy notice in the console (Legal, item 58), which is in force at once and never edited; `/terms` and `/privacy` show the version in force (items 60, 61) and the payment page links to the notice. An application must accept the terms in force by name, so no business can apply before terms are published; the phone shows both texts before sending. The console counts the businesses that accepted each version. Walked at 1440, 1024, 768, 390 and 344, except the payment page's one new link, which a component test covers. Open: the lawyer's texts **(client supplies)**; until then `npm run legal -w @omari/api` publishes a marked placeholder on a development machine. Asking businesses already approved to accept a newer version is not built

### 1.6 Merchant's own audit
- [x] Owner sees their business's audit trail, including operator reads. A new Owner-only permission, `audit.view`, opens `GET /v1/businesses/<id>/audit`: the business's own entries, newest first, 50 at a time, narrowed by who acted and by the start of an action's name. Staff are named as the business knows them. An entry made by Omari says what was done and when: the operator's name and id, the reason they typed and their notes stay with Omari, and of what they changed only the status is shown. On the web: Audit trail (UI-SPEC item 43) at `/app/b/<business>/audit`, in plain words with before and after; walked at 1440, 1024, 768, 390 and 344 (10 Nov 2026). Filtering by date waits until a trail is long enough to need it

**Exit criteria:** a new owner signs up on a phone, is approved in the console, adds a cashier who activates a second phone, and switches staff by PIN. Business A cannot reach Business B by any route, proven by the guard and API tests. A revoked device stops working. Every illegal verification transition is refused.

---

# Phase 2: Catalogue and stock core

**Goal:** a merchant's products and stock are in Omari and on the phone, and every stock change can explain itself.

### 2.1 Catalogue
- [x] `product`, `variant`, `selling_unit`, prices with history, branch override, categories. A product has variants; each variant has a base unit and the units it is sold in, each with a factor in thousandths of the base unit, a price and an optional barcode. A change replaces the product from the version it was read at and loses to a change made since. Every price a unit has had is in `selling_unit_price` (append-only), a branch's own price in `branch_price_override`. Categories keep the business's own order. The one price a variant had in the walking skeleton moved onto a unit of one piece, and the phone is sent the smallest unit's price until sync carries units (2.4)
- [x] Kinds `STOCKED`, `UNTRACKED` now, `RECIPE` arrives in 5.4. Do not build recipe logic here. The API refuses any other kind
- [x] Barcodes per selling unit, unique per business: among active units, by a partial unique index, with a refusal that names the product already holding it. A product may move its own barcode between its units in one change
- [~] Product images: upload, resize with `sharp`, public prefix, off on mobile data by default. A picture is read by what its bytes are, scanned, turned upright, shrunk to 640 pixels and kept as WebP under a random public address served by the API; the public R2 prefix is 9.0. The phone's setting to skip pictures on mobile data belongs with the phone's own catalogue (2.4)
- [x] Archive, never delete, once referenced. Nothing in the catalogue is deleted at all: a product is archived and brought back, and a variant or unit a change leaves out is archived. An archived product keeps its barcodes
- [~] Add and edit on phone and web. Web: Products, Product record, Product form and Categories (UI-SPEC items 77 to 80) at `/app/b/<business>/products`, walked at 1440, 1024, 768, 390 and 344 with the longest names (10 Nov 2026); categories reorder with Move up and Move down in place of dragging. Phone: Products, Product record and one form for the product, its variants and what each is sold as (items 63 to 67), online, with the form's rules shared with the web in `packages/core`; `catalogue/phone.e2e.test.ts` runs the phone's code against the API. The scan button and category filter on the phone come with the scanner and the phone's own catalogue (2.2, 2.4); stock per branch and cost on the record come with 2.3. Open: the walk on a real phone **(owner walks)**

### 2.2 Import
- [x] CSV template, preview with row-level errors, then commit, on web. Each row is one way a thing is sold; rows with the same name are one product, and rows with the same name and variant are units of that variant. Only the name and the price are needed. The preview says what will be added, what is already there and every row that cannot be used with its line, and writes nothing; a product with a problem on any row is left out whole. The import creates the rest in one transaction and sending the same sheet again creates nothing twice. Up to 5,000 rows and 2 MB a file; 2,000 products import in a few seconds. On the web: Import (UI-SPEC items 81 to 83) at `/app/b/<business>/products/import`, with the problems as a sheet to download; walked at 1440, 1024, 768, 390 and 344 (10 Nov 2026)
- [x] Opening stock through import, writing `OPENING` movements. One movement and one position a variant at the chosen branch, with its cost where the sheet gives one. Cost is kept in thousandths of a pesewa a base unit (`Cost` in `packages/core`), so an average keeps its fractions; `stock_movement.unit_cost` and `stock_position.average_cost` arrive here and the moving average on later receipts is 2.3
- [~] Guided first-products flow in the app, with barcode scan through `expo-camera`. Home shows "Add what you sell" while the phone holds nothing to sell: scan a barcode, type it in, or import on the web. The scanner (items 68, 69) opens the product a barcode is on, and for a new barcode offers to add a product with it or to put it on one already there; it has a light, shows the last scan, takes a typed code, and says what to do when the camera is refused. The scan sound, its mute setting and a buzz on each scan join when the counter scans to sell (3.1). Open: the walk on a real phone, where the camera can only be tried **(owner walks)**

### 2.3 Stock ledger
- [~] `stock_position`, `stock_movement`, `stock_receipt`, `stock_adjustment`, `stock_exception`. All there, with receipt lines keeping the quantity and average cost each left behind. An exception is raised when a movement takes a position below zero and when the nightly check finds a mismatch; a screen to work them comes with stale and held stock (3.5). `stock_reservation` is 3.2 and `stock_batch_position` is 5.1
- [x] Movements append-only, with no `UPDATE` or `DELETE` grant, and the unique source key. Receipts, their lines and adjustments are written once too. Every movement goes through one function, `moveStock`, which locks the position, writes the movement and changes the position in the same transaction; sales use it as well
- [x] Moving weighted average, including from zero and negative positions. Unknown cost. In `packages/core`, in thousandths of a pesewa a base unit: from nothing, less than nothing or no average, the average is the cost of what arrived; stock with no known cost leaves it alone; stock going out never moves it
- [~] Receipts on phone and web. Adjustments with reasons, Manager only. A receipt counts each line the way it came (3 cartons) and the server turns it into base units and cost a base unit; it answers with each line's new quantity and average cost. An adjustment is a signed change with a reason from the set, and a note for "another reason". Both carry an id made by the phone or browser and are kept once however often they are sent. Cost, average cost and value are sent only to roles that may see cost. Web: Stock, Movements, Receipts and the adjustment dialog (UI-SPEC items 84 to 87) at `/app/b/<business>/stock`, walked at 1440, 1024, 768, 390 and 344 (10 Nov 2026). Phone: Stock, the item, Receive stock with its confirmation, Adjust stock and Low stock (items 70 to 75), online, for the branch the phone is registered to; `stock/phone.e2e.test.ts` runs the phone's code against the API. Receiving and adjusting offline join the sync of stock operations (3.4), and adding a receipt line by scanning joins the counter's scanner (3.1). Open: the walk on a real phone **(owner walks)**
- [~] Low-stock thresholds and notification. A reorder level per item per branch; the stock lists mark and filter what is low, and falling to the level appends a `stock.below_threshold` event once. Telling people about it (push, SMS) is 7.1
- [x] Stock detail: position and full movement history, each linking to its source. On the web a receipt's movement opens the receipt
- [x] **INVARIANT (INV-4):** `on_hand` equals the sum of movements. Property test over random sequences. Nightly check job. The property test runs 1,000 random sequences of stock in and out through `moveStock` against the database and compares on hand, the sum of movements, the average cost and the exceptions raised with a model that uses no database. The `ledger-check` job compares every position with its movements once a day, raises a mismatch once and alerts, and corrects nothing

### 2.4 Sync pull
- [x] `GET /v1/sync/pull`: cursor, 5-minute overlap, pages, tombstones, resumable first sync. With no cursor a phone is sent everything it sells, 500 rows a page, in the order it needs them (categories, products, variants, units, stock); the cursor it passes back names the last row sent, by the database's own microsecond stamp and id, so a pull cut short carries on from the last page kept. After a whole pass, each new pass starts five minutes before the last one began, and rows are upserts, so a row committed a little out of order is read again and never missed. A removed category is kept as a row marked deleted and sent as a tombstone; products, variants and units are never deleted, only archived, and arrive as archived. A unit's price is the phone's own branch's. A cursor the server did not make is refused and the phone starts over
- [x] Role filtering: no cost fields in a Cashier's payload. Test it by inspecting the response body. What is sent follows the member signed in on the phone: average cost goes only to a role that may see cost. A cursor made for a role that saw otherwise starts the phone over, and the phone then clears the cost it held. `sync/routes.test.ts` reads the Cashier's body for any mention of cost, and `staff/phone.e2e.test.ts` reads every table of a Cashier's phone
- [x] Phone repositories, upserts, background-free triggers (foreground, reconnect, interval). The phone keeps categories, products, variants and units in its own tables (a new local migration; what it held before stays sellable until the first pull), keeps each page with its cursor in one transaction, and works out the name, price and stock the counter reads. The counter still sells one price a variant, the smallest unit's, until it sells by unit (3.1). The triggers are the walking skeleton's. Home says what the first sync is doing and that it uses little data (UI-SPEC item 76)
- [x] Search on phone, barcode lookup under 1 second on the low-end device. `searchLocal` finds by words in any order and `findBarcode` is one indexed read: among 2,000 products on Node's SQLite a lookup takes well under 20 ms, tested. The scanner asks the phone first and the server only for a barcode it does not hold. The time on a real low-end phone is part of the phone walk **(owner walks)**
- [x] Device heartbeat. At each pull the phone says how many operations it still holds, since when, and the app it runs; they are kept on the device's row with when it was last seen. A stale-devices list reads them in 3.5

**Exit criteria:** an owner imports 2,000 products and first sync completes under the design's size and time limits on the low-end phone. Stock receipts change position and average cost correctly. A property test passes over 1,000 random sequences. A Cashier's phone holds no cost data, proven by reading its SQLite file in a test.

Where the exit criteria stand (10 Nov 2026): importing 2,000 products takes a few seconds and a first sync of a 2,000-product catalogue with 4,000 units is under 5 MB, both tested; the time on the low-end phone waits for the phone walk. The other three are met by tests.

---

# Phase 3: Sales and offline

**Goal:** a cashier sells all day with or without a network, and nothing is lost or counted twice.

**Source gate, in part:** "Test simultaneous sales, reservation expiry, stock adjustments and refund handling."

### 3.1 Sale rules in `packages/core`
- [x] Line, discount, tax and total calculation, half-up per line. No tax rules yet beyond a zero default. In `sale-rules.ts`: a line is a count of a selling unit at a price less a discount in pesewas; rounding happens once, on the line, and a sale's total is the sum of its rounded lines. A whole-sale discount is shared over the lines to the pesewa by `spreadDiscount`. Tax is a field that is always nothing until 5.5. `discountNeedsApproval` says when a role's discount is over the business's limit, and `checkTenders` that the tenders pay the total exactly, mix at most one digital tender, and name a customer for credit
- [x] Unit conversion to base quantity. `toBaseQuantity` (with the stock ledger, 2.3); a line's amounts carry what leaves stock
- [x] Sale and tender state machines. The tables of design 4.6, tested pair by pair, with the evidence class each tender method can ever have (INV-9)
- [~] Property test: same inputs, same totals, under Node and on a device build. Property tests under Node over random baskets: the total is the sum of the rounded lines whatever their order, and a shared discount adds up exactly. The same sums are on the phone's Phone checks screen with their expected answers, to run on the device's own engine. Open: reading that screen on a real phone **(owner walks)**

### 3.2 Basic customers
- [~] `customer` per `(business_id, phone)`, add and search on phone, works offline. A customer is a name and a Ghana number, one a number in a business, under an id the phone makes. Adding one saves it on the phone and queues a `customer.upsert` operation in the same local transaction; search by part of a name or of a number reads the phone's own store. When the business already has that number under another id, the server keeps the new id as an alias of the customer already there (`customer_alias`, brought forward from 3.5), tells the phone, and the phone takes the customer's id; a retry hears the same answer, and two phones adding the same number at the same moment still make one customer. Customers are pulled to phones whose signed-in member may see them (not a Stock keeper), and a change of role starts the phone over without them. Online: `GET` and `POST /v1/businesses/<id>/customers`. On the phone: Customers, under Manage. `customers/phone.e2e.test.ts` runs two phones against the API. Open: the walk on a real phone **(owner walks)**
- [x] Just enough for credit tenders. Depth arrives in Phase 6. No notes, consent, balance or web screen yet: a customer exists so a credit tender can name one (3.3, 3.4)

### 3.3 Sale screen
- [~] Basket: search, barcode, recent items, quantity, selling unit, discount within limit. Draft survives an app kill. On the phone's Sell screen: what sold lately on top, then everything by name, a few letters or a barcode (typed, from a scanner that types, or the camera on Scan to sell) away. A tap adds one; the basket line opens for how many, Sold as and a discount, and the basket takes a customer and a discount on the whole sale, shared over the lines by `spreadDiscount`. The sale being made is kept in the phone's store after every change (`counter.ts`, `sale_draft`), so closing the app loses nothing. Stock on screen is the server's figure less what this phone sold and has not synced. Open: the walk on a real phone **(owner walks)**
- [~] Amount-only sale. Quick sale: an amount and what it was for, with no items; it moves no stock and is recorded as `AMOUNT_ONLY`. Offered while the basket is empty. Open: the phone walk **(owner walks)**
- [~] Tenders: `CASH`, `CREDIT` (customer required), `EXTERNAL`, and mixing them. Digital tenders are present behind a flag and arrive in Phase 4. On Payment one press takes all that is due; a smaller amount typed first takes part and asks for the rest, so the three mix in any order, up to five payments. Cash typed above what is due shows the change on Sale complete. Mobile money by QR stays on the screen and explains itself offline; until 4.2 it takes only a plain basket (whole base units at their own price, no discount, customer or part payment) through the Phase 0 path. Open: the phone walk **(owner walks)**
- [~] Manager PIN override online, flagged override offline. `POST /v1/sales/overrides` takes a PIN typed on the seller's phone: any active manager or owner of the branch whose PIN it is approves, for that seller, for ten minutes (`sale_override`); wrong PINs are audited and five in fifteen minutes lock the phone out of trying. Online, a discount over the seller's limit cannot be charged until approved; offline the sale goes through and the server flags it `DISCOUNT_UNAPPROVED`. The business's limit (`discount_limit_bp`, 5% until settings can change it) travels with each pull. Open: the phone walk **(owner walks)**
- [~] Sale complete screen, share a receipt link (SMS comes in Phase 6). The phone makes the receipt's token itself, so the link is shared from Sale complete at once through the phone's own share sheet; it opens once the sale has synced. `/r/<token>` on the web is the receipt: the shop, the lines and how it was paid, nothing of who bought. Walked in a browser at five widths. Open: the phone walk **(owner walks)**

### 3.4 Completion on the server
- [x] `sale`, `sale_line`, `sale_tender`, `credit_entry`, `receipt`. Migration `20261110001500_full_sales`, with `sale_override`, `customer.balance` and database checks that a line's total is its price times count less its discount and that a credit tender names a customer
- [x] Completion use case: locks in the design's order, movements, cost snapshot, credit charge, outbox, audit. `completeSale` takes the version 2 sale record (`packages/core/src/sale-record.ts`); a version 1 record from a phone that has not updated is read as version 2 by `upgradeSaleRecord`. Stock moves through `moveStock` in variant order, each line keeps the average cost at that moment, credit writes a `CHARGE` and raises the customer's balance, and a sale is flagged for a clock ahead, stock below zero or a discount nobody approved
- [x] **INVARIANT (INV-3):** a completed sale's money cannot change. Test by attempting it through SQL as `omari_app`. In `complete-sale.test.ts`
- [x] **INVARIANT (INV-9):** cash, credit and external can never be `PROVIDER_VERIFIED`. Check constraint test. In `complete-sale.test.ts`
- [~] Sales list and detail on phone and web. Daily summary. API: `GET /v1/businesses/<id>/sales` (by day, branch, way of paying, or only those to look at), `/sales/summary` and `/sales/<saleId>`; a seller reads their own sales, a manager the branch's, and cost shows only to roles that may see it. Web: Sales, with the day's figures above the register, and the sale record; walked at five widths. Phone: Sales lists what this phone sold, today first with the day's total and a seller filter, and each sale opens whole from the phone's own store. Decided: the phone shows its own sales only, and the per-staff split of a day and a staff filter on the web join with reports (7.3). Open: the phone walk **(owner walks)**

### 3.5 Sync push
- [x] Local queue: `op_id`, `seq`, schema version, staff id, `occurred_at`. The phone's `ops` table; whoever was active is inside each sale's payload
- [x] `POST /v1/sync/push`: per-operation transaction and status, in `seq` order
- [x] `sync_op` records, `DUPLICATE` on replay returning the original result. `sync/offline.e2e.test.ts` loses the answer to every first push and each sale still lands once
- [~] `HELD` for revoked devices and suspended staff or businesses, with a review screen. Push alone admits a revoked phone, a member since suspended and a suspended business (`admitPush`): nothing is applied, and each operation is kept as `HELD` with what the phone sent (migration `20261110001600_held_operations`). A sale made under a suspended colleague's PIN on a good phone is held the same way, and so is an operation of a kind or version the server does not know (`OPERATION_UNKNOWN`): never dropped. A manager accepts, which applies it exactly as sent, at its own time, under who made it, or rejects with the reason; each decision is made once, audited, and guarded by a trigger so an applied operation never changes. Reviewing uses `sale.approve_override`. A revoked phone that has handed over all it held wipes its store, keeping only its sale counter (S21). Web: Needs attention, under Sales; walked at five widths. Open: a suspended business's own held operations wait until it is restored, since nothing can be changed while suspended; an operator review screen is not built
- [~] Needs attention list on phone and web for `REJECTED` and `HELD`. Rejected operations keep what was sent and stay on the web list until someone marks them seen. `GET` and `POST /v1/businesses/<id>/sync/attention`. On the phone: Sync, from Home, with what waits and since when, the last sync, Sync now, and each held or rejected sale with what to do. Open: the phone walk **(owner walks)**
- [x] Clock drift rules per design 6.7. A sale dated more than 10 minutes ahead is flagged `CLOCK_AHEAD`, one dated further back than the offline window `CLOCK_BEHIND`; both keep the phone's time and are reported on the day the server heard of them
- [x] Negative stock accepted on sync, flagged `NEGATIVE_ON_SYNC`. Built with the ledger (2.3) under the name `NEGATIVE_STOCK`: the stock exception and the sale's flag. S9 runs in `offline.e2e.test.ts`
- [x] Customer de-duplication with `customer_alias`. Built with 3.2. Sales naming a merged id resolve through `resolveCustomer` once sales name customers (3.4)
- [x] Operation upgrade function per schema version, with a test using a frozen v1 payload. `upgradeSaleRecord`; the frozen payload is in `sync/routes.test.ts`
- [~] Sign-out refused with a non-empty queue. Daily reminder after 24 hours unsynced. Sign out syncs first and is refused while anything still waits. Home shows a standing warning once the oldest waiting sale is a day old. Decided: an in-app warning, not a system notification, until the app sends notifications (Phase 6). Open: the phone walk **(owner walks)**
- [~] Offline window enforcement. The business's window (7 days until settings can change it) travels with each pull; past it the counter stops, `completeSale` refuses, and one sync starts it again. Everything held is kept. Open: the phone walk **(owner walks)**

### 3.6 Returns
- [x] `sale_return`, lines, restock or damaged, `refund` record with method. Migration `20261110001700_returns`. A return is new rows beside the sale, written once; the sale never changes (INV-3). What is restocked goes back through the ledger as a `RETURN` movement at what it cost when sold; what came back damaged moves no stock. A refund is cash, mobile money the shop sends, or less owed on credit, and is always `MERCHANT_REPORTED`, held by a check constraint. `POST /v1/businesses/<id>/sales/<saleId>/returns` for the web and `POST /v1/sales/<saleId>/returns` for a counter phone, as whoever is active on it; sent twice, a return is recorded once
- [x] Cannot exceed sold less returned. Window and limit per role. The use case takes the sale's lock and a trigger on `sale_return_line` holds the rule in the database, so two returns racing for the last piece make one. Each part is worth its share of what the line cost, as the difference of two rounded running totals, so every return of a line adds up to the line exactly (`returnValue` in `packages/core/src/returns.ts`). A seller returns alone within the business's window and limit (`return_window_days` 7, `return_limit` GHS 200.00 until settings can change them); past either, a manager's PIN approves it through the same override as a discount, or a manager records it
- [x] Mistake correction as a full return with a reason. Reason `MISTAKE`; a sale that was an amount alone comes back whole, once
- [x] Credit balance reduction when returning a credit sale. What the sale still has on credit comes off first (`splitRefund`), as a `RETURN` entry in the credit book; no more comes off credit than the sale put on it, and no more is handed back in money than was paid
- [~] Screens. Web: Take a return on the sale record, with returns listed under the sale and the day's figures showing what was returned; walked at five widths. Phone: Return items from a synced sale, online, with the manager's PIN asked for when the server requires it. Open: the phone walk **(owner walks)**. S12 runs with a cash original in `return-sale.test.ts`; the verified original joins with Phase 4

### 3.7 Attach details
- [~] `sale_detail_attachment`: lines must total the sale, movements at the original date, original money untouched. Migration `20261110001800_attach_details`. A completed sale recorded as an amount, with no products yet and nothing returned, takes its products once, within the business's window (`attach_window_days`, 7 until settings can change it): the lines are ordinary sale lines that must come to the sale's total exactly (`checkAttachment` in core), stock leaves through the ledger at the sale's own date at today's average cost, and the sale's row, tenders, time and number do not change, which the database's own guard on a completed sale insists on (so stock going below nothing raises the ledger's exception and does not flag the sale). `POST /v1/businesses/<id>/sales/<saleId>/details` and, for a counter phone, `POST /v1/sales/<saleId>/details`; sent twice it attaches once, and it takes the same lock as a return. Once attached, the sale is returned by line like any other. The sales list filters to those that still need details (`needsDetails=1`). Phone: Attach products from a synced quick sale, a basket that must match the amount, stating the date stock leaves. Web: the register's Needs details filter and badge, and the sale record says when products were attached and by whom; walked at five widths. S7's attach step runs in `return-sale.test.ts`; its customer-started payment joins with Phase 4. Open: the phone walk **(owner walks)**

**Exit criteria:** scenarios S1, S9, S10, S12 (with a cash original) pass as tests. Two phones at one branch sell through a 4-hour airplane-mode session with overlapping stock: nothing is lost, duplicated or silently wrong. Push is replay-safe under a test that drops each response. A frozen old-version operation is still accepted. The sync suite in design 14.3 is green.

**Where it stands (10 November 2026):** every exit criterion runs as a test and is green: S1 in `complete-sale.test.ts`, S9 and S10 and the two-phone session and the dropped responses in `sync/offline.e2e.test.ts`, S12 with a cash original in `return-sale.test.ts`, the frozen version 1 operation in `sync/routes.test.ts`. The two-phone session is the phones' own code against the real API with no network between sales; four hours of it on real phones in airplane mode is the owner's walk, with every phone screen of this phase **(owner walks)**.

---

# Phase 4: Layer One payments

**Goal:** a customer pays by QR or USSD, the cashier knows only when it is true, the money reaches the merchant's wallet, and every payment reconciles.

**Source gate:** "Test duplicate notifications, timeouts, late success, incorrect amounts and reversals. Reconcile a controlled live pilot."

### 4.1 Settlement accounts
- [x] `settlement_account`, checks, states. One `ACTIVE` by partial unique index. Migration `20261110001900_settlement_accounts`, with `settlement_account_check`; a second partial unique index allows one change in flight a business. The states and their moves are in `packages/core/src/settlement.ts` (`PENDING_CODE`, `PENDING_REVIEW`, `COOLING`, `ACTIVE`, `RETIRING`, `RETIRED`, `REJECTED`, `CANCELLED`) and a trigger holds the same table in the database. An approved business starts on the wallet it applied with: `openFirstAccount` runs in the approval's transaction and the payee is made straight after; a business approved before this migration is given its account by the migration. Without a wallet in use a business takes no digital sale (`NO_ACTIVE_SETTLEMENT_ACCOUNT`); cash still works
- [x] Wallet name check where the provider offers it, OTP to the wallet's number. `resolveWallet` on the provider, asked when the wallet's code comes back, during the application (a `WALLET_NAME` check the reviewer sees) and during a change. No answer from the provider is recorded as such and never blocks the change: a person still decides
- [~] Operator wallet review queue. `GET /v1/console/wallets`, the case with both wallets in full, what was checked and the business's history of changes, and the decision, under `wallet.review`; opening a case is audited where the owner sees it. Web: Wallet changes in the console, walked at five widths. Open: the queue has no risk notes beyond the 90-day count of changes
- [x] Provider payee created on activation. `activateDue` makes the payee outside any transaction, keeps its code, then starts the account in one transaction; a payee made whose start failed is picked up again with the same code, never made twice. The `settlement-accounts` job runs it every minute. On the memory provider until the real adapter (4.2)
- [~] Change flow: step-up, review, cooling period, new payee, notices to old and new numbers, automatic retirement after last settlement. The owner alone, with a fresh code to their own number, then a code to the new wallet; Omari's review; a wait (`wallet.cooling_hours`, 24, a platform setting); then a new account with a new payee takes new payments and the old one retires. The owner and the wallet in use are texted when the change is approved, and both wallets and the owner when it starts. The owner can give a change up any time before it starts. Web: Wallet, for the owner; phone: Payout wallet. S13 runs as a test in `payments/settlement.test.ts`. Open: an old account retires once no attempt to it is still live, which becomes "once its attempts are settled" when settlement exists (4.8); the phone walk **(owner walks)**
- [x] **INVARIANT (INV-8):** no code path updates a payee at the provider. Attempt destinations are immutable, enforced by a trigger. The provider has no way to edit a payee at all (asserted by a test); an attempt takes its `settlement_account_id` and `provider_payee_code` when it is made, a check constraint requires both from now on, and triggers refuse any change to them, to a wallet's number or network, or to a payee once set. The application's role holds no grant to write those columns either

### 4.2 Provider adapter
- [x] `CollectionProvider` per design 8.1, from the Docavra adapter. The port is `apps/api/src/modules/payments/domain/provider.ts`: charge, status, payee, wallet name, events (verify and parse), and the provider's own lists of transactions and settlements. It has no way to edit a payee (INV-8). Use cases ask `infra/providers.ts` for the port and never import an adapter; the webhook is `POST /v1/webhooks/<provider>`, each event checked by its provider's own scheme
- [x] Memory provider scripted for every section 9 payment scenario. The last two digits of the payer's number script the outcome (declined, refused, no answer with and without the charge having been taken, a wrong amount, an approval that never comes by itself), and tests play the provider's part with `settleCharge` and `recordSettlement` to deliver an event late, twice, or pay out short. It remembers its charges in its own process only: asked about one it never saw, it throws like a provider out of reach. The scripts are listed at the top of `infra/memory-provider.ts` and exercised in `payments/provider.test.ts`
- [ ] Real adapter tested against the Phase 0 fixtures, then against the sandbox. Not started: it waits for the client's Paystack sandbox keys and the answers to design 8.2 (0.2), several of which decide the shape of the adapter (items 1, 5, 8, 12 and 13). Nothing of it is written from guesses **(owner, client)**
- [x] Platform fee from plan with a placeholder rate until OPEN-1, snapshot on the attempt. The rate is the platform setting `fee.platform_basis_points`, 0 until the client decides (OPEN-1), read when an attempt is made, kept on the attempt as `platform_fee` and sent with the charge. The provider's fee comes from its event; `net_amount` is the amount less both. Triggers refuse any later change to the amount or the fee, and let the provider's figures be written once

### 4.3 Attempts and events
- [x] `payment_attempt` with all states, `provider_event`. With the destination and fees of 4.1 and 4.2, the provider's own reference, and when the provider is asked about it next
- [x] Initiate use case: commit first, call outside the transaction, record the outcome. `start-attempt.usecase.ts`: accepted is `PENDING`, refused `FAILED`, no answer `UNKNOWN`, which is never followed by a second charge
- [~] Webhook route: raw body, signature, store, `200`, queue. The signature is checked on the bytes as they arrived, by the provider's own scheme, and the event is stored before anything acts on it; a forged one is kept as invalid and changes nothing. Decided: the event is processed in the request, one short transaction, instead of through a queue; one whose processing fails stays stored and is tried again by `reprocessEvents` every 15 seconds, up to ten times, then left with an alert. The same guarantees with no second moving part; a queue can replace it if a provider's volume asks for one
- [x] Event processing: find by reference, amount and currency check, transitions per design 4.6. One function, `applySignal`, takes everything learned about an attempt, from an event, a status query or the clock, locks the attempt's row and lets the pure table in `domain/attempt-machine.ts` decide. A success may follow a failure (the provider said failed or not found, then that the money moved); nothing follows a success
- [x] Status query and backoff sweep. `CREATED` older than a minute becomes `UNKNOWN`. `sweepAttempts`, the `payment-sweep` job every 15 seconds: each pending or unknown attempt is asked about from 30 seconds out to every two hours, and what the provider says is applied like an event (`confirmed_via = STATUS_QUERY`). A provider that does not answer changes nothing. The sweep only asks: it never charges
- [x] **INVARIANT (INV-5):** one sale, one completion, one set of movements under any order and duplication. Property test. The decision table over 10,000 random orders of everything a provider can say (`attempt-machine.test.ts`), and the real code against the database over random orders of events, repeats, status sweeps and two confirmations at once (`sweep.test.ts`)
- [x] **INVARIANT (INV-6):** one live attempt per tender, by partial unique index. In `schema-rules.test.ts`; a retry while one is live answers `ATTEMPT_IN_PROGRESS`
- [x] **INVARIANT (INV-7):** only the payments module sets `SUCCEEDED`. Dependency rule plus test. A test reads the source: attempts are written in three files of the payments module, only `applySignal` can name the status, and the module's index does not export it, which the dependency rules then keep every other module away from
- [x] **INVARIANT (INV-12, INV-13):** amount mismatch and late success raise exceptions and do not complete. `payment_exception` (migration `20261110002100_payment_exceptions`), one of a kind an attempt: `AMOUNT_MISMATCH` with both amounts, `LATE_SUCCESS` for money that came after the sale's time, and `DUPLICATE_PAYMENT` for a second payment of a sale already completed by another. What was found is written once; resolving them, and showing them to merchants and operators, is 4.9

### 4.4 Digital sale on the phone
- [x] Create digital sale online, reserve stock, get token and sale code. A digital sale is the same record as any sale with exactly one digital tender (`zDigitalSaleRecord` in `packages/core/src/sale-record.ts`): selling units, discounts, a customer, and cash or credit beside the QR. `POST /v1/sales/digital` holds each counted line's stock, issues the pay token and a six-digit code unique among the business's waiting sales, and still reads the first app's shape. Each line keeps the average cost at the moment it is held, not at payment, because a sale's lines are never written twice
- [x] `stock_reservation`, expiry sweep, status query before expiring, hard cap. Migration `20261110002200_stock_reservations`: `stock_position.reserved`, a hold a line that ends once (converted or released, by trigger), and the nightly check now compares what is reserved with the live holds. Of fifty sales asking for the last unit at once, one gets it and the rest hear `INSUFFICIENT_STOCK` (S15); a seller may sell anyway only where the business allows it (`oversell_digital`, off), and the sale is then flagged. A sale waits 15 minutes, and 30 once a payment is in progress (platform settings). `expireSales`, in the `payment-sweep` job: at the end the provider is asked once more; paid, the sale completes as paid in time; otherwise the attempt fails with the sale, stock is freed, and money that still arrives is a `LATE_SUCCESS` exception (S5)
- [~] Waiting screen: QR, USSD instructions, amount, expiry, Not paid yet state, Checking state, Paid state. The QR, the amount the QR is for, the sale's number and code, when it stops waiting, Checking, Failed, Paid, and Not paid with what to hand back. Open: USSD instructions join with USSD (4.7); the phone walk **(owner walks)**
- [~] Polling 2 seconds for 2 minutes then slower, plus push. Push tokens and notifications. Polling every 2 seconds for 2 minutes, then every 10 (`pollDelay`). Open: push. It needs a native notifications module in the development build and the push service's credentials, so it is built with notifications (design 7.26); until then the waiting screen must be open to hear of a payment
- [x] Cancel a sale with a live attempt: blocked until the attempt resolves. `POST /v1/sales/<saleId>/cancel` answers `ATTEMPT_IN_PROGRESS` while a payment is live; otherwise the sale is cancelled, its stock freed and its tenders abandoned
- [~] Mixed tender: cash part abandoned on expiry, with a clear message. Every tender of a digital sale waits with it and stands only once the payment is confirmed, when credit is charged and the receipt made. Not paid, they are abandoned, and the cashier's screen says what to give back. Any basket can now be paid by QR from the phone, with what was already taken beside it. Open: the phone walk **(owner walks)**

### 4.5 Payment page
- [x] `(pay)` route, under 100 KB of JavaScript, plain form posts, meta refresh fallback. Measured on the production build, the page as a React page loaded 542 KB of script (166 KB compressed), so, as the design says for that case, `/pay/<token>` and `/r/<token>` are now plain HTML from route handlers (`apps/web/src/lib/pay-html.ts`): one request of about 5 KB with its styles in the page and no script at all. The form posts as plain HTML and the waiting page reloads itself by a meta refresh. Walked in a browser at five widths through decline, retry, paid and receipt
- [x] Sale view: verified business name, amount, items. Number and network entry, unticked opt-in, submit. The page lists what is being bought and, when part was paid at the counter, says what is paid here of the whole. The opt-in names the business, is never ticked for the customer, and is kept on the attempt (`marketing_opt_in`) for the consent record of 6.2
- [x] Waiting, success with receipt, failure with retry. A paid token opens the receipt. A paid page leads to the sale's receipt, which a digital sale gets when it completes
- [~] Per-network instructions for a missed prompt, from Phase 0 facts. The waiting page says where a missed prompt is found: MTN's approvals menu as widely published, other networks in general words. Open: the exact wording per network is VERIFY until the client's account answers design 8.2 item 10 **(owner, client)**
- [~] Rate limits per number, IP and token. Challenge on threshold. Refused with `PAYMENT_RATE_LIMITED` past three prompts to one number, ten from one address, or five tries on one sale, in ten minutes, counted across every business (platform settings `pay.prompts_per_10_minutes.*`). The web server passes the customer's own address on to the API. Open: the challenge in front of the limit needs a captcha service and its keys (9.0); until then the limit is a hard refusal

### 4.6 Static QR
- [x] `static_pay_code` per branch, printable sticker from web, rotate. One code in use per branch (a partial unique index), made the first time anyone who takes payments asks for it, with a six-character serial printed on the sticker to tell it from a copy. On the web: Branches, Shop QR (`/app/b/<business>/branches/<branch>/qr`) shows the sticker and prints only it; the Owner replaces the code, which stops the old sticker at once and is audited. On the phone: Shop QR, from Home, shows the same code for a customer to scan from the screen
- [~] Amount entry page, hidden `CUSTOMER_INITIATED` sale, shown after completion in Needs details. `/shop/<token>` is plain HTML like the payment page: the shop's verified name, an amount from GHS 1.00 to the platform's limit (`pay.shop_code_max_cedis`, 2,000 until changed), the wallet and the unticked opt-in. Paying makes an amount-only sale numbered `Q-` and six digits, made by no phone and no member, starts the payment on channel `QR_STATIC`, and goes on to that sale's payment page. Staff see nothing until it is paid; then it is under Needs details on the web and under Shop QR on the phone, where the existing Attach products says what it was for (S7, `payments/shop-code.test.ts`). Limits before anything is made: the prompt limits of 4.5 across every shop, and 30 payments from one sticker in ten minutes (`pay.prompts_per_10_minutes.shop_code`). Walked in a browser at five widths (10 Nov 2026). Open: the phone walk **(owner walks)**; telling staff by push that a QR payment arrived waits for notifications (9.0)

### 4.7 USSD
- [~] Gateway adapter from Phase 0. The port is built (`modules/ussd/domain/gateway.ts`): an adapter reads a callback into session id, number, network, input and whether it is new, and writes the reply in the gateway's own format. One adapter exists, the memory gateway (signed JSON at `POST /v1/ussd/memory`), only where no real money moves; `npm run ussd -w @omari/api` is a feature phone on the command line for it. Open: the real adapter, which needs the gateway chosen and its callback format, limits and authentication (design 8.2 items 19 to 21). Nothing was written from guesses **(owner, client)**
- [x] `ussd_session`, menu flow per design 7.14, message and time limits respected. The handler keeps nothing in memory: each callback reads the session's row, takes one step and answers one screen (UI-SPEC 4.5). A dial has no business until its shop code is entered, so the session's row is the platform's, under forced row-level security like the outbox: nothing working inside a business can read who dialled. Shop code, the verified name, then a sale code or an amount, then Pay GHS x to the shop, yes or no. An amount typed for a business with several open branches asks which branch first (up to six), since the sale must land where staff will see it. Every screen is plain text within 160 characters, the shortest limit in common use, with only the shop's name cut to fit; the longest flow is seven screens. Both limits are VERIFY against the gateway. A sale code is paid as the same sale the QR would pay, and its waiting tender becomes a USSD tender (a database trigger lets a tender's method move only between QR and USSD, and only while it waits)
- [x] Merchant code check digit, wrong-code limits. A code that fails its check digit is refused with no lookup, and reads the same to the customer as one that is nobody's. Three wrong shop codes or five wrong sale codes end the session; ten wrong codes from one number in an hour (`ussd.wrong_codes_per_hour`) and its next dial is refused at once. A session answers only the number that began it
- [x] Charge dispatched after session close, with the proven delay. The customer's yes ends the session and leaves a charge to send; the worker (`ussd-dispatch`, every 3 seconds) sends it once `ussd.charge_delay_seconds` (5 until proven per network, VERIFY) has passed, to the number the gateway vouched for, on channel `USSD`. Each session is claimed before its charge, so it is sent once; the prompt limits of 4.5 are checked before the promise is made. A sale being paid on the page is not charged a second time by a dialler
- [~] Optional opt-in step for new customers. A number that has never paid the business nor been added as its customer is asked once, and only 1 is yes; the answer is kept on the attempt like the page's tick. Open: the business's own switch for messages arrives with consent (6.2); until then every business counts as having messages on
- [x] The phone's Waiting for payment and Shop QR screens and the printed sticker say how to dial, with the shop code and sale code, once `USSD_DIAL_CODE` names a code in service; unset, nothing mentions USSD. Scenario S8 in `ussd/ussd.test.ts`

### 4.8 Reconciliation
- [x] Rolling-window import of provider transactions and settlements. A run (`payments/reconcile.usecase.ts`) reads the provider's payments and payouts for the last `recon.window_days` (7) again, through the port's `listTransactions` and `listSettlements`. Reading the same records twice changes nothing: a payout is imported once, by the provider's own id, and an exception is raised once. A provider whose records cannot be read fails the run loudly, undoes nothing, and the next run covers the same days
- [x] Three-way match and actions per design 7.15. Provider success that Omari never heard of is applied through the same use case an event runs, with `confirmed_via = RECONCILIATION`, so a wrong amount still never completes a sale; a provider failure ends an open payment. A provider payment with no attempt of ours is `ORPHAN_PROVIDER_TXN`, placed with the business that holds its payee and never by a guess. A differing amount is `AMOUNT_MISMATCH`. A payment unanswered for `recon.unresolved_hours` (24) is `UNRESOLVED_PENDING`. A run never sets a payment's status itself and never edits a confirmed record (the single-writer test of INV-7 covers it). Open: provider reversals, which the port cannot report until the provider's facts are known (design 8.2) **(owner, client)**
- [x] `settlement_batch`, `settlement_item`, `settlement_status`. Each payout is a batch with what was paid and what its payments came to after both fees; the payments it covers, oldest first for as far as the money goes, become `SETTLED` with the payout's date. What a short payout does not cover, and any payment with no payout `recon.settlement_due_days` (2, VERIFY) after it was confirmed, becomes `MISMATCH` with a `SETTLEMENT_MISMATCH` exception, and the sale stays completed (S14). A later payout that covers it marks it paid out and closes that exception by itself. A payout of more than its payments come to, or naming payments Omari cannot place, is flagged too. A replaced wallet now retires only once every payment to it has been paid out, as the design says
- [x] Run screen in the console, and on-demand run. Reconciliation (UI-SPEC item 157) under the new operator permission `payment.reconcile`: runs newest first with what each read and found, a run's findings with the business and amounts, and Run now, one at a time and audited. The nightly run is the worker's (`reconciliation`); it is skipped for the memory provider, whose records live only in the API's own process, so locally a run is started from the console. Walked at 1440, 1024, 768, 390 and 344 (10 Nov 2026)

### 4.9 Exceptions
- [x] `payment_exception` with kinds, owner, age, resolution codes. The seven kinds of design 7.15, each raised once. Whose it is to act follows the kind: a payment that came late is the business's, every other is Omari's. An exception closes once, with a resolution code (taken for the sale, refunded by the business, refunded through the provider, paid out later, settled with the provider, nothing to put right), who closed it and why; what was found is never rewritten. Open: escalation from the business to Omari, which waits for in-app messages (9.0)
- [~] Merchant view in plain language, and late-success choice: complete or refund. Payment issues on the web (UI-SPEC item 149) and the phone (items 130 to 132), for whoever sees financial reports: each kind in words a shopkeeper reads, with what Omari is doing. A manager decides a late payment once (S5): taking it completes the expired sale now, moves its stock (below zero is flagged), and stands as a tender of its own named by the payment's reference, the abandoned tender left as it was; giving it back records how (cash or the business's own wallet) as the business's word, and the sale stays expired. Where part of the sale was paid at the counter and handed back, only giving it back is offered. A late payment given back then reads as an unpaid sale, not as one still waiting. Web walked at 1440, 1024, 768, 390 and 344 (10 Nov 2026). Open: the phone walk **(owner walks)**; telling the business and finance by push when one is raised (9.0)
- [~] Operator queue, provider refund action. Exceptions in the console (items 159, 160) under `payment.resolve`: every business's, open ones oldest first, by kind and by whose it is to act; a case with the payment, its fees and references, the sale and what was found, opened against the business's audit trail since it shows the payer's whole number. An operator closes one as settled with the provider (a short or late payout is then marked paid out) or as nothing to put right, with a reason; a late payment is not theirs to close so. Refund through the provider needs `refund.initiate`: the port gained `refund`, asked under a reference made from the exception so that asking twice refunds once, for what the provider actually took; the payment's own record is never altered. Walked at five widths with the memory provider. Open: the real provider's refund, and how a refund meets a split (design 7.16, VERIFY) **(owner, client)**
- [~] Paid and Paid out shown per sale, and in a Payouts list. A sale's confirmed tender says Payout pending, Paid out with the date, or Payout being checked, and never lets Paid stand for it. Payouts on the web (item 148) and the phone (items 127, 128), for those who work across the whole business: what customers have paid that is on its way or being checked, then each payout with what customers paid, fees and what reached the wallet, and the payments it covered. Web walked at five widths. Open: the phone walk **(owner walks)**; the web's Payments register and payment record (items 146, 147) and the console's payment search (154 to 156), which the plan lists under no work package: the sale record and the exception case carry what they would show until they are asked for

### 4.10 Credit repayment by link
- [~] Payment link for a customer's balance. Attempt with `purpose = CREDIT_REPAYMENT`. Verified entry on success. A member who may collect credit makes a link for all a customer owes or part of it, never more, and only where the business has a wallet in use (`payments/repayment.usecase.ts`); one link a customer is in use, a new one replaces it, and it starts no payment after `credit.link_days` (7). The link is a pay token of its own (`credit_repayment`): the same payment page opens it, saying it is for what is owed, to whom and how much, and nothing of who owes it. The attempt carries `purpose = CREDIT_REPAYMENT`, channel `LINK` and no tender; one payment a link at a time, under the same prompt limits. The provider's confirmation marks the link paid and writes one `PAYMENT` entry, `PROVIDER_VERIFIED`, in the customer's credit book, once however often it is said; no sale changes (S11, `payments/repayment.test.ts`). A differing amount is never taken; money for a link already paid, replaced or cancelled is kept as an exception; a payment started in time and confirmed after the link's date is still taken, since it is still what was owed. It is reconciled and paid out like any payment. On the phone: a customer under Customers opens to what they owe and the link, shared with its message through the phone's own share sheet (UI-SPEC item 134). The payment page walked at five widths (10 Nov 2026). Open: sending the link as an SMS from Omari with its credit use (6.3); the customer's fuller page and a cash repayment recorded by staff (6.1); the phone walk **(owner walks)**

### 4.11 Live controlled test **(owner, client)**
- [ ] Small real payments on MTN, Telecel and AT, between client-owned wallets: success, decline, timeout, late approval, duplicate delivery from a replay, a wallet change
- [ ] Reconciled to the settlement statement to the pesewa, with evidence saved

**Exit criteria:** S2 to S8, S11, S13, S14 and S15 pass as tests on the memory provider, and the applicable ones on the sandbox. The payment property test passes over 10,000 random event orders. The live controlled test reconciles exactly. A cashier sees Paid only for a provider-confirmed payment, including with the phone's network dropping mid-wait. The provider-outage flag stops new digital sales and leaves cash and credit working.

**Where it stands (10 November 2026):** every scenario runs as a test on the memory provider and is green: S2 and S15 in `payments/digital-sale.test.ts`, S3 to S6 in `payments/sweep.test.ts` (S5's choice in `exceptions.test.ts`), S7 in `shop-code.test.ts`, S8 in `ussd/ussd.test.ts`, S11 in `repayment.test.ts`, S13 in `settlement.test.ts`, S14 in `reconcile.test.ts`. The property test holds over 10,000 random orders (`domain/attempt-machine.test.ts`). Paid comes only from the server's word, with the network dropping mid-wait, in the phone's `digital.test.ts`. The provider-outage switch is the platform setting `pay.provider_paused` (1 pauses, set in the console's Settings): no digital sale is made at the counter and no stock held, no payment starts on a sale, a shop's QR, USSD or a repayment link, each page and the phone's payment choice say so, payments already started run to their end, and cash keeps working (`payments/pause.test.ts`). Open, and not buildable here: the same scenarios on the provider's sandbox and the live controlled test of 4.11, which wait for the client's keys and wallets; the real provider and USSD gateway adapters; and the walk of every phone screen of this phase **(owner, client)**. A flags screen (UI-SPEC item 54) waits until there is a second switch.

---

# Phase 5: Stock depth

**Goal:** the stock features each pilot merchant type needs. Sequenced after payments because their logic extends completion, which must already be correct.

**Source gate, remainder:** "Test simultaneous sales, reservation expiry, stock adjustments and refund handling."

### 5.1 Batches and expiry
- [x] `batch`, `stock_batch_position`, `tracks_batches` per product, hidden unless on. A batch is a variant's lot with its number and last day (none for goods that do not expire); a branch's position in it never goes below nothing (a database check). A movement may carry a batch, and the ledger's key refuses the same source line, type, variant and batch twice. A product that does not track batches is untouched: no batch field, list or row anywhere. The nightly check compares each batch with its own movements
- [x] Receipt captures batch and expiry when tracked. A received line of a tracked product names its batch; an untracked one may not. A number seen before adds to that batch and must carry the same last day. On the web's and the phone's receive forms the two fields appear only for a tracked product (UI-SPEC item 164)
- [x] FEFO allocation at completion, `sale_line_allocation`, multiple movements, unallocated remainder flagged. One function, `sellStock`, on every path that sells (a recorded sale, a paid digital sale, a late payment taken, products attached later): stock received before batches were kept goes first, then the batch that expires first, goods that do not expire last, one movement and one allocation a batch. What the batches do not cover leaves with no batch and flags the sale `BATCH_SHORT`. Concurrent sales of the same goods allocate one after another under the position's lock
- [~] Expired stock rule: warning, block for Cashier online, Manager override, flagged offline. On arrival the server never refuses a sale that already happened: when nothing unexpired is left it takes expired stock and flags the sale `EXPIRED_STOCK`. Online, the phone asks first (`POST /v1/sales/expiry-check`): someone who may approve an override confirms, anyone else needs a manager's PIN, the same approval a discount uses (item 167). A mobile money sale is refused by the server too (`EXPIRED_STOCK`) unless approved. Open: the phone walk **(owner walks)**
- [~] Expiry alerts and write-off. Expiry on the web (Stock, Expiry) and the phone (Stock, Expiry): what a branch holds past its date or within 30, 60 or 90 days, by last day, with its value for who may see cost (items 166, 170). A manager writes expired stock off a batch at a time (`EXPIRY_WRITE_OFF`, once, audited; item 168), changes one batch by hand through an adjustment, and puts a wrongly entered last day right, audited with before and after, which rewrites nothing already sold. Web walked at 1440, 1024, 768, 390 and 344 (10 Nov 2026). Open: telling people when stock nears its date waits for notifications (9.0); the phone walk **(owner walks)**
- [x] Return to original batch. "Who bought batch X". Returned goods go back into the batches the line was sold from, for no more than was taken from each less what earlier returns put back. Who bought this batch (item 169) lists the sales that took from it, with the customer where the sale named one and the reader may see customers
- [x] S16 passes (`stock/batches.test.ts`)

### 5.2 Stock transfers
- [~] `stock_transfer`, lines, states. In-transit holding. Sending takes the stock out of the source branch at once (`TRANSFER_OUT`); until the branch it is going to confirms it, it is in neither branch's count. States are SENT, RECEIVED and CANCELLED, and a database trigger refuses any other change. A stock keeper sends from and confirms at their own branch; a branch cannot close while a transfer to or from it is on its way. Web: Stock, Transfers, with the register and each transfer's record (UI-SPEC items 171 to 174), walked at 1440, 1024, 768, 390 and 344 (11 Nov 2026). Phone: Stock, Transfers, to send, confirm and call back. Sending and confirming need the network. Open: the phone walk **(owner walks)**. Sending is on the phone only, as UI-SPEC has it
- [x] Source cost and batches carried. Variance on receipt with a reason. It arrives at the cost it left at and in the batches it left in. Whoever confirms changes a count only where it differs and says why; the difference is an adjustment at the destination with that reason, so the ledger explains all of it
- [x] Manager cancel of a sent transfer. Calling it back puts the stock into the source branch's count again, once, with a reason, audited, and only while it is still on its way (`stock/transfers.test.ts`)

### 5.3 Stocktakes
- [~] `stocktake`, lines, blind count, whole or by category, barcode counting. A count covers a branch, the whole of it or the categories named, and one is open at a branch at a time. States are COUNTING, IN_REVIEW, POSTED and CANCELLED; a database trigger keeps the ends final and a closed count's lines fixed. Whoever counts is never given the book or the differences, by the API as well as the screens. A product that keeps batches is counted batch by batch. On the phone (Stock, Stocktakes; UI-SPEC items 177 to 179) an item is found by scanning or by name and counted in each way it is packed, and counting it again adds to the count or replaces it. Open: the phone walk **(owner walks)**
- [~] Counts stored locally, posted online. Each count is kept in the phone's store the moment it is made and sent when there is a network; the same counts sent twice change nothing, and the later look at the shelf stands. Starting a count, and opening one on a phone for the first time, need the network once (that is when the phone learns which batches the branch holds, the first 200). Counts go by their own call, not as the `stocktake.count` push operation design 7.10 names: the book is read as of each count's own time, so the order counts and sales arrive in does not matter. Open: the phone walk **(owner walks)**
- [x] Book captured at moment of count, trading continues. The book for a line is what the branch holds now less everything that has moved since the line was counted, read again until the count is posted: a sale made before the count that arrives before posting moves it, with no flag. A count's time is never taken as later than now nor earlier than its stocktake began
- [~] Review of variances and posting by Manager. Someone who may post sees each count against the book, the largest differences at cost first, with what was found short and over in all; posting writes each difference as a `STOCKTAKE` movement, into the batch where one was counted, once. What was not counted is left as it is. Posting a count one counted alone is allowed and says so. A count can be cancelled with a reason, by whoever counts while it is being counted and by a manager once it waits for review; in review only a manager can change a count. Web: Stock, Stocktakes, the register and the record with post, cancel and send for review (item 182), walked at 1440, 1024, 768, 390 and 344 (11 Nov 2026). Phone: items 180 and 181. Open: the phone walk **(owner walks)**
- [x] `LATE_AFTER_STOCKTAKE` flag. S19 passes (`stock/stocktakes.test.ts`). A sale dated before a posted count of the item applies and is flagged; the web's sale record explains it and points to Stock to adjust (item 183)
- [x] Variance report, linked to recipes when an ingredient is affected. The stocktake's record is the report: every count, its book, difference and worth at cost. An ingredient whose count differs names the made-to-order items whose recipe in force uses it

### 5.4 Recipes
- [~] `RECIPE` kind, `recipe`, `recipe_version`, `recipe_component`. A product is kept as Made to order, the third choice beside Counted in stock and Not counted; it holds no stock and is never received, adjusted, transferred or counted. A recipe is one variant's (the small plate and the large each have their own) and is its versions: the latest is in force and a version is written once, by the database's own grants. There is no separate `recipe` row, which would hold only the variant. An ingredient is a variant counted in stock, each once, with how much one of the item takes; a made-to-order item is not an ingredient of another (sub-recipes are deferred, design 7.7). Saving the same recipe again writes nothing. Web: Recipes, the register, the record with its versions, and the form with an ingredient finder (UI-SPEC items 186 and 187), reached from Products once anything is made to order and from the product's own record, walked at 1440, 1024, 768, 390 and 344 (11 Nov 2026). Phone: Recipes and the recipe with its form (items 184 and 185), the same way. Cost shows only to who may see cost, at the average of the branch that holds most of each ingredient. Open: the phone walk **(owner walks)**
- [x] Consumption at completion, cost roll-up, version on the line. One function, `sellLines`, takes the goods of every sale (recorded, mobile money, late payment, products attached later): counted stock as before, and for a made-to-order line a `RECIPE_CONSUMPTION` movement an ingredient, earliest expiry first where the ingredient keeps batches. Every position a sale touches, ingredients included, is locked first and in one order. The line keeps the recipe's version and costs the sum of its ingredients at the branch's averages. A mobile money sale is written under the recipe in force when it is made and uses that one when it is paid, whatever the recipe has become
- [x] Shortfalls flag, never block (A11). No reservation. An ingredient going below nothing flags the sale `INGREDIENT_SHORT`; a made-to-order line takes no hold on a mobile money sale. The note shows on the web's sale record and in Needs attention (item 188); the phone shows a sale as it recorded it and carries no server flags yet, this one or any other. The counter no longer shows a stock count for anything not counted in stock
- [~] Return without automatic restock, Manager option. A made-to-order item puts nothing back when it is returned. A manager may say it was never made, and then its ingredients go back as the line's recipe took them (`ingredientsBack` on the return, refused for anyone else). The web's return form and the phone's offer it to a manager only, and a return says which it was. Web walked (11 Nov 2026). Open: the phone walk **(owner walks)**
- [x] S17 passes (`catalogue/recipes.test.ts`). A stocktake names the made-to-order items whose recipe uses an ingredient that did not match, with links on the web (5.3, item 182)

**Exit criteria:** the stock property test now includes batches, transfers, stocktakes and recipes and passes over 10,000 sequences. Concurrent sales through FEFO allocate correctly. A pharmacy, a boutique, a market trader and a food vendor each complete a scripted day in a walk, with features off that they do not need.

**Where it stands (11 November 2026):** the property test is `stock/property.test.ts`. Each sequence has two branches and three items of its own (one counted plainly, one that keeps two batches, one made to order from the plain one) and mixes receipts, sales, made-to-order sales, transfers that arrive as found, come back or stay on their way, and stocktakes, through the real ledger and use cases; a model with no database says where every position and batch must end, and each must equal the sum of its movements, with no batch below nothing. It passed over 10,000 sequences on 11 November 2026 (233 seconds: `npm run test:stock -w @omari/api`); the tests run 1,000 of them every time, to keep them quick. Concurrent sales through FEFO are in `stock/batches.test.ts`, S16 to S19 in the stock and catalogue tests. Every web screen of the phase is walked at five widths. Open: the four scripted days on real phones, and the walk of every phone screen of this phase **(owner walks)**.

---

# Phase 6: Customers, credit, consent and SMS

**Goal:** the merchant knows their customers, collects what is owed and reaches people lawfully.

**Source gate:** "Verify opt-outs, retries, recipient isolation, delivery tracking and report totals."

### 6.1 Customers
- [~] Profile with purchase history, notes, balance. A customer's record: what they owe, their latest 20 sales and what all their completed sales came to (at the branches the reader works at), and notes staff wrote down, each written once (`customer_note`). A name or a number can be put right, one customer a number; the trail says a number changed, never to what. The list shows what each owes and can show only who owes. Web: Customers in the navigation, the register and the record (UI-SPEC items 206 and 207), walked at 1440, 1024, 768, 390 and 344 (11 Nov 2026). Phone: Customers with Who owes, the record, and Change name or number (items 189 to 191); the record needs the network, the list and adding do not. Open: the messages filter of item 189, with consent (6.3); the phone walk **(owner walks)**
- [x] Creation from a paying number. A mobile money sale that names no customer takes the number that paid as its customer when the payment is confirmed: found if the business has one with that number, made if not, called by the number until staff name them. A sale that already names its customer is left alone
- [x] Export: Owner, step-up, confirmation, audited. Import with attestation. The owner takes the list out as a sheet (name, number, what each owes) after a confirmation and a fresh code; the trail keeps that it was taken and how many, and a name a spreadsheet would run as a formula is made plain text. A sheet of names and numbers is looked at first, with each bad row by its line, and brought in only with the owner's word that these customers agreed; a number already held is left as it is, and the trail keeps that the word was given (items 208 and 209, walked). Open: marking who came in by a sheet as agreed to messages, with consent (6.3)
- [x] Anonymise on request, keeping financial facts. The owner, after a fresh code and saying who asked, forgets a customer: the name, number and notes go, they leave every list and every phone at its next sync, and their sales and credit book stay under no name. Not while their credit book is not at nothing. The number is then free for someone new. Left as they were, as the provider's own facts: the paying number on a payment attempt and a USSD session (LEGAL-VERIFY)

### 6.2 Credit book
- [~] Entries, balance, nightly proof (INV-11). A customer's credit account lists every entry newest first, 50 at a time: what it was, how much it added or took off, who wrote it, its sale, its note, and whether a provider confirmed it. Entries are only ever inserted (the database grants nothing else) and the balance moves with each in the same transaction. The worker's nightly `credit-check` compares every balance with the sum of its entries and raises a difference for a person, correcting nothing. Web: Credit book on a customer's record, and the Credit book register (UI-SPEC item 210) with who owes, the largest first, the total, and whom the shop owes; walked at 1440, 1024, 768, 390 and 344 (11 Nov 2026). Phone: the customer's credit screen lists the book (item 192), and Customers, Who owes lists by amount with age (item 197). Open: the phone walk **(owner walks)**
- [~] Offline cash repayment, flag on a negative balance. Cash is recorded on the web, or on a phone with or without a network: the phone queues a `credit.repayment` operation with an id made once, so however often it is sent it is one payment, dated when it was taken and never later than now (item 193). It is the shop's own word. Paying more than is owed is taken as it happened: the account and the register then say the shop owes the customer. Open: the phone walk **(owner walks)**
- [~] Limits, due dates, ageing, write-off with reason. A manager sets the most a customer may owe and the day it is due, either or neither. A sale on credit that takes them over the limit goes through and is flagged `CREDIT_OVER_LIMIT`, on every path that charges credit. A debt's age is when what is still owed was first owed, payments settling the oldest credit first, counted in calendar days. A manager forgives some or all of what is owed, never more, once, with a reason kept on the entry and in the trail (item 195). Open: the phone walk **(owner walks)**
- [~] Reminders, single and bulk. A reminder is a text the shop chooses to send; Omari sends none by itself. It says who from, what is owed and the day it is due where one was agreed, and carries the link to pay by mobile money where the business has a wallet (the link in use if it still fits what is owed, a new one for all of it otherwise), or asks them to pay at the shop. It needs no agreement to offers, uses an SMS credit, and is refused without one, leaving nothing behind. A customer is reminded at most once a day; one written at night is held until 8 in the morning. Everyone who owes can be reminded at one press, the largest debts first, 200 at a time, all of them or none, leaving out who was reminded in the last day; what it comes to is shown first. Whoever may collect credit sends them (`payments/reminder.usecase.ts`, `payments/reminder.test.ts`; the phone's calls in `messaging/phone.e2e.test.ts`). Web: on the customer's record and the credit book, walked at five widths (11 Nov 2026). Phone: on the customer's credit screen and the who-owes list (items 194, 197). Open: the phone walk **(owner walks)**
- [x] Opening balances import. The customer sheet may carry an "owes" column in cedis: a customer who comes in owing opens their book with one `OPENING` entry

### 6.3 Consent
- [x] `consent_event` append-only, current state cached. Every act of agreeing to marketing messages, or of withdrawing, is an event the database only lets be inserted, and the customer carries where the events leave them (none, agreed, withdrawn), moved in the same transaction under the customer's row lock. The rule is one pure function (`nextConsent`): a withdrawal always stands, agreeing opts in, and a sheet brought in never overrides someone who said stop
- [~] Sources: payment page, USSD, staff, import attestation, and the wording version. The box on the payment page (unticked unless the customer ticks it) and the USSD step are recorded for the paying number when the payment is confirmed, once an attempt. Staff record what a customer said, on the web (customer record, Messages) and the phone (item 196), and may tick that the customer agreed while adding them, which works with no network (item 93). A sheet the owner vouched for opts in who it adds. Each agreement keeps the version of the words agreed to; the words live in one place (`CONSENT_WORDING`, version 1, LEGAL-VERIFY) and the payment page shows them. The USSD step says the same in fewer characters. The customer lists filter to who agreed (item 189). Web walked at five widths (11 Nov 2026). Open: the phone walk **(owner walks)**
- [~] Stop link page, inbound keyword if Phase 0 proved it. A customer's stop link carries a token of 128 random bits, made when first needed. The page is plain HTML with no script (`/stop/<token>`, item 205): opening it changes nothing, so a link scanner stops nothing; one button stops the business's messages and says so with its name; for ten minutes the same page undoes a slip. Walked at 1440, 1024, 768, 390 and 344 (11 Nov 2026). Open: the reply keyword, which waits for an SMS gateway that takes inbound messages (6.4) **(client)**
- [x] **INVARIANT (INV-10):** withdrawal stops marketing at once, including mid-send. Withdrawing changes the customer's state in the transaction that writes the event, and `mayMarket` is true only for someone who stands as agreed (`customers/consent.test.ts`, `core/consent.test.ts`). The check at the moment of sending is in the campaign's send step (6.7), proven by S18

### 6.4 SMS foundation
- [~] `SmsGateway` with Frog, Arkesel and failover, from Docavra. The gateways came over from Docavra with their tests (`platform/sms-gateway.ts`): an adapter each for Frog and Arkesel, a failover that tries the second when the first fails and never for a message that is itself wrong, and a gateway that only writes to the terminal. `SMS_PROVIDER` names which is in use (`log`, `frog`, `arkesel`, `failover`); production refuses `log`, and a provider without its key refuses to start. Open: a real send through each, on the client's accounts **(client)**
- [~] Delivery reports, `sms_message`, segment counting. A business's message is a row written in the transaction of whatever caused it, then sent by the worker's `sms-send` job at most once: taken under a lock that skips what another worker holds, failed with the provider's reason when refused, and given up as unknown, never resent, when a send was interrupted. Providers report delivery to `/v1/webhooks/sms/<provider>/<SMS_WEBHOOK_SECRET>`; a report marks the message delivered or failed once, and an unknown or repeated one changes nothing. Parts are counted by one shared function (`smsStats`: 160 or 153 a part in the GSM alphabet, 70 or 67 in Unicode, a line break as two), and text is made plain first (`tidySms`) so a curly quote or the cedi sign does not double the cost. A message over six parts is refused. Open: the providers' real report shapes **(client)**
- [x] OTP moved onto this if a stopgap was used earlier. Sign-in codes, invitations and wallet notices leave through the gateway. They are Omari's own cost: no row, no credit
- [x] Sender IDs: shared default, request, operator approval, per-message. Messages go under Omari's shared name (`SMS_SENDER_ID`) until a business has its own. A business asks for a name (3 to 11 letters, digits or spaces, not only digits), one request at a time; an operator who may (`sender.review`) approves it in the console's Sender names once it is registered with the providers, or refuses it with a reason the business reads. An approved name takes the place of the one before, and each message is written with the name in use when it was queued. Console walked at 1440, 1024, 768, 390 and 344 (11 Nov 2026). The business asks from its Messages page on the web, which shows the name in use, a request that is waiting, and why one was refused

### 6.5 SMS credits
- [x] Ledger with holds under a lock, packs, purchase on web through Omari's account. One credit sends one part of one message. A business's account and every entry that moved it (bought, given, set aside, freed, used, given back) are written under one lock on the account; the same cause twice is one entry. A receipt or reminder uses its credits when it is queued and gets them back, once, if it then fails to send; Omari's own notices use none. Packs are data the console sets (SMS packs, `plan.manage`). A purchase is a charge paid to Omari on the plain payment page, by mobile money, with no settlement account, no fee and no opt-in box; the credits arrive once when the payment is confirmed, and the money is no part of the business's payouts or reconciliation (`messaging/credits.test.ts`, `payments/platform-charge.test.ts`). The owner's Messages page shows what can be used, what is set aside, the packs, the history and the sender name with a way to ask for one; the phone shows the balance and history and sells nothing (design 11.5). Web and console walked at 1440, 1024, 768, 390 and 344, with a purchase paid through the test provider (11 Nov 2026)
- [~] Plan allowance grants. A person at Omari gives a business credits with a reason, from its record in the console; it is audited and the business reads the reason. Open: the monthly allowance a plan carries, with plans (Phase 8)
- [x] **INVARIANT (INV-14):** never negative. Concurrency test. Twenty spends at once against ten credits let exactly ten through; holds at once never pass what is free; and a check in the database refuses a balance below zero or a hold above the balance (`messaging/credits.test.ts`)

### 6.6 Receipts by SMS
- [x] Automatic receipt when a number exists and setting is on, consuming a credit. Every path that completes a sale (the counter, sync, a confirmed mobile money payment, a late sale a manager completes) gives it its receipt through one function, which texts the link to the sale's customer, or to whoever paid by mobile money, when the business has receipts on. The text is one part whatever the business is called: who from, how much, the sale's number and the link (`PUBLIC_PAY_URL`). A sale completed twice texts once; a customer who asked to be forgotten is texted nothing. Receipts are off until the owner turns them on, with the line at the foot of each receipt, on the Messages page (UI-SPEC item 217); the change is audited (`sales/receipt-sms.test.ts`, `payments/digital-sale.test.ts`)
- [~] Skipped with a notice when out of credits. With none left the sale stands, nothing is sent, and the receipt keeps that it was skipped: the sale's record on the web says so, the sync answer tells the phone, and the phone's Home says receipts are not going out until one does. Open: the phone walk **(owner walks)**
- [~] Receipt page content complete, with provider-verified label. The page shows the business, branch, lines, how it was paid with Confirmed by the provider or Recorded by the shop, the sale's number, part of the customer's number (`024 *** 4567`) and the business's own line. Web walked at 1440, 1024, 768, 390 and 344 (11 Nov 2026). Open: tax lines, with tax settings (Phase 7)

### 6.7 Campaigns
- [~] Compose, audience, count and cost preview, schedule, daytime rule. A manager or the owner writes up to 480 characters with the customer's and the business's name as fields; the stop link is added to every message and cannot be taken out. The audience is everyone who agreed, or those who bought at a branch, bought a product, or bought or did not buy in the last so many days. Before sending, the server says how many people it goes to, the parts and credits it takes, what the business has and is short by, the sender, and the first message as it will read; nothing is written by looking. It starts now or at a chosen time up to 60 days ahead, and only ever goes out between 8 in the morning and 8 at night, Ghana time (`core/campaigns.ts`, `messaging/campaigns.usecase.ts`). Web: the register, New message on one page and the results page, walked at 1440, 1024, 768, 390 and 344 (11 Nov 2026). Phone: the list, a new message in three steps and its results (`manage/messages.tsx`, `message-new.tsx`, `message.tsx`), with `messaging/phone.e2e.test.ts` running the phone's calls against the API. Open: the phone walk **(owner walks)**; a chosen time on the phone; UI-SPEC item 218 (message settings); saved templates, which nothing has asked for yet
- [x] Recipient build with consent, unique rows, resume after crash. Recipients are fixed in the transaction that starts the message: the business's own customers who agree and have not asked to be forgotten, one row each, with their text and the credits to send them all set aside; without the credits nothing starts. A recipient can only be a customer of the campaign's own business: both keys carry the business, and the database refuses another's. A recipient becomes a message in the transaction that marks them sent, so a worker that dies sends nobody twice and the next turn carries on from the first one still waiting
- [~] Throttled send, re-check consent, failover, pause on no credits. The worker's `campaign-send` job hands over 50 recipients a campaign a turn; each customer's consent is read again at their turn, and one who withdrew or was forgotten is skipped and costs nothing (INV-10). Credits are used from what was set aside, a message the provider refuses gets its credit back, and what is left is freed when it ends. It can be paused, carried on and cancelled. Failover is the gateway's (6.4). Open: a real send through both providers **(client)**
- [x] Delivery results, opt-out counts. A message's record shows chosen, sent, reached the phone, did not arrive, still waiting, not sent and why, who has stopped messages since, and credits used of those set aside
- [x] Operator pause, complaint recording, per-business volume limits. A person at Omari who may suspend (`merchant.suspend`) stops a business's messages with a reason the business reads, and frees them again: what was under way waits and carries on. A complaint is kept against the business, its words out of the audit trail the business reads. A message may go to 5,000 customers and a business to 10,000 a day, both platform settings. Console walked at five widths (11 Nov 2026)
- [x] S18 passes. 200 recipients, one who stops by their link before their turn, a worker that dies mid-batch and two workers at once: 199 sent once each, 199 credits used, 1 freed (`messaging/campaigns.test.ts`)

**Exit criteria:** a withdrawn customer gets nothing, including in a campaign already running. Killing the worker mid-campaign causes no duplicates. A campaign in business A cannot include a customer of business B, by constraint. Credit ledgers balance under concurrency. A real SMS reaches all three networks, with its delivery report recorded.

**Where it stands (11 November 2026):** every criterion that can run here runs as a test and is green. A customer who withdraws gets nothing, in a campaign already running too, and killing the worker mid-campaign sends nobody twice: S18 in `messaging/campaigns.test.ts`, with a worker that dies in a batch and two workers at once. A campaign cannot hold another business's customer: the same file inserts one as the database's owner and the foreign keys refuse it. The credit ledger balances under concurrency: INV-14 in `messaging/credits.test.ts`, and S18's 200 set aside come out as 199 used and 1 freed. Every web and console screen of the phase is walked at five widths. Open, and not buildable here: a real SMS to all three networks with its delivery report, through Frog and Arkesel on the client's accounts and sender names **(client)**; the reply keyword for stopping, which depends on what the gateway takes in; UI-SPEC item 218; and the walk of every phone screen of this phase **(owner walks)**.

---

# Phase 7: Expenses, tax and reports

**Goal:** the merchant can see how the business is doing, and every figure can be defended.

**Source gate:** "Verify ... report totals."

### 7.1 Expenses
- [~] `expense`, categories, photo, edit and delete rules. An expense has a category, an amount, the day it was spent (today or up to two years back), a branch, and may have a note and a photo of its receipt. A manager or the owner records it, for a branch they work in, and sees only their branches'; its id is made by the phone or browser, so one sent twice is kept once. A change keeps before and after in the audit trail. Deleting needs a reason: the expense stays on record, listed apart, counts for nothing, and is not changed any more. The photo is shrunk, stripped to its pixels and kept privately: only the expense's own people open it, never cached. A business starts with eight categories and can add, rename, archive and bring back; an archived one stays on the expenses that used it. Each record, change and delete says which day and branch it touches, for the rollups (7.3) (`modules/expenses/`, `expenses.test.ts`, `phone.e2e.test.ts`). Web: Expenses with the register, filters and total, the record with its photo, the form, deleting and the categories (UI-SPEC items 243, 244), walked at 1440, 1024, 768, 390 and 344 (11 Nov 2026). Phone: this month's expenses, adding one, its record with a photo, and deleting (item 229). Open: the phone walk **(owner walks)**; on the phone a photo is added and not shown, and changing an expense is on the web

### 7.2 Tax settings
- [x] `tax_rule`, categories, effective dates, inclusive and exclusive, in `packages/core`. The calculation is `taxOf` in `core/tax.ts`: every rule in force is charged on the same value, found inside the price where a business's prices hold the tax or added on top where they do not; the total is rounded once and each rule's share adds up to it exactly, over 5,000 random cases. A rule is a name, a rate in hundredths of a percent and the days it is in force; it is never edited, only ended or, before its first day, taken away, so what a sale was charged can always be explained. A product is taxed by the rules of its category, the business's default unless set otherwise. Whether prices hold the tax is one choice a business, not one a rule: every rule shares the value it is charged on
- [~] Off by default. Defaults editable, with a cited source (OPEN-9). Tax is off until the owner gives a TIN and turns it on. Turning it on the first time makes two categories, Standard (the default) and Exempt, and Standard's rules from 1 January 2026: VAT 15%, GETFund Levy 2.5%, NHIL 2.5%, all on the same value, as the Value Added Tax Act, 2025 (Act 1151) has it and the Ghana Revenue Authority explains it; the page says where they come from and that they are a starting point, not advice. Every change is audited (`modules/tax/`, `tax/settings.test.ts`). Web: Tax, with the TIN, on or off, how prices are set, categories and their dated rules, and a product's category on its own page (UI-SPEC item 245), walked at 1440, 1024, 768, 390 and 344 (11 Nov 2026). Open: the client's lawyer or accountant confirming the composition (OPEN-9) **(client)**
- [~] Line snapshots, receipt display, TIN on receipt. A sale's lines name the rules they were charged by and what each came to; the record's own check works the tax out again from those rates, and a sale whose tax does not add up is refused, never repaired. What is kept is the snapshot of what was charged: the tax of each line, the part of it added on top of the price, each rule's share, and the same summed over the sale. Charged by rules that were not the ones in force that day (a phone that had not heard of a change), the sale still stands and is flagged `TAX_DIFFERS`. A sale that is only an amount holds its tax inside the amount, at the counter and at the shop's own code. A return takes back its share of the line's tax, exactly over several returns. The sale's record and the receipt show the tax by rule, whether it is inside the prices or on top, and the TIN (`sales/tax.ts`, `tax/in-force.ts`, `sales/sale-tax.test.ts`). Web walked at five widths (11 Nov 2026). The phone holds every category's dated rules and each product's category from its last sync, charges by the rules in force on the day with no network, shows the tax on the basket and at payment, and sends each line's rates and shares (`mobile/lib/counter.ts`, `counter.test.ts`). Open: the phone walk **(owner walks)**
- [x] Parity test: phone and server tax agree on random baskets. Both ends use `taxOf` and `lineWithTax` from `packages/core`: 2,000 random baskets priced and taxed as a phone does pass the server's check to the pesewa, with prices that hold the tax and with tax on top, exempt lines among them (`core/sale-record.test.ts`); 60 random baskets through the phone's own counter code, discounts and exempt products among them, do the same (`mobile/lib/counter.test.ts`); and a phone that pulled the rules sells with no network and the real API keeps the same tax, flagged for nobody (`tax/phone.e2e.test.ts`)

### 7.3 Rollups
- [x] Dirty-day marking from outbox, recompute job, four rollup tables. `daily_branch_rollup`, `daily_product_rollup`, `daily_staff_rollup` and `daily_tender_rollup` hold a branch's day: sales and what they came to, discount and tax, what was paid by what stands behind it (confirmed by the provider, the shop's own word, on credit), what was sold with its products named, what the goods cost where the cost is known and what those lines sold for, returns made that day, expenses, and sales to look at; then each item, each member and each way of paying. Nothing is counted up as it happens. The events that change a day (a sale completed, a return, products attached, an expense recorded, changed or deleted) are routed by the outbox to a job that marks the day in `rollup_dirty`: a sale on its business date, a return on the day it was made, an expense on the day it was spent. The `rollup-recompute` job, every 30 seconds, works each marked day out again whole from source, in a transaction that holds the mark. A day with nothing on it keeps no rows. `npm run rollups -w @omari/api` marks and works out every day, for a database that had sales before it had rollups (`modules/reports/rollups.ts`, `rollups.test.ts`: a seeded day against figures worked out by hand, a sale made offline two days ago changing that day and no other)
- [x] Nightly comparison with source, alert on difference. `rollup-check` works a sample of the newest days out again from source in one snapshot with what is kept. One that differs is reported and marked, so the job puts it right; it is never quietly corrected. A day waiting to be worked out is left alone
- [ ] Last-updated and device-not-synced notices

### 7.4 Reports
- [ ] Every report in design 7.24, on web, with app views for daily summary, sales, stock, and credit
- [ ] Verified and merchant-reported split on sales and payments. Product-detail coverage. Cost coverage
- [ ] Profit report stating what it cannot see
- [ ] PDF and CSV export, with a confirmation first. App print and share through `expo-print`
- [ ] Permission checks per report

### 7.5 Owner dashboard
- [ ] Web home: today, this month, low stock, expiring, exceptions, unsettled, devices needing attention
- [ ] All web management screens reviewed together for consistency

**Exit criteria:** every report equals a direct source calculation on the seeded scenario set, tested. A late offline sale changes the correct past day within a job cycle. A month's report for a busy merchant opens in under 2 seconds.

---

# Phase 8: Plans, subscriptions and platform fees

**Goal:** Omari can charge for itself, and missing a payment never endangers a merchant's records. Needs OPEN-1 from the client.

### 8.1 Plans
- [ ] `plan` as data, console screens, limits enforced on branches, staff and devices
- [ ] Platform fee rate per plan, feeding the attempt snapshot, replacing the Phase 4 placeholder
- [ ] Monthly SMS allowance

### 8.2 Subscriptions
- [ ] States per design 4.6. Trial. Monthly invoice, payment link by SMS, web payment
- [ ] Grace, `PAST_DUE`, `SUSPENDED`. Suspended turns off digital payments and campaigns, and keeps cash, credit, reading and export
- [ ] Operator manual payment and grants, with reasons
- [ ] Nothing in the iOS app links to purchase (design 11.5)

### 8.3 Revenue reporting
- [ ] Console figures: subscriptions, platform fees from settlements, SMS margin, by month
- [ ] Reconcile platform fees against provider settlements to Omari's account

**Exit criteria:** a suspended merchant can still sell for cash and export everything. Fees on the attempt, in the settlement and in the console agree in a live test. A plan change affects only new attempts.

---

# Phase 9: Pilot hardening, store release, live rehearsal

**Goal:** ready for real merchants and real money.

**Source gate:** "First pilot release: Stages 1 to 4, following partner validation in Stage 0."

### 9.0 Deployment **(owner calls it; client supplies accounts)**
Deferred from earlier phases. None of it starts until the owner says the project is deploying.
- [ ] Hosting accounts in the client's name, owner invited: Neon, server, Vercel, R2, Redis, Sentry, Expo, PostHog **(client)**
- [ ] Separate staging and production environments, managed secrets
- [ ] API and worker: deploy script, migration on deploy, staging then production
- [ ] Vercel project for `apps/web`. Host routing for `app.`, `console.`, `pay.` and the bare domain (design 3.5) in `src/proxy.ts`, once the domain exists (OPEN-6)
- [ ] Sentry on API, web and mobile, PostHog on web and mobile, with the client's accounts
- [ ] EAS cloud builds, the iPhone development build (`eas device:create`), and the walking skeleton on all three phones against staging

### 9.1 Hardening
- [ ] Load test at design 1.4's burst numbers on staging
- [ ] Security review of auth, tenancy, payment and upload paths. Fix findings
- [ ] Dependency audit, secret scan, least-privilege review of database roles
- [ ] Rate limits reviewed against real flows
- [ ] All monitors and alerts in design 13.2 firing in a staged test
- [ ] Sentry and logs verified free of phone numbers, tokens and Ghana Card data

### 9.2 Recovery
- [ ] Backup restored to a clean environment, timed and recorded
- [ ] All runbooks in design 13.3 written. Provider outage, wrong wallet and restore rehearsed
- [ ] Rollback plan for API, web and mobile, with EAS Update and a forced-update test

### 9.3 Store release **(owner, client)**
- [ ] Store listings, privacy policy URL, data safety and financial declarations
- [ ] Demo account pre-approved in production for review
- [ ] Android production release, then iOS. Android may lead if iOS review delays (risk in design 16.1)

### 9.4 Pilot operations **(client, owner)**
- [ ] Pilot targets confirmed, city and first merchants (OPEN-3)
- [ ] Merchant agreement version published, privacy notices live, DPC registration done
- [ ] Operators trained on console, verification, exceptions
- [ ] Merchant training material: how to check the name on a QR page, why Paid and Paid out differ, what Omari never asks
- [ ] Help screens in the app

### 9.5 Live rehearsal
- [ ] Design 14.4 run end to end with real money
- [ ] Full S1 to S21 pass recorded as the exit report

### 9.6 Pilot run
- [ ] First 3 to 5 merchants, flags on one at a time. Daily reconciliation by hand alongside the job
- [ ] Widen to 10 to 20 when a clean week passes
- [ ] Weekly measure against design 1.7, reviewed with the client

**Exit criteria:** source plan evaluation areas meet the agreed targets over the pilot period, or the owner and client agree what changes before more merchants join. Zero unexplained money differences at any point.

---

# Phase 10: Bank assessment access

**Goal:** a business can show a bank its record, on its own terms. Needs a bank and LEGAL-VERIFY on the Credit Reporting Act.

**Source gate:** "Pilot with a participating bank. Verify data completeness, access logs and permission boundaries."

### 10.1 Bank realm
- [ ] `bank`, `bank_user`, email, password and TOTP, onboarding by operators
- [ ] `(bank)` route group on `bank.<domain>`

### 10.2 Authorisation
- [ ] `data_authorization`: scope, period, step-up, revoke effective at once, expiry
- [ ] **INVARIANT (INV-16):** no authorisation, no read. Per-query check, adversarial test
- [ ] Owner sees every read

### 10.3 Reports
- [ ] Sales value, frequency, consistency, seasonality, inventory activity
- [ ] Verified, merchant-reported and business-supplied always separate, with refunds, reversals and adjustments identified, and a coverage statement
- [ ] No score, rating or recommendation (D22)
- [ ] Customer contacts excluded by default
- [ ] Watermarked exports, `report_access_log`, loan application reference
- [ ] Business-supplied documents with their own label

### 10.4 Bank fees
- [ ] Billing per the client's model (OPEN-1)

**Exit criteria:** S22 passes. A participating bank reviews real reports and records what is missing. Access logs are complete. Permission boundaries hold under the adversarial suite.

---

# Phase 11: Layer Two direct bank settlement

**Goal:** customer payments settle directly to a business's bank account.

**Source gate:** "Prove end-to-end bank receipts and reconciliation before enabling more businesses."

- [ ] Partner confirms collection and settlement route for each customer wallet network (a bank API alone does not create one)
- [ ] `settlement_account.kind = BANK`, verification through the bank, same change controls
- [ ] Bank adapter, receipt matching in reconciliation
- [ ] Per-business routing, new attempts only, with attempts keeping their snapshot
- [ ] Financing evidence gains bank receipt visibility

**Exit criteria:** end-to-end bank receipts reconcile to the pesewa for a controlled group before anyone else is enabled.

---

# Phase 12: Lending arrangements and expansion

**Goal:** agreed repayment features where partner APIs and mandates support them, and more capacity.

**Source gate:** "Validate mandate changes, repayment records, recovery procedures, load handling and production support."

- [ ] Only against a signed agreement between bank and business. Nothing here is built on assumption
- [ ] Mandate records, changes, repayment records, recovery procedures
- [ ] Added providers, capacity work based on observed load

---

# Tracks after the pilot

Order is set by the client with the owner, based on pilot learning.

| Track | Summary | Depends on |
|---|---|---|
| Marketplace | Public listings, orders, customer identity, delivery or pickup choice | Pilot learning, its own discovery and design pass |
| Recap Express | A separate project and codebase, its own design docs | Marketplace, or starts with in-person and phone sales |
| GhQR | Interoperable QR as another channel | An acquirer relationship held by the client |
| GRA E-VAT | Fiscal invoices through Docavra's adapter | GRA onboarding per merchant |
| Local languages | Twi, Hausa, Dagbani in the merchant app and USSD | Catalogue exists from day one |
| Bluetooth printers | Thermal receipts | A native module, tested per printer model |
| Cards | On the payment page | Adapter already supports it |
| Suppliers and payables | Supplier ledger | Free-text names already captured |
| Cash drawer | Shift cash counts | Pilot feedback |
| Automated identity checks | Ghana Card verification vendor | Volume (OPEN-7) |
| Faster payouts or direct-wallet route | If merchants reject next-day payout | Provider and telco partnerships |

---

# Cross-phase: things that must not be deferred

These are built in the phase that first needs them. Deferring any of them means retrofitting.

| Item | Built in |
|---|---|
| Tenant isolation with RLS and its guard | Phase 0 |
| Money and quantity types | Phase 0 |
| Audit | Phase 0, wired in from the first write |
| Idempotency | Phase 0 middleware, mandatory from the first money endpoint |
| Permission checks and the startup guard | Phase 1 |
| Device identity on every operation | Phase 1 |
| String catalogue for all UI text | Phase 0, even though only English ships |
| Sync operation versioning | Phase 3, from the first operation |
| Evidence classes | Phase 3, from the first tender |
| Stock movements as the source of truth | Phase 2 |
| Effective-dated settings for money | Phase 1 platform settings |
| API compatibility with old apps | Phase 0 rule, enforced from the first store release |

# Deferred, deliberately

Credit scoring (never, per D22). Marketplace. Delivery. GhQR. Cards. GRA submission. Printers. Supplier ledger. Production batches. Sub-recipes. Cash drawer reconciliation. Loyalty. Payroll. Live connections to phones. Certificate pinning. Table partitioning and read replicas. Local languages. Per-branch wallets. Automated ID checks.

Each is excluded from the pilot and none is precluded by the data model.
