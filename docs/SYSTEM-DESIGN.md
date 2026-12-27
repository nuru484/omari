# System Design: Omari

| Field | Value |
|---|---|
| Document | System Design Specification |
| Version | 0.1 (draft for owner and client review) |
| Status | Pre-implementation. Sections marked OPEN need a decision, and VERIFY and LEGAL-VERIFY facts need confirmation, before the affected module is built |
| Business owner | The client (name to be added) |
| Technical owner | Nurudeen Abdul-Majeed |
| Last updated | 9 November 2026 |
| Source documents | Omari App Concept Note; Omari Concept Architecture and Staged Development Plan; Recap Express Concept Note |
| Companions | `BUILD-PLAN.md` (what to build, in what order), `UI-SPEC.md` (shells, design system, page inventory) |
| Audience | The implementing developer, the AI coding agent, and the client's reviewer |

## How to read this document

Sections 1 to 6 are binding for every module. Section 7 is the per-module specification. Section 9 traces real scenarios end to end and is the acceptance reference: if the implementation cannot produce the exact state transitions in section 9, the implementation is wrong.

Four marker conventions are used throughout:

- **OPEN** means a decision is not yet made. Nothing marked OPEN may be hard coded around.
- **INVARIANT** means a rule the database or the domain layer must make impossible to violate. Not a validation message. A constraint.
- **VERIFY** means a provider fact taken from documentation, vendor material or secondary sources. It must be proven against the provider's sandbox or account manager in Phase 0 before code depends on it.
- **LEGAL-VERIFY** means the rule was written from general knowledge and must be confirmed by the client's lawyer before go live.

## Decisions register

The owner settled these in discovery on 9 November 2026. They are not reopened without the owner.

| # | Decision | Chosen | Consequence |
|---|---|---|---|
| D1 | Who owns Omari | The client owns the business. The owner is responsible for the code and may reuse Docavra modules | Accounts sit in the client's name. See 16.2 on recording this in the contract |
| D2 | Market | Ghana only | GHS only, one time zone, Ghanaian regulators. No multi-currency or per-country machinery |
| D3 | Layer One money route | Licensed aggregator with per-merchant split, paying out to each merchant's mobile money wallet | Omari never holds funds. Payout follows the provider's schedule, so it is not instant (1.10, 8.2) |
| D4 | Marketplace | After the pilot, as its own stage | Sale and customer records stay ready for it. Recap Express waits for it or starts with in-person and phone sales |
| D5 | Sale types | QR, USSD, cash and credit | Every sale moves stock and appears in reports. Evidence is labelled provider-verified or merchant-reported |
| D6 | Product detail | Basket or amount-only | Amount-only sales count in revenue, move no stock, and reports show the share of revenue without product detail |
| D7 | Merchant client | Native Android and iOS with Expo, built and tested as Laafia was | EAS development builds, Vitest on logic, walks on real phones. Adds iOS and store release beyond Laafia |
| D8 | Web surfaces | Operator console, owner and manager dashboard, customer payment page | Counter selling stays in the app. Owners use web for reports, products and bulk SMS |
| D9 | Offline | Cash sales, credit sales and lookup work offline. QR and USSD need a connection | Local store and sync engine from the first sale. Stock conflicts surface as flagged exceptions |
| D10 | Pilot merchants | General retail, pharmacies and chemical sellers, market traders, food vendors | The stock model covers all four. See the size warning in 15.3 |
| D11 | Stock depth | Variants and units, batches and expiry, barcodes and branch transfers, recipes and ingredients | All in the pilot. Recipes are sequenced last in the stock work |
| D12 | Profit | Cost prices and a simple expense log | Real profit reports. No supplier ledger or payables in the pilot |
| D13 | Verification | Trade first, verify within days (owner, 19 Dec 2026; was "full check before any use") | A business sells from sign-up; its verification details fall due after a few days, and mobile money is capped until an operator approves it (7.2) |
| D14 | Tax | Per-business tax settings on sales, receipts and a tax report. No GRA link | Rates are data. The GRA link can follow using Docavra's adapter |
| D15 | Revenue | Subscription, fee per digital payment, SMS credits, bank access fees | All four are modelled. Prices are data and belong to the client (OPEN-1) |
| D16 | Provider fee | Merchant absorbs | Reports show gross, provider fee, Omari fee and net per payment |
| D17 | SMS sender | Shared OMARI sender ID, then the merchant's own once approved | Messaging works on day one |
| D18 | Receipts | SMS with a receipt link, and sharing from the phone. No printers | Bluetooth printing is deferred past the pilot |
| D19 | QR | Web-link QR now, GhQR as a later stage | Per-sale QR and static counter QR both open the payment page |
| D20 | USSD | Shared code through a gateway | Customers need no smartphone. Adapter allows a dedicated code later |
| D21 | Bank partner | None yet, portal after the pilot | Consent and data model are designed now. No bank-specific format is assumed |
| D22 | Bank reports | Data only, no score | Sales patterns split by evidence class, with exports, access logs and revocation |
| D23 | Partner work | The client signs and owns, the owner supports | The owner supplies technical requirements and handles sandbox integration |
| D24 | Already in place | Client has a registered company, a payment provider account, Apple and Google accounts, and a lawyer | Phase 0 starts from these. The provider account is Paystack (owner, 9 Nov 2026) |
| D25 | Scale | 10 to 20 merchants in the pilot, about 1,000 a year later | Single primary Postgres is enough (1.4) |
| D26 | Team and date | The owner with Claude, no fixed date | Sequenced by acceptance gates, not calendar |
| D27 | Structure | One shared database with row-level security, one monorepo | Differs from Docavra on purpose (5.7) |
| D28 | Brand | "Omari" everywhere, fresh visual direction | `UI-SPEC.md` sets it. The Recap note's "OmaRi" is corrected when that project starts |

### Defaults applied without asking

These are reversible choices made to keep the design moving. The owner can overrule any of them.

| # | Default | Why |
|---|---|---|
| A1 | Marketing SMS requires opt-in | Act 843 is reported to require prior written consent for direct marketing (LEGAL-VERIFY, 1.8). Opting everyone in would put the client at risk. The concept note's stop option is kept as well |
| A2 | English only in the pilot, with all strings in a catalogue | Retrofitting a catalogue is costly, translating is not urgent. Twi, Hausa and Dagbani can follow pilot feedback |
| A3 | Returns are refunded by the merchant and recorded in Omari. Provider refunds are an operator action for exceptions | The money is in the merchant's wallet, not Omari's, and how refunds interact with splits is unconfirmed (VERIFY) |
| A4 | The payment page offers mobile money only | The concept note names QR and USSD over mobile money. Cards can be switched on later through the same adapter |
| A5 | Four fixed merchant roles: Owner, Manager, Cashier, Stock keeper | A small business will not configure roles. Fixed roles are simpler to test |
| A6 | One settlement wallet per business | Matches the concept note. Per-branch wallets can be added by extending `settlement_account` |
| A7 | Subscriptions and SMS credits are bought on web only | App store rules on digital purchases are a real risk (11.5). Selling physical goods through the app is not affected |
| A8 | Hosting pattern follows Docavra, in accounts owned by the client | Known to work and already runbooked |
| A9 | Paystack is the aggregator | Confirmed by the owner on 9 Nov 2026: the client's account is with Paystack. Docavra already has an adapter. Whether it passes 8.2 is still OPEN-2 |
| A10 | Stock cost is a moving weighted average per branch | Simple and defensible for small businesses. Batches record their own cost for reference only |
| A11 | Ingredient shortfalls never block a recipe sale, they flag | Kitchen counts are approximate, and the customer is waiting |
| A12 | An `EXTERNAL` tender records money received outside Omari, such as a direct MoMo transfer. It is merchant-reported | Without it merchants would record those as cash, which distorts reports |

---

# 1. Context and goals

## 1.1 The problem

Small Ghanaian businesses trade every day but struggle to keep organised trading records, and so struggle to show a bank what the business actually does. The failure modes are specific:

1. **No usable trading history.** Sales live in memory, exercise books and mobile money SMS. A loan application has little evidence behind it.
2. **Payment confirmation is weak.** A customer shows an SMS or a screen and walks away. The merchant finds out later whether the money came.
3. **Stock is a guess.** Nobody knows what is on the shelf, what was sold, what expired, or what went missing until a physical count.
4. **Sales and money are not connected.** A wallet statement says money arrived. It does not say what was sold.
5. **Customers are not reachable.** There is no list of who buys, so new stock, promotions and a change of location go unannounced.
6. **Credit sales are remembered, not recorded.** What each customer owes lives in a paper book, if anywhere.

## 1.2 What this system is

Omari lets a business sell, get paid, track stock and build a record a bank can trust. A merchant uses a native phone app at the counter and a web dashboard for reports and bulk work. A customer pays by scanning a QR code or dialling a USSD code, with no account and no app. Payments are collected by a licensed provider and paid out to the merchant's own wallet. Omari records the sale, the payment confirmation and the stock movement as one connected fact.

The product grows along two payment layers. **Layer One** pays out to the merchant's mobile money wallet. **Layer Two**, later, settles directly into a designated bank account. Everything except the payment connection stays the same across layers.

## 1.3 Commercial and operating model

The client owns the business and holds the relationships with providers, banks and regulators (D23). Omari earns from four streams (D15): a monthly subscription, a fee on each digital payment taken at source through the split, a margin on prepaid SMS credits, and, from the bank stage, fees paid by banks for authorised access. Prices are data, set by the client (OPEN-1).

**INVARIANT:** Omari holds no merchant funds. No table records a balance owed to a merchant by Omari. A merchant's money moves from customer to provider to merchant. Omari's fee is taken by the provider at source. SMS credits are a prepaid, non-transferable, non-withdrawable service allowance, not stored value (LEGAL-VERIFY).

## 1.4 Scale: an honest estimate

The figures below are design assumptions, not forecasts. They exist to show which architectural worries are not worth having.

| Measure | At about 1,000 active merchants |
|---|---|
| Sales | 40 per merchant per day gives 40,000 a day, about 14.6 million a year |
| Sale lines | 2.5 per sale gives 100,000 a day, with at least as many stock movements |
| Busiest hour | 20 percent of the day gives about 2.2 sales a second. Allow bursts of 25 |
| Digital payments | 40 percent of sales gives 16,000 attempts a day, each with two or three provider events |
| Sync traffic | 1,500 devices pulling every 5 minutes over a 10 hour day gives about 5 requests a second |
| SMS | 2 campaigns a month to 150 customers per merchant, plus receipts, gives roughly 550,000 messages a month |
| Data growth | About 30 GB a year before indexes |

The conclusion: a single primary Postgres, one API process with one or two replicas, and one worker are enough. Partitioning, read replicas and service separation are not needed in the first year, and nothing here precludes them. The real risks are correctness of money, reliability of sync on poor networks, and provider behaviour, not throughput.

## 1.5 In scope for the pilot

Merchant onboarding with full verification, staff, roles, branches and registered devices. Products, variants, selling units, barcodes, batches, expiry, recipes, stock receipts, adjustments, stocktakes and branch transfers. Basket and amount-only sales. Cash, credit, QR and USSD tenders, with offline cash and credit. The hosted payment page. Layer One settlement, reconciliation and exception handling. Customers, credit book, consent, SMS receipts, bulk SMS and SMS credits. Cost prices, expenses, tax settings, daily and monthly reports and profit. Subscriptions and platform fees. The operator console.

## 1.6 Explicitly out of scope for the pilot

Marketplace and customer accounts. Recap Express and delivery. Bank portal and Layer Two (designed, built after the pilot). Repayment and lending features. GhQR. Cards on the payment page. GRA E-VAT submission. Bluetooth printers. Supplier ledger and payables. Production batches (cooking 50 plates then selling them down). Cash drawer and shift reconciliation. Payroll. Loyalty programmes. Credit scoring, at any stage (D22). Regulated pharmacy workflows such as prescriptions; batches and expiry are stock features, not a pharmacy compliance system.

## 1.7 Success criteria

The concept note lists six pilot evaluation areas. Targets are proposed and the client confirms them before the pilot starts (OPEN-3).

| Area | Proposed target over 8 pilot weeks |
|---|---|
| Payment reliability | At least 98 percent of attempts the customer approved reach a final state within 5 minutes |
| Transaction completeness | Every provider-confirmed payment matches an Omari record within 24 hours, with zero duplicate sales or stock deductions |
| Stock accuracy | At least 90 percent of counted lines within tolerance at the second stocktake |
| Merchant usage | At least 70 percent of pilot merchants record sales on 5 or more days a week by week 8 |
| Customer messaging | At least 90 percent of accepted SMS delivered, and every opt-out honoured within one send cycle |
| Usefulness to financing | At least one bank officer reviews a sample report and records what is missing |

## 1.8 Regulatory drivers

Every row is LEGAL-VERIFY. The client's lawyer confirms each in Phase 0 and the answer is recorded here.

| Authority or law | What it drives in this design | Question for the lawyer |
|---|---|---|
| Bank of Ghana, Payment Systems and Services Act 2019 (Act 987) | Whether a non-custodial software layer on a licensed aggregator needs its own licence or registration. Reported tiers include Enhanced, Medium and Standard PSPs, and a Payment and Financial Technology Service Provider designation | **Answered 9 Nov 2026:** no licence is needed for this model (owner, for the client). Revisit if Omari ever holds funds, or at the lending stage |
| Data Protection Commission, Data Protection Act 2012 (Act 843) | Registration of Omari as a controller. Consent for direct marketing, reported as section 40. Who is controller for a merchant's customer list | Registration category. Controller and processor split. Confirm the section and the form of consent. A replacement bill was reported in consultation in late 2025: check its status |
| Anti-Money Laundering Act 2020 (Act 1044) | Merchant checks, records and suspicious activity | Is Omari an accountable institution, or does the provider carry this? |
| Electronic Transactions Act 2008 (Act 772) | Electronic consent, SMS receipts, electronic records as evidence | Are the consent records adequate? |
| Credit Reporting Act 2007 (Act 726) | Sharing trading history with banks in the bank stage | Does authorised sharing make Omari a data provider or a credit bureau? |
| National Communications Authority, Electronic Communications Act 2008 (Act 775) | USSD short codes and sender IDs | Does a shared code from a gateway need anything from the client directly? |
| Ghana Revenue Authority, VAT Act 2013 (Act 870) | Tax settings and receipt content for VAT-registered merchants | What must a receipt show when no fiscal device is used? |
| Cybersecurity Act 2020 (Act 1038) | Security obligations for a payment-adjacent service | Does any licence or registration apply? |
| Bank of Ghana data and outsourcing rules | Where payment data may be hosted | Is local hosting required for this category? If yes, the Neon and hosting choice in 3.2 changes (OPEN-4) |

## 1.9 Assumptions

1. Merchants have a smartphone that can run a current Expo build. Customers may not, which is why USSD exists.
2. A business's wallet is able to receive its daily volume. Wallet limits are a real question (VERIFY, 8.2 item 12).
3. The provider's webhooks arrive eventually but can be duplicated, delayed or lost. The status query is the backstop.
4. Phones lose connectivity for hours, have wrong clocks, and get stolen.
5. A shop phone may be shared by several staff.
6. The pilot runs with close support: operators can phone every merchant.

## 1.10 Gaps found in the source documents

| Gap | Resolution |
|---|---|
| The concept note says payments settle "directly" into the merchant's wallet. The aggregator route (D3) passes through the provider, then pays out | Omari still never holds funds. The merchant sees Paid when the provider confirms the payment, and a separate Paid out state when settlement is confirmed. Client messaging must not promise instant wallet credit |
| The Recap note assumes an "OmaRi marketplace". The Omari documents never mention one | Post-pilot stage (D4). Recap note to be corrected when that project starts |
| Neither Omari document covers cash or credit sales, yet stock and reports depend on them | In scope with evidence labels (D5) |
| The architecture doc requires the destination to be stored on each payment "so account changes cannot redirect pending payments". With subaccounts, the provider pays whatever the subaccount holds at settlement time | Subaccounts are never edited. A new wallet means a new subaccount (7.12, INV-8) |
| A basket is assumed for every sale | Amount-only sales allowed (D6) |
| No revenue model is stated | Four streams (D15) |

---

# 2. Users and roles

## 2.1 Actors

| Actor | Where they work | What they do |
|---|---|---|
| Customer | Browser or feature phone, no account | Pays by QR or USSD, gets a receipt, opts in or out of messages |
| Owner | App and web | Everything for their business, including settlement wallet, staff and subscription |
| Manager | App and web | Runs branches: stock, reports, returns, campaigns, approvals |
| Cashier | App | Sells, takes payments, adds customers, records credit repayments |
| Stock keeper | App | Receives stock, counts, transfers. Does not sell by default |
| Operator: Verification | Console | Reviews businesses and settlement wallet changes |
| Operator: Finance | Console | Reconciliation, payment exceptions, provider refunds |
| Operator: Support | Console | Reads merchant records with a stated reason, helps merchants, cannot change money |
| Operator: Admin | Console | Plans, settings, operators, suspensions |
| Bank user (bank stage) | Bank portal | Reads reports for businesses that authorised that bank |
| System | Worker | Expiry, status queries, reconciliation, sending |

## 2.2 Role and permission model

Merchant roles are fixed (A5), and what each allows is the owner's to change (6.3). A staff member holds one role per business, scoped to all branches or to named branches. A person can work for more than one business under one login. Permission constants are declared per module and enforced in the use case; the catalogue is in Appendix A. Cost prices, profit and supplier notes are visible only to Owner and Manager, and are never sent to a Cashier's phone: hiding them in the UI is not enough.

Operator roles are data-driven as in Docavra's console, because the client's team will change shape. Approving a wallet change and initiating a provider refund both need a second operator (maker and checker) once the client has more than one operator (OPEN-5).

## 2.3 Access defaults

A new staff member sees only their branches. Actions a user cannot take are absent, not disabled. A suspended business can read and export its records, and cannot start digital payments or send campaigns. A suspended staff member's sessions and device access end at the next contact, and an already queued offline sale is held for manager review, not lost.

---

# 3. Deployment and tenancy

## 3.1 Topology

One deployment, one database, all businesses in it. This is the main departure from Docavra, which gives each firm its own database. A law firm's fees can carry a dedicated database. A market trader's cannot, and operator reconciliation needs to read across all merchants (5.7).

Isolation comes from two layers working together (3.6): every tenant table carries `business_id`, and Postgres row-level security enforces it even if a query forgets.

## 3.2 Runtime components

| Component | Technology | Notes |
|---|---|---|
| Merchant app | Expo, React Native, Expo Router, TypeScript | Android and iOS. Local encrypted store through `expo-sqlite` with SQLCipher, as in Laafia |
| Web application | Next.js App Router, TypeScript, RTK Query, Tailwind, the Docavra component kit | Owner dashboard, operator console, payment page, legal pages, and later the bank portal, as route groups with separate auth realms |
| API service | Node 24, TypeScript, Express 5, Zod, Prisma with `@prisma/adapter-pg` | Owns all business logic, writes and authorisation |
| Worker | Same codebase, different entrypoint, BullMQ | Provider events, status queries, expiry, reconciliation, SMS, rollups. Single-instance schedules written at start, as Docavra does |
| Database | PostgreSQL 17+ on Neon (`transaction_timeout`) | One primary. The API connects through the pooler in transaction mode; migrations use the direct URL (3.8) |
| Queue and cache | Redis | Queues, rate limits and short caches only. Sessions live in the database. A Redis flush must not log anyone out or lose a payment |
| Object storage | Cloudflare R2 behind a `FileStorage` adapter | Private verification documents with short presigned URLs. Product images on a separate public prefix, resized by `sharp` |
| SMS | Frog primary, Arkesel failover (Docavra's `sms.ts`) | OTP, receipts, reminders, campaigns |
| USSD | Shared code through a gateway (Hubtel or Arkesel, chosen in Phase 0) | A small adapter over their callback format |
| Payments | Licensed aggregator through an adapter | Reference is Paystack (A9) |
| Push | Expo notifications over FCM and APNs | Payment confirmation and alerts. Never the only signal: the app also polls |
| Email | Resend | Operators and bank users. Merchants are phone-first and email is optional |
| Errors and analytics | Sentry on API, web and mobile. PostHog on web and mobile, with no personal data | |
| Hosting | API and worker in Docker on a server managed with Dokploy, with a stable outbound IP. Web on Vercel | Docavra's pattern (A8), in client-owned accounts. OPEN-4 may change the region |

## 3.3 Repository

One npm workspaces monorepo (D27), on Laafia's layout. The reason is the phone: sale totals, tax rounding, quantity arithmetic and validation run offline on the device and again on the server, and they must be the same code.

```
omari/
  apps/
    api/        Express API, worker, Prisma schema, migrations, seeds
    web/        Next.js: (owner) (console) (pay) (legal), later (bank)
    mobile/     Expo merchant app
  packages/
    core/       Zod contracts, money, quantity, sale totals, tax, state machines, codes
  docs/         SYSTEM-DESIGN.md, BUILD-PLAN.md, UI-SPEC.md
```

`packages/core` is pure TypeScript with no Node or React Native imports, because it runs under Hermes on the phone. It is the only shared code. It uses Zod 4 everywhere.

## 3.4 Environments

| Environment | Purpose | Payments | Data |
|---|---|---|---|
| local | Development | In-memory provider with scripted scenarios | Seeded synthetic data |
| staging | Pre-release verification and real-phone walks | Provider sandbox | Synthetic only |
| production | Live merchants | Live keys | Real |

Secrets live in the host's environment, never in the repository, the app bundle or logs. Each environment has its own Neon project, Redis, R2 buckets, provider keys, Expo channel and app identifier suffix, so a staging build can never reach production.

## 3.5 Hostnames

The domain is OPEN-6, and it should be short, because payment links travel in SMS and shorter URLs make cleaner QR codes.

| Host | Serves |
|---|---|
| `api.<domain>` | API and provider webhooks |
| `app.<domain>` | Owner and manager dashboard |
| `console.<domain>` | Operator console |
| `pay.<domain>` | Payment pages, receipts, opt-out links |
| `bank.<domain>` | Bank portal (bank stage) |
| `<domain>` | Landing and legal pages. Store listings need a privacy policy URL |

## 3.6 Tenant isolation

1. Every tenant table has `business_id NOT NULL`, is covered by a composite primary or unique key `(business_id, id)`, and references other tenant tables by composite foreign key. A row in one business cannot point at a row in another, by constraint.
2. Row-level security is enabled and forced on every tenant table, with a policy of `business_id = current_setting('app.business_id')::uuid`.
3. Migrations run as `omari_owner`. The API connects as `omari_app`, which has no `BYPASSRLS`. A tenant use case opens a transaction and calls `set_config('app.business_id', $1, true)`, which is transaction-scoped and therefore safe through the pooler.
4. Operator paths use `withOperatorScope`, on a separate `omari_ops` role with `BYPASSRLS`. It requires an operator session and writes an audit event for reads of merchant records.
5. Unauthenticated entry points (payment token, USSD merchant code, provider webhook) use a narrow lookup that returns only the `business_id`, then proceed under normal tenant scope. A person listing their own memberships at sign-in goes through a second policy on `membership`, keyed on `app.person_id`, which exposes nothing else.
6. A CI guard fails the build if any table with a `business_id` column lacks a forced RLS policy, or if any Prisma call runs outside a scoped transaction in tenant modules.

**INVARIANT:** a request from business A cannot read or write a row of business B, even with a bug in the query. The adversarial suite in 14.3 proves this per table.

## 3.7 Mobile distribution

| EAS profile | Use | Distribution |
|---|---|---|
| `development` | Dev client against a local or staging API (`expo start --dev-client --lan`) | Internal. iPhones must be registered with `eas device:create` |
| `preview` | Standalone build against staging, for pilot rehearsals | Internal APK and ad hoc iOS |
| `production` | Store builds | Google Play and the App Store, under the client's accounts (D24) |

Builds run in EAS cloud, so no Mac or Android Studio is needed. JavaScript fixes ship through EAS Update on a per-version channel. A native dependency change needs a new build. Low-end Android comes first, following Laafia: minimum SDK 24, Hermes, `arm64-v8a` and `armeabi-v7a` only, virtualised lists, `allowBackup: false`.

## 3.8 Releases and compatibility

The phone changes everything about release safety. A server can be updated in a minute. An installed app can stay old for weeks, and can hold queued offline operations written by an old version.

- The API is versioned at `/v1` and changes additively. Removing a field is a two-release process.
- Sync operations carry a schema version. The server keeps accepting every operation version that a still-permitted app can hold. Old versions are upgraded to the current shape on arrival by a pure function in `packages/core`.
- The API reports a minimum app version. Below it, the app blocks new digital sales and prompts an update, but still pushes its queue. A sale recorded offline is never stranded by a forced update.
- Database migrations follow expand, migrate, contract. Nothing is dropped in the release that stops using it. Migrations run through the direct connection, under a lock, before the new API starts.
- Riskier features ship dark behind per-business flags, for small pilot groups first.

## 3.9 Operator access

Operators read merchant records only through console screens, with a stated reason for sensitive reads, all audited. There is no shared login or "view as merchant" that can act. A merchant can see in their own audit view that an operator read their records. Break-glass database access is held by named people only and logged (OPEN-5).

## 3.10 Reuse from Docavra and Laafia

Modules are copied in and adapted, not shared by a package, because Omari is a separate client codebase. Appendix F lists them. Copied code must lose its Docavra and Laafia identifiers. Tenancy is not reused: Docavra's per-firm database and control plane are replaced by 3.6.

---

# 4. Domain model

## 4.1 Ubiquitous language

| Term | Meaning |
|---|---|
| Business | The merchant as a legal or trading entity. The tenant |
| Branch | A place the business sells from and holds stock in. Every business has at least one |
| Staff member | A person's role at a business, with branch scope |
| Device | A phone registered to a business and branch. Offline work belongs to a device |
| Settlement account | A verified payout destination, a wallet now, a bank account in Layer Two. Immutable once linked to the provider |
| Product | What the merchant calls the thing: "Milo". Has one or more variants |
| Variant | A stockable version: "Milo 400g". A product with no options still has one variant, hidden in the UI |
| Selling unit | How a variant is sold: piece, carton of 24, cup. Carries a factor to the base unit, a price and optionally a barcode |
| Base unit | The smallest unit stock is counted in for a variant |
| Batch | A lot of a variant with a batch number and expiry date. Optional per product |
| Recipe | Ingredients a made-to-order product consumes when sold. Versioned |
| Stock position | On-hand and reserved quantity of a variant at a branch. The lock point for stock changes |
| Stock movement | One append-only change to stock. The source of truth |
| Reservation | Stock held for a sale awaiting digital payment |
| Sale | A transaction with a customer. Basket or amount-only |
| Tender | One way part of a sale is paid: cash, credit, QR, USSD or external transfer |
| Payment attempt | One request to the provider to collect money. A tender can have several, one live at a time |
| Provider event | A raw notification from the provider, stored before it is acted on |
| Evidence class | `PROVIDER_VERIFIED` or `MERCHANT_REPORTED`. Fixed when a record is created |
| Paid | The provider confirmed the customer's payment |
| Paid out | The provider confirmed it settled to the merchant's destination. Different from Paid |
| Exception | A payment or reconciliation case a person must resolve |
| Customer | A person a business has sold to. Belongs to that business only |
| Credit account | What a customer owes a business, as a ledger of entries |
| Consent | A customer's recorded choice about marketing messages from one business |
| Merchant code | A 7-digit number with a check digit that identifies a business on USSD |
| Sale code | A 6-digit number that identifies one open sale on USSD |
| Pay token | The unguessable value in a QR code or payment link |

## 4.2 Aggregates and consistency boundaries

| Aggregate | Root | Contains | Notes |
|---|---|---|---|
| Business | `business` | Verification case, settings | Status gates everything |
| Settlement | `settlement_account` | Checks, provider payee code | Immutable after activation |
| Catalogue | `product` | Variants, selling units, prices, recipes | Prices are snapshotted on sale lines |
| Stock | `stock_position` | Batch positions | Movements are appended in the same transaction |
| Sale | `sale` | Lines, tenders, line allocations | Immutable once completed |
| Payment | `payment_attempt` | Provider references, fee snapshot | State machine in 4.6 |
| Credit | `customer` | `credit_entry` rows | Balance equals the sum of entries |
| Campaign | `campaign` | Recipients | Credit held per campaign |
| SMS credits | `sms_credit_account` | `sms_credit_entry` rows | Balance never negative |

**Completing a sale is the one transaction that crosses aggregates:** payment attempt, sale, stock positions, movements, credit entries, outbox and audit commit together or not at all. Locks are always taken in the order attempt, sale, stock positions sorted by variant id, customer, to prevent deadlock.

## 4.3 Core entity relationships

```
business
  |-- verification_case -- verification_document
  |-- settlement_account (one ACTIVE at a time; retired rows stay for history)
  |-- branch
  |     |-- static_pay_code (QR and USSD entry for this branch)
  |     |-- device -- sync_op
  |     |-- stock_position (branch + variant) -- stock_batch_position
  |     |-- stock_movement (append-only)
  |     |-- stock_transfer -- stock_transfer_line
  |     `-- stocktake -- stocktake_line
  |-- membership (person + role + branch scope)
  |-- product -- variant -- selling_unit
  |              `-- batch
  |   `-- recipe -- recipe_version -- recipe_component (ingredient variant)
  |-- customer -- credit_entry
  |            `-- consent_event
  |-- sale
  |     |-- sale_line -- sale_line_allocation (batch, movement)
  |     |-- sale_tender -- payment_attempt -- provider_event (by reference)
  |     |                                 `-- settlement_item -- settlement_batch
  |     |-- sale_return -- sale_return_line
  |     `-- receipt
  |-- payment_exception
  |-- campaign -- campaign_recipient
  |-- sms_credit_account -- sms_credit_entry
  |-- expense
  |-- tax_rule
  |-- subscription -- subscription_invoice
  `-- audit_event

person (global login, phone-first; memberships connect it to businesses)
bank -- bank_user; business -- data_authorization -- bank     (bank stage)
```

Every arrow between tenant tables is a composite foreign key that includes `business_id`.

## 4.4 Invariants

The database or the domain layer makes these impossible to violate. Each has a negative-path test (14.3).

| # | Invariant | Enforced by |
|---|---|---|
| INV-1 | Omari holds no merchant funds | No such table exists. Review rule |
| INV-2 | A row of one business cannot be read, written or referenced by another | RLS plus composite foreign keys |
| INV-3 | A completed sale, its lines and its tenders never change. Corrections are returns, entries or adjustments | No `UPDATE` grant on money columns after completion, trigger on `status` |
| INV-4 | `stock_position.on_hand` equals the sum of its movements | Same transaction, movements append-only, nightly check |
| INV-5 | One confirmed payment completes its sale once. Duplicates change nothing | Unique `(provider, event_id)`, status guard, unique source key on movements |
| INV-6 | A tender has at most one live attempt | Partial unique index on `tender_id` where status is `CREATED`, `PENDING` or `UNKNOWN` |
| INV-7 | Only an authenticated provider event or a status query can mark an attempt succeeded. Redirects, phones and customer pages cannot | Only the payments module can write that status |
| INV-8 | A payment attempt's destination never changes. A settlement account linked to the provider is never edited | Snapshot columns, trigger, and no update path to the provider |
| INV-9 | Evidence class is set at creation and never changes. Cash, credit and external transfers can never be `PROVIDER_VERIFIED` | Check constraint on method and class, no update grant |
| INV-10 | A customer without current consent gets no marketing SMS | Checked when recipients are built and again at send |
| INV-11 | A credit balance equals the sum of its entries. Entries are append-only | Same transaction, nightly check |
| INV-12 | An amount mismatch never completes a sale | Domain rule, tested per scenario |
| INV-13 | A late success is never silently completed and never dropped | Becomes a `payment_exception` |
| INV-14 | The SMS credit balance is never negative | Row lock and check constraint |
| INV-15 | A business that may not trade cannot create a sale or a payment: one whose verification details are overdue, or that is `REJECTED`, `SUSPENDED` or `CLOSED` | Use case guard (`requireTrading`) and a check at the sync gate |
| INV-16 | Bank users reach a business's data only under an active authorisation, and customer contact lists are never included by default | Authorisation check per query, audited (bank stage) |
| INV-17 | Audit events are append-only | No `UPDATE` or `DELETE` grant to `omari_app` |
| INV-18 | Money is integer pesewas and quantity is integer thousandths. No floating point anywhere | Types in `packages/core`, `BIGINT` columns, lint rule on `parseFloat` and `toFixed` in money paths |

## 4.5 Core records

Only the hardest tables are spelled out. The rest appear under Data in section 7.

**`sale`:** `id` (UUIDv7, may be client generated), `business_id`, `branch_id`, `number`, `kind` (`BASKET`, `AMOUNT_ONLY`), `source` (`STAFF`, `CUSTOMER_INITIATED`), `status`, `customer_id`, `subtotal`, `discount`, `tax`, `total` (pesewas), `created_by`, `device_id`, `occurred_at`, `received_at`, `business_date`, `expires_at`, `completed_at`, `flags`, `version`.

**`sale_line`:** `sale_id`, `variant_id`, `selling_unit_id`, `name_snapshot`, `quantity`, `base_quantity` (thousandths), `unit_price`, `discount`, `tax_snapshot`, `line_total`, `cost_snapshot`, `recipe_version_id`.

**`sale_tender`:** `sale_id`, `method` (`CASH`, `CREDIT`, `QR`, `USSD`, `EXTERNAL`), `amount`, `evidence_class`, `status` (`PENDING`, `CONFIRMED`, `ABANDONED`). `EXTERNAL` records money the merchant received outside Omari, typically a direct MoMo transfer to their number. It keeps merchants from recording those as cash.

**`payment_attempt`:** `tender_id`, `purpose` (`SALE`, `CREDIT_REPAYMENT`), `provider`, `request_reference` (unique), `provider_reference` (unique per provider when present), `channel` (`QR_DYNAMIC`, `QR_STATIC`, `USSD`, `LINK`), `payer_msisdn`, `payer_network`, `amount`, `status`, `failure_code`, `settlement_account_id` and `provider_payee_code` (destination snapshot), `platform_fee`, `provider_fee`, `net_amount`, `initiated_at`, `confirmed_at`, `confirmed_via` (`EVENT`, `STATUS_QUERY`, `RECONCILIATION`), `settlement_status` (`UNSETTLED`, `SETTLED`, `MISMATCH`), `version`.

**`provider_event`:** `provider`, `event_id`, `kind`, `reference`, `signature_verdict`, `raw_body`, `received_at`, `processed_at`, `processing_error`. Unique `(provider, event_id)`. Stored before anything acts on it. Global, not tenant scoped, because the tenant is not known until it is parsed.

**`stock_movement`:** `branch_id`, `variant_id`, `batch_id`, `type`, `quantity` (signed thousandths of the base unit), `unit_cost`, `source_type`, `source_id`, `source_line_id`, `reason`, `actor_id`, `device_id`, `occurred_at`, `recorded_at`. Types: `OPENING`, `RECEIPT`, `SALE`, `RECIPE_CONSUMPTION`, `RETURN`, `ADJUSTMENT`, `STOCKTAKE`, `TRANSFER_OUT`, `TRANSFER_IN`, `EXPIRY_WRITE_OFF`. Unique on `(business_id, source_type, source_line_id, type, variant_id, batch_id)` with nulls not distinct, so reprocessing cannot deduct twice.

## 4.6 Lifecycle state machines

Transitions not listed are forbidden, and enforced by the domain layer and `packages/core`.

**Business:** `DRAFT -> SUBMITTED -> IN_REVIEW -> APPROVED`. `IN_REVIEW -> NEEDS_INFO -> SUBMITTED`. `DRAFT | SUBMITTED | IN_REVIEW | NEEDS_INFO -> REJECTED`. `DRAFT` is a business that trades and has not sent its verification details yet (7.2). `APPROVED <-> SUSPENDED`. `APPROVED -> CLOSED`, with records kept under the retention schedule. An application is withdrawn the same way: `DRAFT`, `SUBMITTED`, `IN_REVIEW` and `NEEDS_INFO` can each become `CLOSED` at the owner's request. A suspended or rejected business cannot be closed by its owner.

**Settlement account:** `PENDING_CHECKS -> PENDING_REVIEW -> ACTIVE -> RETIRED`. `PENDING_REVIEW -> REJECTED`. One `ACTIVE` per business, by partial unique index.

**Sale:** `AWAITING_PAYMENT -> COMPLETED`, `AWAITING_PAYMENT -> EXPIRED`, `AWAITING_PAYMENT -> CANCELLED`. Sales paid wholly by cash, credit or external transfer are created directly as `COMPLETED`. `EXPIRED -> COMPLETED` happens only by resolving a late-success exception.

**Payment attempt:** `CREATED -> PENDING -> SUCCEEDED | FAILED`. `PENDING -> UNKNOWN` when a status query cannot answer. `UNKNOWN -> SUCCEEDED | FAILED`. `CREATED -> FAILED` when the provider call is refused outright. `CREATED -> UNKNOWN` when the call times out or the process crashes. An authenticated event may also move `CREATED` straight to a final state, because a webhook can beat the provider's own HTTP response. `SUCCEEDED -> REVERSED`. `FAILED -> SUCCEEDED` is allowed only from an authenticated event or status query, always raises an exception and an alert, and never completes the sale by itself.

**Settlement status** runs independently: `UNSETTLED -> SETTLED | MISMATCH`, and `MISMATCH -> SETTLED` on operator resolution.

**Stock transfer:** `DRAFT -> SENT -> RECEIVED`. `DRAFT -> CANCELLED`. `SENT -> CANCELLED` by a manager, which returns the stock to the source.

**Stocktake:** `COUNTING -> IN_REVIEW -> POSTED`. `COUNTING | IN_REVIEW -> CANCELLED`.

**Exception:** `OPEN -> RESOLVED`, with a resolution code, actor and reason. `OPEN -> ESCALATED -> RESOLVED`.

**Campaign:** `DRAFT -> SCHEDULED -> SENDING -> SENT`. `SENDING <-> PAUSED`. `DRAFT | SCHEDULED | PAUSED -> CANCELLED`.

**Campaign recipient:** `QUEUED -> ACCEPTED -> DELIVERED | UNDELIVERED`. `QUEUED -> SKIPPED` if consent was withdrawn. `QUEUED -> FAILED`.

**Device:** `PENDING -> ACTIVE -> REVOKED`.

**Sync operation (on the server):** `APPLIED`, `DUPLICATE`, `HELD` (needs a person), `REJECTED`.

**Subscription:** `TRIAL -> ACTIVE -> PAST_DUE -> SUSPENDED -> ACTIVE`. Any state `-> CANCELLED`.

**Data authorisation (bank stage):** `REQUESTED -> ACTIVE -> REVOKED | EXPIRED`.

## 4.7 Numbering and identity

| Identifier | Form | Rule |
|---|---|---|
| Record ids | UUIDv7 | Generated on the phone for sales and sync operations, so a retry is the same record. The server rejects timestamps far from the received time |
| Sale number | `<device code>-<counter>`, such as `K7-000123` | Unique per business. Issued offline by the device. Gaps are allowed. Whether VAT-registered merchants need gapless receipts is LEGAL-VERIFY |
| Merchant code | 7 digits, the last a Luhn check digit | Global. A typo fails the check before any lookup. Numeric, for a phone keypad |
| Sale code | 6 random digits | Unique among a business's open sales. Lives only while the sale is `AWAITING_PAYMENT`. Attempts are rate limited per session and per merchant code |
| Pay token | 128 random bits, base62 | Per sale, or per branch for static QR. Static tokens can be rotated |
| Receipt token | 128 random bits, base62 | Opens a receipt page. The page shows a partial phone number only |
| Request reference | `omr_<attempt id>` | Sent to the provider, unique per attempt |

---

# 5. Architecture

## 5.1 Layering

The API follows Docavra's four layers with strictly one-directional dependencies, enforced by dependency-cruiser in the pre-commit gate.

```
HTTP layer      routes, middleware, request/response mapping, OpenAPI
   |            no business logic, no direct database access
   v
Application     use cases. One file per use case. Orchestrates domain + repositories.
   |            Owns the transaction boundary. Emits domain events.
   v
Domain          entities, policies, calculations. Pure TypeScript.
   |            No Prisma import. Rules the phone also needs live in packages/core.
   v
Infrastructure  Prisma repositories, gateways, storage, SMS, queue.
```

## 5.2 Module structure

```
apps/api/src/
  modules/
    identity/ businesses/ verification/ staff/ devices/
    catalogue/ stock/ sales/ sync/
    payments/ settlement/ pay-pages/ ussd/ reconciliation/
    customers/ credit/ messaging/ sms-credits/
    expenses/ tax/ reports/ plans/ notifications/
    console/
      <each module>: routes.ts, <use-case>.usecase.ts, domain/, infra/,
                     schemas.ts, events.ts, permissions.ts, __tests__/
  platform/
    auth/ authz/ audit/ outbox/ jobs/ storage/ sms/ mail/ config/ errors/ db/
    gateways/ money/ logging/ flags/
```

Modules talk through another module's facade or through domain events, never by importing its repository. `payments` calls `sales.completeFromPayment()`, it does not write to `sale`.

## 5.3 Request lifecycle

1. Request id assigned and bound to the async context.
2. Rate limit per IP, per person and per device. A browser's calls arrive through the web, so the web names the visitor's address and proves itself with a key both sides hold (`WEB_PROXY_KEY`); the API believes no one else who names one.
   Signing in on the web, to the console, and asking for a sign-up code from a browser also pass Cloudflare Turnstile when its keys are set (`TURNSTILE_SECRET_KEY` here, `NEXT_PUBLIC_TURNSTILE_SITE_KEY` on the web), and every public form carries a field only a script fills.
3. Session resolution. App: bearer access token. Web: cookie to session record. Realm enforced by token audience.
4. Business and branch context resolved from the path and checked against the person's membership.
5. Zod validation of params, query and body. Unknown keys rejected.
6. Authorisation in the use case. A route with no declared permission fails closed at startup.
7. Use case runs inside a transaction that first sets `app.business_id`. No external call happens inside it.
8. Domain events and the audit entry commit in the same transaction.
9. Response serialised through a Zod response schema, which removes fields the role may not see.
10. Errors mapped to the stable error envelope (6.15).

## 5.4 Background processing

BullMQ over Redis. Postgres stays authoritative: every job can be rebuilt from the outbox or a sweep, so a Redis flush loses time, not data.

| Queue | Work | Retry | On permanent failure |
|---|---|---|---|
| `provider-events` | Process stored webhook events | 10, exponential to 24 h | Dead letter and loud alert. **Never silently dropped** |
| `payments` | Dispatch USSD-triggered charges, status queries on pending and unknown attempts, sale expiry | 10, exponential | Dead letter, alert, the sweep retries |
| `reconciliation` | Import provider transactions and settlements, match, raise exceptions | 5 | Alert to finance operators |
| `sms` | OTP, receipts, reminders | 5, with provider failover | Marked failed. OTP failure shows in the app |
| `campaigns` | Build recipients, send in throttled batches, process delivery reports | 5 per batch | Campaign paused, owner and operator told |
| `rollups` | Recompute report days marked dirty | 3 | Stale banner in reports, alert |
| `notifications` | Push and in-app notifications | 5 | In-app record remains |
| `maintenance` | Invariant checks, retention, backup verification, subscription dunning | 1 | Alert |

**The database sleeps when nobody is using Omari** (`platform/wake.ts`). Neon bills the hours a database is awake and puts it to sleep after five minutes with no queries, so no timer may ask it anything round the clock. Every request notes in Redis that Omari is in use, for twenty minutes. While it is, the frequent jobs (queued SMS, USSD charges, payment sweeps, rollups and the like) keep their own pace; otherwise only the first firing of each hour runs, to catch what was left. Hourly and nightly jobs run at fixed times, hourly on the hour and nightly at 02:00 in Accra, so they share one waking. A new frequent job is written with `every`, which does this by itself, and a health check asks `/health`, never `/ready`.

Completing a sale from a provider event runs in the worker with actor `SYSTEM` and a reference to the event. It calls the same use case as everything else, under the same invariants.

## 5.5 Read models

Reports read from rollups, because a merchant's month is thousands of rows on a phone-sized request. Offline sales arrive late, so rollups cannot be incremental counters: any change marks `(business_id, branch_id, business_date)` dirty, and the job recomputes that whole day from source. This is idempotent and heals itself. Reports show when they were last updated, and warn when a device has not synced that period.

Tables: `daily_branch_rollup`, `daily_product_rollup`, `daily_staff_rollup`, `daily_tender_rollup`. A nightly job compares a sample of days with source and alerts on any difference.

These are always read live: payment status, stock position, credit balance, SMS credit balance.

## 5.6 Client architecture

**Mobile** (`apps/mobile/src`), on Laafia's layout:

```
app/         Expo Router routes
features/    screens and flows by area
lib/db/      SQLCipher open, migrations, raw SQL repositories
lib/sync/    operation queue, push, pull, backoff
lib/api/     RTK Query base with token refresh, for online-only data
lib/session/ device activation, PIN, biometrics, SecureStore
ui/          kit, theme, text, toast
```

One rule keeps this simple: **an entity has one data path.** Synced entities (products, prices, customers, stock positions, open credit balances, local sales) are read only from SQLite. Online-only data (reports, campaigns, staff, settings, verification) goes only through RTK Query. Digital sale creation is an online API call. No screen writes SQL directly. Android vendors kill background work, as Laafia learned on Transsion phones, so sync runs on foreground, on reconnect, after each sale and every 5 minutes while open. It never depends on background execution.

**Web** follows Docavra's frontend architecture: App Router, RTK Query as the only browser data access, tag-based invalidation, permission-aware UI as convenience only, no optimistic updates on anything financial. Route groups `(owner)`, `(console)`, `(pay)`, `(legal)`, later `(bank)`, with separate layouts and auth realms.

The `(pay)` group is different on purpose. It is server rendered, carries almost no client JavaScript, and must load quickly on a slow connection and an old browser. It is the only part of the product a customer ever sees.

## 5.7 Technology decisions and rejected alternatives

| Decision | Chosen | Rejected | Reason |
|---|---|---|---|
| Tenancy | Shared database, `business_id`, forced RLS, composite keys | One database per business (Docavra) | Low revenue per merchant cannot carry per-database cost and migrations at 1,000 merchants. Reconciliation needs to read across merchants. RLS recovers most of the safety |
| Repository | npm workspaces monorepo (Laafia) | Separate repos with a generated contracts package (Docavra) | The phone and server must run the same sale rules. A versioned package between them adds lag and drift |
| Merchant client | Expo native (owner's choice) | PWA, Flutter | Owner decision D7. Camera, local encrypted store and push are all proven on Laafia |
| Local store | `expo-sqlite` with SQLCipher and raw SQL | WatermelonDB, PowerSync, ElectricSQL | Proven on Laafia, no sync vendor, and the sync needed is narrow: pull reference data, push operations |
| Sync model | Idempotent operation log plus pull by change window | CRDTs, row-level bidirectional sync | Offline work is append-only facts (sales, payments, new customers). The server decides stock. Nothing needs merging |
| Backend | Express 5, Prisma, Zod | NestJS, Drizzle | House stack |
| API style | REST with OpenAPI from Zod | tRPC, GraphQL | Three clients, and integrations with banks later |
| Client state, web | RTK Query | TanStack Query | House stack |
| Payment confirmation to the phone | Bounded polling plus push | WebSockets | A shop phone on poor data benefits more from simple polling. Add live connections only if polling proves inadequate |
| Stock model | Append-only movements plus a cached position | Mutable counter | Banks and merchants both need a traceable record. A counter cannot explain itself |
| Stock cost | Moving weighted average per branch | FIFO layers | Small businesses understand it, and it gives a stable cost offline sales can be valued at on arrival |
| Money | `BIGINT` pesewas everywhere, wire as strings | `numeric(19,4)` (Docavra), floats | GHS only, no FX, no unit rates finer than a pesewa. Same representation on server and phone |
| Quantity | `BIGINT` thousandths of a base unit | Decimal type | Handles half a bag and 0.25 kg, and fits in SQLite integers |
| Reports | Rollups recomputed per dirty day | Warehouse, incremental counters | Late offline data rules out counters. Volume does not justify a warehouse |
| Search | Postgres full text and `pg_trgm` server side, SQLite `LIKE` on the phone | Meilisearch | Enough for per-business catalogues |
| Files | Cloudflare R2 | Cloudinary (Docavra's image adapter) | One vendor is enough. `sharp` covers product image resizing |

---

# 6. Cross cutting design

## 6.1 Configuration

Anything a regulator, the client or a merchant may change is data, not code: tax rates, plans, fees, reservation expiry, offline limits, retention periods, discount limits. Platform settings live in the console, business settings in the owner dashboard. Each carries a cited default where one exists. A setting that affects money is effective-dated, so history stays correct.

## 6.2 Authentication

**Merchant realm.** Identity is a phone number. Sign-up and new-device activation use phone, password and an SMS OTP. Passwords use argon2.

- App: on activation the device gets a 15-minute access JWT and a rotating refresh token, stored in SecureStore, held hashed on the server per device, with reuse detection that revokes the device.
- One person, one phone (owner, 26 Dec 2026): the 6-digit PIN or biometrics only unlocks the app for whoever is signed in. The phone keeps an offline verifier for that person alone, in the encrypted store, with lockout after 5 failures. Every operation records who was active.
- Offline window: a device may work offline for up to a configured period, 7 days by default. Past that, selling stops until it reconnects. Queued work is kept.
- Web: phone and password, then an httpOnly session cookie backed by a database record. An OTP on a new browser is each person's own choice, off until they turn it on in Security (owner, 25 December 2026); turning it off takes a step-up code, and after Omari lifts a lock a new browser always needs one. A phone new to the app still needs an OTP, and sensitive changes still need a step-up.

**Operator and bank realms.** Email and password. TOTP, with hashed recovery codes, is each operator's own choice in Settings (mandatory until 25 December 2026, changed at the owner's request); turning it on or off asks for the password again. Tokens and cookies are audience-bound, so one realm cannot reach another.

**Step-up.** A fresh OTP is required for settlement wallet changes, ownership transfer, promoting staff to Manager, exporting customers, and closing a business.

**Customers** have no accounts. The pay token grants the ability to pay one sale, nothing else.

## 6.3 Authorisation

`authorize(actor, permission, resource)` in the use case, checking permission, branch scope and business status. Fails closed. The catalogue is in Appendix A.

What a member may do is worked out on every request (`accessOf`, owner's decision of 26 December 2026): an Owner everything; anyone else the access given to them alone (`membership.permissions`), else what the owner made their role allow (`business.role_permissions`), else the role's usual in Appendix A. The web and the phone read the same list. Only the Owner changes access (`access.manage`), with a fresh code when it gives more than the role usually has. The payout wallet, the plan, closing or handing over the business, and access itself are never given to anyone else. A Manager cannot bring in or make someone who may do more than they may. Work a phone did offline before a permission was taken is held for a manager (7.10), never dropped.

## 6.4 Segregation of duties

| Action | Rule |
|---|---|
| Discount above the limit, or a price override | Refused at the counter: someone with a higher limit makes the sale on their own phone (owner, 26 Dec 2026) |
| Return above the limit, or after the return window | Manager |
| Stock adjustment | Manager, with a reason |
| Stocktake posting | Manager, and not the only person who counted if the business has more than one stock user (warning, not a block) |
| Writing off a credit balance | Owner or Manager, with a reason |
| Wallet change | Owner, step-up, operator approval |
| Provider refund and exception resolution | Finance operator, second operator once there is more than one (OPEN-5) |

## 6.5 Audit

`audit_event`: `business_id`, actor, realm, action, resource, before and after, reason, request id, device, IP, time. Written in the same transaction as the change. Append-only (INV-17). Sensitive reads are audited too: verification documents, customer exports, operator reads, bank reads. Merchants can see their own audit trail, including operator reads.

## 6.6 Money and quantity

`packages/core` holds `Money` (bigint pesewas) and `Quantity` (bigint thousandths), plus all arithmetic: line totals, discounts, tax, unit conversion. Rounding is half-up to the pesewa at line level, and totals are the sum of rounded lines, so the phone and the server cannot disagree. Displayed as `GHS 1,250.50` with tabular figures. On the wire both are strings. A property test asserts that for any basket, phone-side and server-side totals match exactly.

## 6.7 Time

All timestamps are `timestamptz` in UTC. Ghana is UTC+0 with no daylight saving, but `business_date` is still derived through `Africa/Accra` rather than assumed. Phone clocks are wrong often enough to design for: every offline record stores `occurred_at` (device) and `received_at` (server). If the device is more than 10 minutes ahead, or more than the offline window behind, the sale is flagged and its reporting date uses `received_at`.

## 6.8 Concurrency

- Optimistic locking with `version` on aggregate roots. A stale write returns `409 CONFLICT`.
- Row locks (`SELECT ... FOR UPDATE`) in exactly these places: stock positions in sorted variant order, payment attempt and sale during completion, SMS credit account, and customer on a credit entry. Order as in 4.2.
- No transaction contains a network call. Provider calls happen before or after, with the attempt row written first so a crash in between leaves an `UNKNOWN` to resolve, not a lost charge.
- A statement and transaction timeout of 30 seconds on `omari_app` bounds lock holding and underwrites the sync overlap window (7.10).

## 6.9 Idempotency

- Mutating API endpoints accept `Idempotency-Key`, stored with the response and a request fingerprint for 24 hours. Same key and fingerprint returns the stored response. Same key and different fingerprint returns `422`. Mandatory for payment initiation, refunds and credit entries.
- Sync operations are idempotent on `op_id` for good.
- Provider events are idempotent on `(provider, event_id)`, and state guards cover a provider that reuses event ids or sends none.
- Jobs are idempotent on a deterministic job id plus a guard on the resulting state, since BullMQ is at-least-once.
- A retry after an uncertain provider response **must** run a status query first. It may never send a second charge for the same intent.

## 6.10 Validation

Zod at the HTTP request, the domain constructor and the response serialiser. External data (webhooks, USSD callbacks, CSV imports) is validated as strictly as user input. Phone numbers are normalised to E.164 by a Ghana-only rule in `packages/core` (+233 and nine digits leading 2, 3 or 5), since the market is Ghana only (D2). `libphonenumber-js` replaces it if another country arrives. A network is suggested from the prefix but confirmed by the customer, because numbers can be ported.

## 6.11 Domain events and the outbox

Events are appended to `outbox` in the same transaction as the state change. A relay publishes them to BullMQ and marks them dispatched. Each write asks for the relay, which runs about a second later; it is not polled. A timer each minute while Omari is in use catches what that missed. Exactly-once state change with at-least-once delivery. Consumers must tolerate duplicates and unknown fields. Catalogue in Appendix C.

## 6.12 File storage

Verification documents go to a private R2 bucket under `<business_id>/verification/`, with file type sniffing, size limits, a virus scan adapter and presigned URLs valid for 5 minutes, every view audited. Product images go to a separate public prefix, resized on upload to keep sync small. Phones download images only on request and can turn them off to save data. Expense photos follow the private path.

## 6.13 Personal data

| Data | Handling |
|---|---|
| Ghana Card number and images | Field-level encryption, masked by default, verification operators only, every view audited |
| Wallet numbers | Masked except to the Owner and verification operators |
| Customer phone numbers and purchases | Scoped to the business. Never shared between businesses. Excluded from bank reports by default. Export is Owner only, with step-up and a confirmation |
| Payer phone on attempts | Needed for reconciliation. Masked in the UI and in logs |
| Local phone data | Encrypted with SQLCipher, key in SecureStore. `allowBackup: false`. Wiped on revocation or sign-out. Cost data never synced to a Cashier |

The controller and processor split is LEGAL-VERIFY. Working assumption: Omari is controller for merchants, staff and verification data, and the merchant is controller for its customer list with Omari as processor. Data subject requests are covered in 7.17. Retention is in Appendix B.

## 6.14 Data growth and archival

No partitioning in year one (1.4). `sale`, `sale_line`, `stock_movement` and `payment_attempt` are indexed by `(business_id, business_date)` or `(business_id, occurred_at)`, so range partitioning can be added without a rewrite. `provider_event.raw_body` moves to cold storage after 90 days with its row retained.

## 6.15 Errors

Stable envelope `{ code, message, details?, requestId }`. No stack traces or SQL cross the boundary. Codes are catalogued in `packages/core`, so the phone can map them offline. Key codes are in Appendix D.

## 6.16 Logging and observability

Structured `pino` logs with request and job correlation, and no phone numbers, tokens or card data. Sentry on all three apps. Health and readiness endpoints, graceful shutdown. Metrics and alerts are in 13.2.

## 6.17 Feature switches

Per-business and global flags: `digital_payments`, `ussd`, `campaigns`, `offline_sales`, and a global `provider_paused` that shows an outage notice and leaves cash and credit running. These carry the pilot's small-group rollout and the provider-outage runbook.

---

# 7. Module specifications

Each module lists its data, rules, invariants and failure modes. Permissions are in Appendix A.

## 7.1 Identity and sessions

**Data:** `person`, `person_credential`, `otp_challenge`, `device_session`, `web_session`, `login_attempt`, `operator`, `operator_credential`.

**Rules:** one `person` per phone number. A person can hold memberships at several businesses and picks one on sign-in. OTPs expire in 5 minutes, are single use, stored hashed, and limited per number, per device and per IP.

**Failure modes:** an OTP SMS not arriving (provider failover, throttled resend, then operator-assisted recovery). A recycled phone number: networks reassign numbers, so an owner who loses access recovers through an operator identity check against their Ghana Card, audited, and a number change on a person requires the old number or that check.

## 7.2 Business onboarding and verification

**Data:** `business`, `verification_case`, `verification_document`, `verification_check`, `business_settings`.

**Rules:** trade first, verify within days (D13). Signing up takes under two minutes:

1. Owner's phone, OTP and password.
2. Business name, category (retail, pharmacy, market, food, other), the network of the owner's number, and agreement to the terms in force.

That starts the business as `DRAFT`, with a first branch ("Main branch") and its settlement wallet: the owner's own number, already proved by the sign-up OTP, with a provider name check where available. It sells at once, on the phone or after signing up on the web, and its free trial runs from that day (7.25).

Its verification details fall due `verification.grace_days` after sign-up (3 by default, `business.verification_due_at`). They are sent from the phone app:

3. Whether the business is registered or informal, and the first branch's location and GhanaPost digital address where the owner has one.
4. Owner's Ghana Card number, both sides of the card and a selfie.
5. Registered businesses add a certificate and TIN. Informal businesses add a photo of the trading place. Informal traders stay eligible (D10) unless the provider's rules forbid it (VERIFY).
6. Submit. A verification operator works a checklist and approves, requests more, or rejects with a reason.

A business's **standing** is worked out from its status and due day, never stored: `OPEN` (may trade), `VERIFY` (still `DRAFT` past its due day), `REJECTED`, `SUSPENDED`, `CLOSED`. In `VERIFY` it reads and exports its records and changes nothing until the details are sent (`VERIFICATION_DUE`); sending them opens it again at once, and it trades through the review. An operator can turn away an unverified business at any point before a decision, which stops it for good. Someone turned away who starts another business gets no days of grace: they send their details before they sell.

Until `APPROVED`, the mobile money a business takes is capped in all at `verification.unverified_limit_ghs` (GHS 2,000 by default; `UNVERIFIED_LIMIT`), and it sends no campaigns and gets no SMS allowance. The pilot target is a decision within one working day. Every submission is kept, including replaced documents.

**Invariants:** INV-15.

**Failure modes:** wallet name differs from the ID, such as a relative's wallet (operator decides, and a mismatch is recorded). The provider refuses to create a payee (the business trades, digital tenders stay off, an alert fires, cash and credit work). One person owning several businesses is flagged for review, not blocked.

## 7.3 Staff, branches and devices

**Data:** `branch`, `membership`, `invitation`, `device`, `device_event`.

**Rules:** an owner adds staff by phone, and an SMS invitation leads to activation. A member's phone is `ACTIVE` as soon as they sign in on it, within the plan's phone limit (owner, 26 Dec 2026). One that was removed waits for an Owner or Manager to approve it again. A device belongs to one branch and receives a short device code for sale numbers. Plans limit branches, staff and devices. A branch with stock on hand, or open transfers, cannot be closed.

**Invariants:** a business always has exactly one owner, and ownership transfer needs step-up and operator confirmation.

**Failure modes:** a lost phone (its person sets a new password, which signs every phone and browser out, or the Owner suspends them until they have another). A forgotten PIN (the person confirms a texted code online and chooses a new one).

**People, not phones (owner, 26 December 2026).** Every person uses the app on their own phone with their own account, and the Owner decides what each may do. Nobody approves, lists or removes a phone, and no plan counts them. Signing in is enough; with more than one branch the person picks the one they are at, and may change it under Profile, once what they sold is sent. A phone still gets a short code of its own, unseen, so that the numbers of sales made with no internet never meet. Closing a branch lets its phones go: each person picks another when they next open the app.

## 7.4 Catalogue

**Data:** `product`, `variant`, `selling_unit`, `selling_unit_price`, `branch_price_override`, `category`, `product_image`.

**Rules:**

- A product's `kind` is `STOCKED`, `RECIPE` or `UNTRACKED` (a service, or a food item not costed by recipe).
- `tracks_batches` is opt-in per product, so a boutique never sees it.
- Each variant has a base unit. Each selling unit has a factor to it, a price and an optional barcode. A carton and a piece can both scan.
- Barcodes are unique per business.
- Prices apply to the business with an optional branch override. History is retained and sale lines snapshot the price.
- Referenced products are archived, not deleted.
- CSV import on web previews and reports errors before anything is written.

**Failure modes:** a phone selling at an old price while offline (the sale records what happened; the price age is stored, and a manager can review it). An unknown barcode scan offers search or, with permission, create.

**Omari's own list (owner, 26 December 2026).** `packages/core/src/starter-products.ts` holds what shops in Ghana commonly sell, by category, with the shop's own trade first. A shop ticks what it sells and gives its price (Products, Choose from our list, on the web and in the app). The list gives a name, a category, what it is counted in, a pack only where its size is the same everywhere, and whether its expiry dates are kept. It gives no price and no barcode, because a wrong one would be charged or scanned. A name the shop already has is left alone. Names in the list are never reused or repeated: they are how a choice is sent.

## 7.5 Stock ledger

**Data:** `stock_position`, `stock_batch_position`, `stock_movement`, `stock_reservation`, `stock_receipt`, `stock_receipt_line`, `stock_adjustment`, `stock_exception`.

**Rules:**

- `available = on_hand - reserved`.
- A digital sale reserves. A cash or credit sale deducts at completion.
- Online, selling beyond available warns the cashier and is allowed by default, because the shelf is more reliable than the book. A business can switch this to block.
- Offline sales are always accepted on arrival (they already happened) and raise a `stock_exception` if they take stock negative.
- A receipt records quantity, optional cost, a free-text supplier name, and batch details when tracked.
- Average cost: on receipt, `(on_hand x avg + qty x cost) / (on_hand + qty)`. If on-hand is zero or negative, the average becomes the receipt cost. Unknown cost leaves the average alone and lowers the coverage figure in profit reports.
- Adjustments need a reason from a set (damage, theft, correction, expired, other) and a note for `other`.
- Low-stock thresholds are per variant per branch.

**Invariants:** INV-4.

**Failure modes:** leaked reservations (each has an expiry and a sweep releases it; the nightly check compares `reserved` with the sum of live reservations). A mismatch between position and movements raises an operator alert and is never auto-corrected.

## 7.6 Batches and expiry

**Data:** `batch`, plus `batch_id` on movements and allocations.

**Rules:**

- At completion the server allocates earliest expiry first (FEFO) from unexpired batches at that branch, writing one `sale_line_allocation` and one movement per batch.
- If batch stock runs out, the remainder is allocated with no batch and flagged.
- The phone warns if only expired stock remains. Online, a Cashier is blocked and a Manager can override. Offline, it is allowed and flagged.
- Expiry alerts at 90, 60 and 30 days (settings). Expired stock is removed by a Manager with `EXPIRY_WRITE_OFF`.
- A return goes back to its original batch.
- Where a sale has a customer, Omari can answer "who bought batch X".

**Failure modes:** a wrong expiry date entered on receipt can be corrected by a Manager, with the correction audited. It does not rewrite past allocations.

## 7.7 Recipes

**Data:** `recipe`, `recipe_version`, `recipe_component`.

**Rules:** a `RECIPE` product points at its current version, a list of ingredient variants with quantities. Completing a sale writes `RECIPE_CONSUMPTION` movements for each component and records the version and cost on the line. Recipe items hold no stock and take no reservation. Shortfalls never block, they flag (A11). Editing creates a new version, and old sales keep theirs. Returning a recipe item does not restock ingredients unless a Manager chooses to.

Sub-recipes and production batches are deferred.

**Failure modes:** a recipe that is wrong for months distorts stock and profit. Stocktake variances per ingredient make this visible, and the variance report links to recipes that consume the ingredient.

## 7.8 Transfers and stocktakes

**Data:** `stock_transfer`, `stock_transfer_line`, `stocktake`, `stocktake_line`.

**Transfers:** a Manager or Stock keeper at the source creates a transfer. `SENT` writes `TRANSFER_OUT` at the source and holds the quantity as in transit. The destination confirms quantities, which writes `TRANSFER_IN` at source cost and keeps batches. A difference needs a reason and becomes an `ADJUSTMENT` at the destination. Transfers need a connection.

**Stocktakes:** a count covers a branch, whole or by category. Counting is blind by default, showing no book figure. Each line records the count and the book quantity at the moment of counting, so selling can continue during a count. A Manager reviews the variances and posting writes `STOCKTAKE` movements. Batch-tracked items are counted per batch. Counting works by barcode and needs a connection only to post, since counts are stored locally first.

**Failure modes:** an offline sale dated before the count arrives after posting. It applies normally and raises `LATE_AFTER_STOCKTAKE`, so the Manager can decide whether a correction is needed.

## 7.9 Sales

**Data:** `sale`, `sale_line`, `sale_tender`, `sale_line_allocation`, `sale_detail_attachment`.

**Rules:**

- A basket sale has lines. An amount-only sale has a total and an optional note, and moves no stock.
- A customer is optional, and required on any credit tender.
- A sale can mix tenders, with at most one digital tender. Non-digital tenders are recorded at creation. If the sale expires or is cancelled, they become `ABANDONED`, and the app tells the cashier to give the cash back.
- Sales with no digital tender can be recorded offline and complete at once.
- A digital sale needs a connection. Creating it reserves stock, issues a sale code and a pay token, and expires in 15 minutes by default. A live attempt extends it to a hard cap of 30 minutes. Both are settings.
- Discounts within the role's limit apply directly. Beyond it, see 6.4.
- `CUSTOMER_INITIATED` sales come from static QR or USSD when the customer enters an amount. They are created `AWAITING_PAYMENT` and shown to staff only when completed, in a "Needs details" list.
- An amount-only sale can have its products attached later, within 7 days by default. `sale_detail_attachment` adds lines whose total must equal the sale total, writes stock movements at the original date, and leaves the original sale's money untouched. This is the only addition allowed after completion (INV-3).

**Completion (one transaction, 4.2):** check the attempt's amount against the tender. Write allocations and movements. Convert reservations. Snapshot costs. Write credit entries. Mark dirty rollup day. Emit `sale.completed`. Audit. A second completion attempt finds the status already moved and does nothing (INV-5).

**Failure modes:** a phone dies mid-sale (the basket is a local draft and survives). Sale code collision (regenerate on the unique constraint). The last unit sold by two cashiers (one reservation fails with a clear error, or a cash sale warns).

## 7.10 Sync and offline

**Data:** `sync_op`, `device_heartbeat`, `customer_alias`.

**What works offline (D9):** viewing products, prices, customers, last-synced stock and credit balances. Recording cash, credit and external-transfer sales. Recording a cash credit repayment. Adding a customer and recording consent. Counting stock. Everything else needs a connection.

**Push:** `POST /v1/sync/push` carries an ordered batch of operations: `{ op_id, seq, type, schema_version, occurred_at, staff_id, payload }`. Types: `sale.record`, `credit.repayment`, `customer.upsert`, `consent.record`, `stocktake.count`. The server applies each in its own transaction, in `seq` order per device, and returns a status per operation: `APPLIED`, `DUPLICATE`, `HELD` or `REJECTED` with a code. The phone removes an operation from its queue only after a final status.

**Server decisions on arrival:** the phone asserts what happened, the server decides what it means. It values cost at the current average, allocates batches, flags negative stock, flags clock drift, checks the device, staff member and business.

- A revoked device, or a suspended staff member or business, gives `HELD`, for a Manager or operator to accept or reject.
- A failed `sale.record` that a person must fix shows in the app under Needs attention, and on the Manager's web list.

**Pull:** `GET /v1/sync/pull?cursor=` returns pages of changed rows per entity for that business and branch, filtered by the active role: a Cashier's payload has no cost fields. The cursor is an `updated_at` and id pair. Each pull re-reads a 5-minute overlap, and phones upsert idempotently, so a row committed slightly out of order cannot be missed. The 30-second transaction timeout (6.8) is what makes the overlap safe. First sync is resumable. Deletions arrive as tombstones.

**Customer de-duplication:** two offline phones can add the same phone number. `customer.upsert` merges on `(business_id, phone)`, records the losing id in `customer_alias`, and later operations naming either id resolve to one customer. The phone's local record is replaced on the next pull.

**Heartbeat:** each contact reports queue length and the age of the oldest operation. Reports warn when a device has not synced for the period shown, and the console shows stale devices.

**Invariants:** an operation the phone accepted is never lost. Sign-out is refused while the queue is non-empty (Laafia's rule). An app update never clears the queue. Uninstalling cannot be intercepted, so a daily reminder shows on any device holding unsynced sales for more than a day.

**Failure modes:** a timeout on push (retry with the same `op_id`, which is safe). A malformed operation from an old app (upgraded by `schema_version`, otherwise `HELD`, never dropped).

## 7.11 Payments

**Data:** `payment_attempt`, `provider_event`, `settlement_batch`, `settlement_item`.

**Initiation:** guard on business, tender, settlement account and rate limits. Commit an attempt as `CREATED` with its destination snapshot. Call the provider outside the transaction with the request reference, payer number and network, payee code, platform fee and fee bearer. Accepted gives `PENDING`. Refused gives `FAILED`. A timeout or 5xx gives `UNKNOWN`.

**Confirmation:** the webhook route verifies the signature on the raw body, inserts `provider_event`, returns `200` quickly, and queues processing. An event with a bad signature is stored as invalid, changes nothing, and counts toward an alert. Processing finds the attempt by reference and checks amount and currency.

- A match moves the attempt to `SUCCEEDED` and completes the sale.
- A mismatch moves it to `SUCCEEDED` and raises `AMOUNT_MISMATCH`, leaving the sale uncompleted (INV-12).
- An attempt on an `EXPIRED` sale raises `LATE_SUCCESS` (INV-13).

**Sweep:** `CREATED` older than a minute becomes `UNKNOWN`. Every `PENDING` and `UNKNOWN` attempt gets status queries on a backoff from 30 seconds to hours. If the provider says not found or failed, the attempt becomes `FAILED`. It stays open to a later `FAILED -> SUCCEEDED` from the provider.

**Retry:** a customer can retry only after the previous attempt is final (INV-6). A new attempt gets a new reference, never a re-sent one.

**Fees (D16):** the platform fee is calculated from the business's plan when the attempt is created, snapshotted, and sent per charge rather than held on the subaccount, so a plan change needs no provider update (VERIFY: `transaction_charge` and `bearer: subaccount`). The provider fee comes from the event or settlement record. `net = amount - provider_fee - platform_fee`.

**Invariants:** INV-5, 6, 7, 8, 12, 13.

**Failure modes:** see the scenarios in section 9. A webhook can beat the provider's own HTTP response, so an authenticated event may move `CREATED` straight to a final state. When the provider is down, `provider_paused` shows an honest notice and cash and credit keep working.

## 7.12 Settlement accounts

**Data:** `settlement_account`, `settlement_account_check`.

**Rules:** one row per verified destination, mapped to one provider payee (a Paystack subaccount). The row and the payee are never edited after activation.

**Changing the wallet:** Owner only with step-up. An OTP goes to the new wallet's number. Name check. Verification operator review. A cooling period of 24 hours by default. A new provider payee is created. New attempts use it. The old row becomes `RETIRED` once its unsettled attempts are settled. SMS notices go to the Owner and the old wallet's number.

**Why this matters:** the architecture doc requires that a change cannot redirect pending payments. A provider pays what a subaccount holds at settlement time, so editing one could redirect money already collected. Separate immutable payees remove the question.

**Invariants:** INV-8.

**Failure modes:** account takeover aimed at the wallet is the highest-value attack in the product. Step-up, cooling period, notice to the old number and operator review are all there for it.

### 7.12.1 Whose account takes the money

Owner's decision, 26 December 2026: there are two routes, and Omari's operators choose for each business (`business.collection_mode`, set at Console, Payment accounts; the setting `pay.new_business_own_account` decides for a new one).

| Mode | Who takes mobile money |
| --- | --- |
| `OMARI` | Omari's own provider account, split to the merchant's payout wallet (D3) |
| `ASKED` | As `OMARI`, and the business is asked to add its own Paystack or Hubtel account; once one is in use it takes the money |
| `OWN` | Only the business's own account. Without one, no mobile money: cash and credit go on |

- The Owner adds the keys at Money, Payment account, after a step-up check. They are tried against the provider first, sealed in `own_payment_account`, and never shown again. One account is in use at a time.
- A payment keeps the account it started on (`payment_attempt.own_account`): a switch never loses one in flight.
- Money taken on a business's own account is paid out by its provider, not by Omari: it is left out of payouts due, and Omari cannot refund it.
- **Omari's fee on that route is not taken by Omari.** It is passed on by Paystack or Hubtel under the agreement the client is to make; until then Revenue only counts what is owed.
- Each account has its own webhook address, `/v1/webhooks/pay/<token>`. Hubtel's events are not signed, and the key Paystack signs with is the shop's own, so an event only makes Omari ask the provider, and only that answer completes a sale. Hubtel answers only addresses it has been told of (`OUTBOUND_IP`).
- Some networks text the customer a code. The attempt is then `awaiting_code`, and the pay page asks for it.
- **VERIFY:** neither adapter has met a real account yet.

## 7.13 Payment page and QR

**Data:** `pay_token`, `static_pay_code`.

**Rules:**

- Per-sale QR: the app shows a QR for `pay.<domain>/<token>`, plus the USSD instructions for that sale.
- Static counter QR: one per branch, printable from web, leading to an amount entry page.
- The page shows the verified business name, the amount and optionally the items. The customer gives their MoMo number (the network is read from it, and asked only after a try that failed, for a number moved to another network), can tick an unticked marketing opt-in with the business's name (7.18), and submits.
- A waiting screen says what to do, including how to find a missed prompt. VERIFY the per-network wording. Omari never asks for a MoMo PIN, and the page says so.
- On a final result it shows a receipt or a clear failure with a retry.
- The page loads under about 100 KB of JavaScript and works on old browsers. Its form posts as plain HTML and its waiting screen falls back to a meta refresh, so it still works with scripts blocked. If the Next.js runtime alone misses the budget, these routes are served as plain HTML from route handlers.
- Pay tokens for sales die with the sale. A paid token opens its receipt instead.

**Abuse controls:** prompts per phone number (3 per 10 minutes), per IP and per token. Cloudflare Turnstile (`platform/human.ts`) once an address has started five payments in ten minutes, or a shop's code thirty, so a static QR cannot be used to bombard a stranger's phone with prompts. A static sticker can be overlaid with a fraudster's, which is why the page always shows the verified name and staff training says to check it.

**Failure modes:** a customer closes the page after approving (the webhook still completes the sale). A slow page shows the same state on reload because everything is server state.

## 7.14 USSD

**Data:** `ussd_session`.

**Flow:** `*XXX*YY#`, then merchant code, then the verified business name, then `1` Pay a sale code or `2` Enter an amount, then the code or amount, then `Pay GHS 45.00 to Hafsa Stores? 1 Yes 2 No`. For a customer new to that business, and if the business has marketing on, one optional opt-in step follows. The session ends with "Approve the MoMo prompt on your phone", and a worker then dispatches the charge after a short delay, because a phone generally cannot show a payment prompt during an open USSD session (VERIFY).

**Rules:** the handler is stateless over `ussd_session`, keyed by the gateway's session id. Every response fits the message length limit, and flows stay within the session time limit (VERIFY both). The payer's number comes from the authenticated gateway callback. Wrong codes are limited per session and per number. A PIN is never requested.

**Failure modes:** a session timeout before confirmation (nothing happened, and the sale is still open). A prompt that never appears (the attempt resolves through the sweep, and the cashier sees "Not paid yet" throughout).

## 7.15 Reconciliation and exceptions

**Data:** `reconciliation_run`, `reconciliation_item`, `payment_exception`.

**Rules:** a nightly job, plus an on-demand run, imports provider transactions and settlements, and compares three ways: Omari attempts, provider transactions, provider settlements. Keep payment success distinct from settlement confirmation.

| Finding | Action |
|---|---|
| Provider success, Omari not final | Apply through the normal use case, record `confirmed_via = RECONCILIATION` |
| Provider success, no Omari attempt | `ORPHAN_PROVIDER_TXN` exception |
| Amount differs | `AMOUNT_MISMATCH` exception |
| Attempt older than the limit still unresolved | `UNRESOLVED_PENDING` exception |
| Settlement short or missing past its expected date | `SETTLEMENT_MISMATCH` exception, attempt status `MISMATCH` |
| Provider reversal | Attempt `REVERSED`, `PROVIDER_REVERSAL` exception, verified revenue reduced |

Each exception has an owner (operator or merchant), an age and a resolution code. Merchants see those that affect them, in plain language. Late-success resolutions are: complete the sale (writes stock now, with the original payment date), or record a refund to the customer.

**Invariants:** a run never edits a confirmed record. It only applies legal transitions or raises exceptions.

**Failure modes:** the provider's report API is unavailable (the run fails loudly, and the next run covers the gap, because runs reconcile a rolling window).

## 7.16 Returns and refunds

**Data:** `sale_return`, `sale_return_line`, `refund`.

**Rules:** a return references original lines and cannot exceed what was sold less earlier returns. Each line is restocked to its original batch or marked damaged. The refund method is recorded: cash, MoMo sent by the merchant, or reduction of the customer's credit balance (A3). A provider refund is a finance-operator action (VERIFY behaviour on splits). A merchant-settled refund of a verified payment is `MERCHANT_REPORTED`, and verified revenue still reduces, so bank reports stay conservative. A window and a cashier limit apply (6.4). A mistaken sale is corrected by a full return with reason `Mistake`, there is no separate void.

**Invariants:** INV-3. The original sale is never altered.

## 7.17 Customers and credit book

**Data:** `customer`, `credit_entry`, `customer_alias`, `customer_note`.

**Customers:** one per `(business_id, phone)`, with name, notes and purchase history. Created by staff or from a paying customer's number. Customers belong to the business: Omari has no cross-business customer view, and the same phone at two businesses is two records. Export is Owner only with step-up and a confirmation. A customer's access or deletion request reaches the business, and an operator can help. Deletion anonymises the record and keeps the financial facts (LEGAL-VERIFY).

**Credit book:** entries are `CHARGE` (credit tender), `PAYMENT`, `RETURN` and `WRITE_OFF`. The balance is cached on the customer and proven by a nightly check. Optional per-customer limit and due date. Cash repayments work offline. Digital repayment uses a payment link sent by SMS, and a verified repayment is evidence like any other. Reminders are manual, per customer or in bulk, and are service messages, not marketing, so they need no marketing consent (LEGAL-VERIFY), and they use SMS credits.

**Invariants:** INV-11.

**Failure modes:** offline repayment recorded on two phones for the same debt can take the balance negative. It is shown as money owed to the customer and flagged, never hidden.

## 7.18 Consent

**Data:** `consent_event` (append-only), with the current state cached on `customer`.

**Rules (A1):** a customer is opted in only by an explicit act: the unticked box on the payment page, a USSD step, or a staff member recording that the customer agreed, with the wording version, source, actor and time. Imports must carry the merchant's attestation of consent. Every marketing SMS carries a stop route: a short link by default, and a reply keyword if the gateway supports inbound (VERIFY). Withdrawal applies per business, takes effect immediately, and is never overridden by a later import. Receipts and credit reminders are service messages and do not need it.

**Invariants:** INV-10.

## 7.19 Receipts

**Data:** `receipt`.

**Rules (D18):** each completed sale can have a receipt with a token page on `pay.<domain>`. The page shows business, branch, items, tenders, tax, sale number, and whether payment was provider-verified. If the sale has a phone number and the merchant has receipts on, an SMS with the link goes out. Staff can also share from the phone. A receipt SMS uses a credit, and with none left it is skipped and the app says so. Offline sales get their receipt once synced. Receipt content for VAT-registered merchants is LEGAL-VERIFY.

## 7.20 SMS and campaigns

**Data:** `campaign`, `campaign_recipient`, `sender_id`, `sms_message`, `sms_template`.

**Rules:** a Manager or Owner composes on web or in the app, picks an audience (all opted-in, by branch, by last purchase, by product bought), and sees the recipient count, segment count and credit cost before sending. Recipients are built server side from the business's own customers with current consent. Sending is throttled, scheduled within daytime hours, and resumes safely after a crash because each recipient row is unique and carries its provider message id. Consent is re-checked at send. Sender is shared OMARI, or the merchant's own approved ID (D17). Merge fields are limited to customer name and business name, and a merchant cannot edit the stop link out. Operators can pause any business's sending.

**Invariants:** INV-10. A campaign can only reach customers of its own business, which is enforced by the database. A recipient is sent at most once.

**Failure modes:** provider failure (failover to the second provider before marking failed). Running out of credits (`PAUSED`, Owner told). Abuse (operator suspension and a complaint report).

## 7.21 SMS credits

**Data:** `sms_credit_account`, `sms_credit_entry`, `sms_credit_pack`.

**Rules:** credits are bought on web by mobile money through Omari's own provider account (A7). Entries are `PURCHASE`, `GRANT`, `HOLD`, `RELEASE`, `CONSUME`, `REFUND` and `EXPIRE`, on Docavra's ledger pattern with holds under a per-business lock. A campaign holds its estimate on start, then consumes per accepted message and releases the remainder. Plans may include a monthly number of texts, changed in the console at any time: a change counts at once for every business on the plan, and an operator can give one business a number of its own with a reason. The month's texts are part of the same balance, are used before bought ones, and lapse at the month's end (`EXPIRE`); bought credits never do, and nothing a campaign has set aside is taken. Credits are non-transferable and non-withdrawable (1.3). OTPs are Omari's cost and do not touch credits.

**Invariants:** INV-14.

**A business's own texts (owner, 26 Dec 2026):** two things a business may pay for once, each fee set in the console (Settings, SMS fees) and free at 0.

- *Sender name.* Asking raises a `platform_charge` of kind `SENDER_NAME`; paying it makes the request a person at Omari reviews. A name that was paid for and refused is asked for again without paying.
- *Own SMS account.* A paid `OWN_SMS` charge opens it. The owner enters keys for Arkesel, Frog or Hubtel, which are checked where the provider allows it, sealed in `own_sms_account` and never shown again. While it is on, receipts, reminders and campaigns go through it (`own_account` on the message), use no credits, and never fall back to Omari's account. Omari's own codes and notices still go through Omari.

The console's SMS credit and usage page shows what each of Omari's provider accounts holds, which one sends and which stands behind it, and each business's texts this month. Hubtel publishes no balance call, and its delivery reports are not read yet.

## 7.22 Costs, expenses and profit

**Data:** `expense`, `expense_category`.

**Rules (D12):** cost comes from stock receipts (7.5). The cost snapshot on a sale line is the average at completion, and for recipes the sum of components. Expenses have a category, amount, date, branch, note and optional photo, and are merchant-reported evidence. Editing keeps before and after in the audit trail. Deleting needs a reason. Profit is revenue net of returns and tax, less cost of goods, less expenses, and the report states what it cannot see: the share of revenue with no cost known, and the share with no product detail. Cost and profit are Owner and Manager only.

Supplier ledger and payables are out of scope (D12), though free-text supplier names on receipts allow them later.

## 7.23 Tax settings

**Data:** `tax_rule`, `tax_category`.

**Rules (D14):** off by default. A VAT-registered business enters its TIN and enables effective-dated rules with name, rate in basis points and inclusive or exclusive handling. Rates ship as editable defaults with a cited source (LEGAL-VERIFY for current composition), never code. Lines snapshot their tax. Calculation lives in `packages/core`, so offline sales match. A tax report totals by rule and period. No GRA submission. Docavra's `fiscalisation-evat.ts` is the starting point if that follows.

## 7.24 Reports

**Data:** rollups in 5.5, `report_export`.

Daily and monthly, per branch or whole business, in the app and on web. Exports (PDF, CSV) open a confirmation first.

| Report | Shows |
|---|---|
| Daily summary | Sales, tenders, returns, net, payments pending, by staff |
| Sales | By day and month, with verified and merchant-reported split, and product-detail coverage |
| Payments | Attempts, success rate, fees, net, Paid and Paid out status |
| Products | Quantity, revenue, margin, best and slow sellers |
| Stock | On hand, value, low stock, movements, variances, expiring soon |
| Customers | New and repeat, top customers, consent counts |
| Credit | Balances, ageing, repayments, write-offs |
| Expenses and profit | Revenue, cost of goods, expenses, profit, with coverage notes |
| Tax | By rule and period |
| Staff | Sales, discounts, returns per person |
| Exceptions | Open and resolved, flagged offline sales |

**Failure modes:** a stale rollup (a banner, and the recompute job). A device not yet synced (a warning on the period).

**Acceptance:** report totals must equal source for every seeded scenario (14.3).

## 7.25 Plans, subscriptions and platform fees

**Data:** `plan`, `subscription`, `subscription_invoice`, `platform_fee_rule`.

**Rules (D15):** plans are data: price, limits on branches, staff and devices, SMS allowance, platform fee rate. A monthly invoice raises a payment link by SMS. Paying uses Omari's own provider account on web only (A7). A grace period leads to `PAST_DUE`, then `SUSPENDED`, which turns off digital payments and campaigns. Cash and credit recording stays on and data stays exportable, so a missed payment never holds a merchant's records hostage. A new business has `subscription.trial_days` free from sign-up (14 by default), verified or not. Whether there is a free tier, and what the pilot pays, is OPEN-1. The public site reads the plans on offer and these terms from `GET /v1/plans/offers`, so it states nothing of its own. Docavra's console billing is the starting point.

**Failure modes:** the merchant paid but the webhook is delayed (same payment confirmation machinery, and an operator can apply a payment manually with a reason).

## 7.26 Notifications

**Data:** `notification`, `push_token`, `notification_preference`.

**Rules:** in-app record plus push, with SMS to the Owner only for critical events (wallet change, suspension). Events: payment confirmed, exception needing action, low stock, expiry, device request, stale device, verification decision, invoice. Payment confirmation on a sale screen comes by polling first (every 2 seconds for 2 minutes, then slower, with push as a second channel), because a cashier cannot wait on a push that may never arrive.

## 7.27 Operator console

**Data:** `operator`, `operator_role`, `platform_setting`, on top of the modules above.

**Screens and duties:** verification queue, wallet change queue, businesses and their status, read-only merchant records with a reason, payment attempts search, reconciliation runs, exceptions, stale devices, provider and SMS health, sender ID approvals, plans and pricing, platform settings, operators, audit. Pattern taken from Docavra's console.

**Invariants:** an operator cannot make or edit a merchant's sale or stock record. They can only apply legal payment transitions and resolutions, which are audited.

## 7.28 Bank assessment access (bank stage, after the pilot)

Designed now so nothing in the pilot blocks it.

**Data:** `bank`, `bank_user`, `data_authorization`, `report_access_log`, `loan_application_reference`, `business_supplied_document`.

**Rules (D21, D22):** the Owner authorises a named bank for a chosen period and scope, with step-up, and can revoke at any time, effective immediately. Bank users see only authorised businesses. Reports show sales value, transaction frequency, revenue consistency, seasonality and inventory activity, always split into provider-verified, merchant-reported and business-supplied, with refunds, reversals and adjustments identified, and a coverage statement. No score, rating or recommendation. Customer contact details are excluded by default. Every read and export is logged and visible to the Owner. Exports are watermarked with the bank user, business and time.

**Invariants:** INV-16. Omari gives performance evidence. The bank keeps responsibility for credit assessment, approval, pricing, terms and security.

**Open:** LEGAL-VERIFY under the Credit Reporting Act (1.8). Bank fees (OPEN-1). The bank's report format, once a bank exists.

## 7.29 Layer Two: direct bank settlement (later)

`settlement_account.kind` gains `BANK`, with account verification through the bank and a new adapter. A payment attempt already stores its destination, so routing is a per-business choice, applied to new attempts only, under the same change controls as 7.12. Bank receipts are matched in reconciliation. Layer Two does not route through the wallet. A bank API alone does not create a collection route from every customer wallet, so partners must support the arrangement end to end. The financing evidence gains visibility into bank receipts.

## 7.30 Lending arrangements (later)

Repayment features only where partner APIs and a business's signed mandate support them. Transaction history and bank routing do not create collateral or authorise deductions. Any pledge of proceeds, repayment deduction or restriction on funds needs a defined agreement and a supported implementation. Nothing in the pilot touches this.

## 7.31 Marketplace and GhQR (later)

**Marketplace (D4):** a stage of its own after the pilot, adding public listings, orders, customer identity and delivery or pickup choice. Readiness in the pilot: products already have public-safe fields and images, `sale.source` can gain a value, and customers remain per-business until the marketplace needs an identity of its own. Recap Express depends on this, and stays a separate codebase. Per its note, a vendor enters an Omari order reference manually at launch.

**GhQR (D19):** an alternative channel on the same attempt model. It needs an acquirer relationship, which the client would hold. It settles on GhIPSS rails, so it needs its own reconciliation source.

---

## 7.32 Notifications (owner, 26 Dec 2026)

A bell on the owner web, the console and the app's Home, with how many wait unread. The worker makes each from an event the change already recorded (`modules/notifications/notify.ts`), so it can never hold up a sale, and an event delivered twice is said once. It is addressed to a permission, and where it matters to a branch or one member, not to a list of names. Reading is kept per person. Each has a last day (3 to 30 days) and is then swept away.

Not yet: a notice on the phone while the app is closed. It needs `expo-notifications`, a Firebase project of the client's own and a new build.

## 7.33 A business's own look (owner, 26 Dec 2026)

A logo, the number customers call and a few words, set by the owner under Settings, Branding. They show in the owner web, on the receipt page and on both PDFs. The name is not changed here, because it is what was verified. The logo is scanned, shrunk and kept as a PNG under a random public name.

People have a photo in each business (`membership.photo_key`) and may give an email, which is never used to sign in. An Owner or a Manager changes their own name, email and photo (`profile.edit`). A Cashier's or Stock keeper's are set by whoever manages them, because that is how the business knows who is who.

# 8. Integrations

## 8.1 Payment adapter

Docavra's `payment-providers/types.ts` is the starting point. It speaks checkout, status, refund and events. Omari adds payees and platform fees.

```ts
interface CollectionProvider {
  readonly key: ProviderKey;
  createPayee(input: { businessName: string; network: MomoNetwork; msisdn: string }): Promise<{ payeeCode: string }>;
  resolveWallet?(input: { network: MomoNetwork; msisdn: string }): Promise<{ accountName: string | null }>;
  charge(input: {
    reference: string; amountMinor: bigint; network: MomoNetwork; msisdn: string;
    payeeCode: string; platformFeeMinor: bigint; notifyUrl: string; description: string;
  }): Promise<{ status: 'pending' | 'refused' | 'unknown'; providerReference: string | null; nextStep?: string }>;
  fetchStatus(reference: string): Promise<StatusResult>;
  verifyEvent(rawBody: Buffer, headers: Headers): EventVerdict;
  parseEvent(rawBody: Buffer): InboundEvent;
  listTransactions(range: DateRange): AsyncIterable<ProviderTransaction>;
  listSettlements(range: DateRange): AsyncIterable<ProviderSettlement>;
  refund?(input: RefundInput): Promise<RefundResult>;
}
```

Adapters hold no business rules. Docavra's in-memory provider becomes the local and test provider, scripted to produce every scenario in section 9.

## 8.2 Phase 0 provider questions

Phase 0 answers these on the client's account and sandbox, and writes the answers here. The aggregator route is chosen on these answers. If items 1, 8 or 12 fail, stop and bring it back to the owner, because they decide whether D3 holds.

**Payment provider**

1. Can a subaccount settle to a mobile money wallet in Ghana by API, on MTN, Telecel and AT?
2. What is the actual payout schedule per subaccount, including weekends? How are payout success and failure notified? What happens on a failed payout?
3. What happens to unsettled funds when a subaccount is deactivated? Can one be retired without affecting pending settlements?
4. What does the customer's approval prompt show: the merchant's name or the provider's?
5. Prove on the sandbox how `percentage_charge`, `transaction_charge` and `bearer` behave. Sources conflict on what `percentage_charge` means and who receives `transaction_charge`.
6. How do refunds work on a split transaction: whose balance, how fast, and what status events?
7. How do reversals and disputes appear on mobile money, and who bears them?
8. Is there a settlement report by API that maps each settlement to its transactions, per subaccount?
9. What must the platform do about sub-merchant KYC? Which documents? Can informal businesses join? What is the platform's contractual liability?
10. What is the charge flow per network: prompt, voucher or OTP steps, statuses, expiry time? Is the payer's name returned?
11. What are the transaction limits per network and per payer?
12. **Can a personal wallet receive a business's daily volume, or are merchant wallets needed?** What are the current wallet tier limits?
13. Is there a name lookup for a MoMo number? The documented resolve endpoint is stated for bank accounts in Nigeria and Ghana. Secondary sources say recipient creation validates MoMo accounts.
14. What is the reliability record and outage notice practice? A May 2026 report describes intermittent MTN push downtime on Paystack in Ghana.
15. What can the sandbox simulate: webhooks, failures, timeouts, late success, reversals?
16. What are the fees per network for collection and payout? Is there any per-subaccount or split fee? One secondary source claims a large per-subaccount fee and others do not.
17. What is the webhook signature scheme, retry schedule, IP ranges and allowlisting requirement?
18. Can Omari's own revenue (subscriptions, SMS credits) run through the same account, or should it have its own?

**USSD gateway**

19. How is a shared code allocated, and what are the session and message length limits, per-network cost and who pays?
20. Must a USSD session close before a MoMo prompt can appear? Prove it on all three networks.
21. Which fields does the callback carry (number, network, session id), and how is it authenticated?

**SMS**

22. How long does it take to register the OMARI sender ID, what is the merchant sender ID process, and what do the networks require?
23. Is an inbound keyword available for STOP, and at what cost?

## 8.3 Status of provider facts

| Fact | Source | Status |
|---|---|---|
| Subaccounts take a `percentage_charge`. Charges can carry `transaction_charge` and `bearer` | Paystack API documentation, through search | Documented, semantics conflict. Item 5 |
| Multi-split can target mobile money accounts in Ghana | Paystack blog | Documented, per-subaccount settlement unproven. Item 1 |
| Next working day payout | Third-party plugin page | Unverified. Item 2 |
| Hubtel settles to a Hubtel merchant account, advertised hourly | Hubtel marketing | Each merchant needs its own account, which is why D3 went another way |
| GhQR merchants enrol through their bank or PSP. No public fintech integration details found | GhIPSS FAQ | Why D19 defers it |
| Shared USSD about GHS 900 a month, dedicated GHS 2,100 to 4,500 setup plus GHS 3,500 to 4,000 a month | Arkesel guide (vendor) | Unverified. Item 19 |
| paystack.com documentation could not be opened directly from the build environment on 9 November 2026 (DNS failure), nor on 11 November 2026 (the site refuses automated readers). The rows below marked 11 Nov 2026 come from Paystack's public API specification (github.com/PaystackOSS/openapi, as of 9 June 2026) and from search results of its own documentation pages | | The owner reads the live pages in a browser before the sandbox work. Nothing below replaces the sandbox proof |
| `percentage_charge` on a subaccount is the share of each payment that goes to the main account; the rest goes to the subaccount. The current page gives 20 as 20 percent; an older page writes it as 0.2 | Paystack split payments page, through search, 11 Nov 2026. The API specification describes the field wrongly, by a copying error | Documented. The number's form (20 or 0.2) and the net amounts are still item 5 |
| `transaction_charge` on a payment is a flat amount, in pesewas, to the main account, in place of the subaccount's percentage | Paystack API specification and split payments page, 11 Nov 2026 | Documented. This is how Omari's fee would be sent with each payment. Item 5 proves the net |
| `bearer` says who pays Paystack's own fee: the main account by default, the subaccount when set to `subaccount`. A multi-split takes `bearer_type` of `account`, `subaccount`, `all-proportional` or `all` | Paystack API specification, 11 Nov 2026 | Documented. Item 5 |
| A mobile money charge carries `mobile_money` with `phone` and `provider`, in GHS. Ghana's providers are `mtn`, `vod` (Telecel) and `atl` (AT). An older page used `tgo`. A paying customer is sent a code and then approves with their PIN | Paystack payment channels and charge pages, through search, 11 Nov 2026 | Documented. Steps, statuses and expiry per network are still item 10 |
| A subaccount is created with a `settlement_bank` code from the bank list and an `account_number`. The bank list can be asked for Ghana and for `mobile_money`. Transfer recipients have a `mobile_money` type | Paystack API specification, 11 Nov 2026 | Suggests a subaccount can name a mobile money wallet. Not stated outright: item 1 still decides D3 |
| Settlements are listed by API, and each settlement's transactions can be fetched | Paystack API specification, 11 Nov 2026 | Documented. Whether it can be asked per subaccount is still item 8 |
| Webhooks carry `x-paystack-signature`, an HMAC SHA-512 of the raw body. A newer page says that once a webhook signing secret is made, events are signed with it, and the secret key signs only the older header. Unanswered events are sent again every 3 minutes four times, then hourly for 72 hours; in test mode hourly for 10 hours. Three sending addresses are published on an older page | Paystack webhooks and API keys pages, through search, 11 Nov 2026 | Documented. The adapter must take the signing secret, not assume the secret key. The addresses are to be confirmed. Item 17 |
| Refunds and disputes each have their own API | Paystack API specification, 11 Nov 2026 | Exists. How they behave on a split and on mobile money is still items 6 and 7 |

## 8.4 USSD gateway

A small interface: `parseCallback(req) -> { sessionId, msisdn, network, input, isNew }`, and `formatResponse({ message, end })`. Hubtel and Arkesel are candidates, both claiming coverage of all networks. Chosen in Phase 0.

## 8.5 SMS

Docavra's `SmsGateway` with Frog and Arkesel, failover, segment counting in `platform/messaging/gsm`, delivery callbacks, and sender ID per message. Kept as is.

## 8.6 Push

`expo-notifications` over FCM and APNs, credentials held in the client's Expo project. Delivery is best effort and never the only channel for anything that matters.

## 8.7 Identity checks

Pilot: manual operator review of Ghana Card images, with no NIA integration. A vendor check can be added behind a `verification_check` adapter when volume justifies it (OPEN-7).

## 8.8 Storage and email

Docavra's `FileStorage` over R2 and its Resend mail adapter. Email is for operators and bank users, and optionally owners.

---

# 9. Scenario walkthroughs

These are the acceptance reference. Each becomes an automated test against the in-memory provider, and the payment ones run again on the sandbox and in the live rehearsal. Amounts are in pesewas in the state lines. Quantities are in thousandths of the base unit.

**S1. Cash sale, online.** Stock: Milo 400g, 10 pieces at average cost 3,500. A cashier sells 2 at GHS 45.00. Result: `sale` `COMPLETED`, total 9000. Tender `CASH` 9000 `MERCHANT_REPORTED` `CONFIRMED`. Line `cost_snapshot` 3,500 per piece. Movement `SALE` -2000. `on_hand` 8000. Rollup day dirty. Receipt available.

**S2. Per-sale QR, happy path.** Same basket, tender `QR`. `POST /sales` gives `AWAITING_PAYMENT`, reservation 2000 (`reserved` 2000, `on_hand` 10000, available 8000), a pay token and sale code 482913, expiry in 15 minutes. The customer scans, enters their number, submits: attempt `CREATED` with destination snapshot, then `PENDING`. Customer approves. Event `charge.success` for 9000 arrives: `provider_event` stored, attempt `SUCCEEDED`, `confirmed_via = EVENT`, tender `CONFIRMED`, `PROVIDER_VERIFIED`. Sale `COMPLETED`. Reservation converted: `reserved` 0, `on_hand` 8000, movement -2000. Cashier's phone shows Paid. Next day a settlement record arrives: `settlement_status = SETTLED`, shown as Paid out.

**S3. Duplicate notifications.** After S2, the provider resends the same event, then sends a new event id for the same payment. First: unique `(provider, event_id)` blocks it, `200` returned, nothing happens. Second: stored, status guard finds the attempt already `SUCCEEDED`, nothing happens. Still one sale, one movement, `on_hand` 8000.

**S4. Provider timeout on charge.** Charge call times out. Attempt `UNKNOWN`. The customer page says "Checking". A retry is refused by INV-6. The sweep queries status 30 seconds later. If the provider has it as pending, attempt `PENDING`, and it proceeds as S2. If not found, attempt `FAILED`, customer may retry, and a new attempt gets a new reference. In no branch are two charges sent for the same intent.

**S5. Late success.** Customer approves after the 30-minute hard cap. The sweep has already found no success: attempt `FAILED`, sale `EXPIRED`, reservation released. Then an authenticated success event arrives. Attempt `SUCCEEDED`. Sale stays `EXPIRED`. `LATE_SUCCESS` exception raised, and the merchant and finance operator are told. Stock unchanged. The Manager chooses: complete the sale (sale `COMPLETED`, movement written now, payment date original, stock may go negative and flag), or record a refund to the customer (sale stays `EXPIRED`, `refund` recorded, verified revenue nets to zero). The money is not lost in either branch: the receipt exists from the moment of the event.

**S6. Incorrect amount.** Event says 8000 for an attempt of 9000. Attempt `SUCCEEDED` with mismatch, `AMOUNT_MISMATCH` exception raised, sale stays `AWAITING_PAYMENT` and then `EXPIRED`, reservation released on expiry. The cashier never sees Paid.

**S7. Static QR, amount only.** A customer scans the counter QR and enters GHS 20.00. A hidden `sale` is created: `AMOUNT_ONLY`, `CUSTOMER_INITIATED`, `AWAITING_PAYMENT`. Attempt `QR_STATIC`. Success completes it, with no stock movement. The sale appears under Needs details and a push goes to the branch's Cashiers and Manager. Next day a Manager attaches "Sugar 1kg x 1" at 2000: `sale_detail_attachment` written, movement -1000 at the original date, the rollup day recomputed, product-detail coverage rises. The sale's money columns are unchanged.

**S8. USSD with a sale code.** Customer dials the shared code, enters merchant code 1234567 (check digit passes), sees "Hafsa Stores", picks Pay a sale code, enters 482913, confirms GHS 90.00. Session ends with the prompt notice. Worker dispatches the charge after the delay: attempt `USSD`, `payer_msisdn` from the gateway. Then as S2. A wrong merchant code fails on its check digit without a lookup. Five wrong sale codes end the session and count against that number.

**S9. Offline cash sale, stock goes negative.** Phone A, offline, sells 3 of an item the book holds at 2. It shows the last-synced quantity and allows the sale. The operation queues with `occurred_at` 10:15. Phone B, online, sold 1 at 10:20, leaving 1. Phone A reconnects at 14:00 and pushes. Server: `APPLIED`, sale `COMPLETED`, `occurred_at` 10:15, `received_at` 14:00, movement -3000, `on_hand` -2000, `NEGATIVE_ON_SYNC` exception, flagged on the Manager's list. Average cost unchanged. Rollup for that day recomputed.

**S10. Same operation pushed twice.** After S9 the response was lost, so Phone A pushes again. Server: `DUPLICATE` with the original result. Nothing changes.

**S11. Credit sale, digital repayment.** A customer buys GHS 200.00: `CASH` 5000 and `CREDIT` 15000. Sale `COMPLETED`, `credit_entry` `CHARGE` +15000, balance 15000. Later the Cashier sends a payment link by SMS (uses one credit). The customer pays through the page: attempt `purpose = CREDIT_REPAYMENT`, `LINK`. Success writes `credit_entry` `PAYMENT` -15000, `PROVIDER_VERIFIED`, balance 0. The sale itself does not change. Reports show GHS 200.00 of sales on the sale date, and the receipt dates separately.

**S12. Return of a verified sale.** From S2, one unit returned within the window, restocked. `sale_return` with one line, movement `RETURN` +1000, `on_hand` 9000. The merchant gives GHS 45.00 from their wallet, `refund` method `MOMO_SENT` `MERCHANT_REPORTED`. Original sale unchanged. Reports: verified sales 9000, returns 4500, net verified 4500.

**S13. Wallet change with unsettled payments.** Ten attempts are unsettled against settlement account X (wallet ending 11). The Owner changes to a wallet ending 22: step-up, OTP on the new number, name check, operator approval, 24-hour cooling. Account Y and a new provider payee are created. Attempts started before activation keep X and settle to the wallet ending 11. New attempts use Y. X becomes `RETIRED` when its last attempt is `SETTLED`. Old and new numbers both get SMS notices. Nothing was edited at the provider.

**S14. Settlement shortfall.** A settlement of 45000 arrives for attempts netting 50000. Matched attempts become `SETTLED`. Unmatched ones become `MISMATCH`, `SETTLEMENT_MISMATCH` exception raised to finance. The merchant sees "Paid, payout being checked" on those. Their sales remain `COMPLETED`.

**S15. Last unit, two digital sales.** Available is 1. Cashier A creates a digital sale for 1 and reserves it. Cashier B tries the same: row lock on the position, available is 0. Response: `INSUFFICIENT_STOCK`, with a choice to sell anyway if the business allows it. Concurrency test: 50 parallel requests on 1 available produce exactly 1 reservation under block mode.

**S16. Carton with batches.** A selling unit "Carton" has factor 24. Batch A (10 pieces) expires in March, batch B (50 pieces) in June. A sale of 1 carton: `base_quantity` 24000. Allocations: A 10000, B 14000. Two movements. `stock_position.on_hand` falls from 60000 to 36000. Batch positions: A 0, B 36000. Returning the carton restores both.

**S17. Recipe sale.** "Jollof and chicken" (version 3) uses rice 250 g and chicken 1 piece. Sold for GHS 60.00, offline. On sync: two `RECIPE_CONSUMPTION` movements. Rice was short, so `on_hand` goes negative and a flag is raised, not a block. Line cost snapshot is the sum of components at current averages. Recipe version 3 stays on the line after the recipe is edited to version 4.

**S18. Campaign with withdrawal.** 200 opted-in recipients, 1 segment each, 200 credits held. Sending starts. Recipient 150 opts out by link. At send, consent is re-checked: `SKIPPED`, and no credit consumed. A worker crash at recipient 190 resumes at the first `QUEUED` row, with no duplicates, and the hold taken at the start still covers the rest. Final: 199 consumed, 1 released. If the estimate had exceeded the balance, the campaign would not have started and the Owner would be told how many credits are short.

**S19. Stocktake during trading.** Counting at 09:00: book 20, count 18. Sale of 1 at 09:30. Variance is taken against the book at the moment of the count, so -2 is posted and `on_hand` ends at 17. An offline sale of 1 dated 08:45 arrives at 11:00, after posting. The count already reflected it, so applying it double-counts: `on_hand` 16, `LATE_AFTER_STOCKTAKE` flagged for a Manager to correct by adjustment if needed.

**S20. Cross-tenant attempt.** A Business B manager requests Business A's sale id, attaches a Business A customer to a Business B sale, and calls the sync pull with a forged business path. Results: `404` (RLS returns no row), foreign key refusal, `403`. A raw query in a test connected as `omari_app` without the setting returns zero rows on every tenant table.

**S21. Stolen phone.** An Owner revokes a device on web. On next contact it pushes 3 queued sales: status `HELD`, and the Manager reviews them. Then the device wipes its store. Its refresh token no longer works.

**S22. Bank access (bank stage).** The Owner authorises Bank X for 12 months. A bank user opens the report: read logged, customer contacts absent, verified and merchant-reported shown separately. The Owner revokes. The next request by that user returns `403` within one request. Earlier exports stay logged.

---

# 10. Non functional requirements

| Area | Requirement |
|---|---|
| Availability | 99.5 percent for API and payment page during the pilot. Selling cash and credit continues during an outage |
| Payment page | Interactive within 3 seconds on a slow 3G profile. Under about 100 KB of JavaScript |
| API | p95 under 300 ms for reads and 600 ms for sale writes, excluding provider calls |
| Payment shown as Paid | Under 5 seconds from event receipt in normal conditions |
| Sync | A queue of 200 operations clears in under 30 seconds on a poor connection. First sync of a 2,000-product catalogue stays under 5 MB without images |
| Phone | Usable on a low-end Android with 2 GB RAM. Lists virtualised. Sale screen responds in under 100 ms from local data. Barcode to basket under 1 second |
| Local capacity | At least 2,000 queued sales and 20,000 products without slowdown |
| Data use | Images off by default on mobile data |
| Recovery | RPO under 5 minutes through Neon point-in-time recovery, RTO under 4 hours. Backups restored and tested monthly |
| Accessibility | 44 px touch targets, labels on icons, contrast to WCAG AA, Dynamic Type and Android font scaling respected |
| Compatibility | Android 7 (SDK 24) and up. iOS per the Expo SDK in use. Payment page on any browser from the last several years |

---

# 11. Security and compliance

## 11.1 Threats specific to this product

| Threat | Control |
|---|---|
| Wallet takeover to divert payouts | 7.12: step-up, OTP on new number, operator review, cooling period, notice to old number, immutable payees |
| Fake payment confirmation shown to a cashier | Only provider-confirmed state shows Paid. The Paid screen comes from the app, not the customer's phone. Staff are trained to trust only that |
| Forged webhook | Signature on raw body, optional IP allowlist, amount check, status query on doubt |
| Prompt bombing through a static QR | Per-number, per-IP and per-token limits, and a challenge (7.13) |
| QR sticker overlay | Verified business name on the page, printable sticker with a serial, rotation |
| USSD and page PIN phishing | Omari never asks for a PIN and says so on each page |
| Staff theft: cash sale not recorded, or fake return | Audit by person, return and discount limits, staff report, stocktake variances. Reduced, not eliminated |
| Stolen phone | SQLCipher, PIN, revocation, wipe, limited role data, `HELD` operations |
| Tenant leak | RLS, composite keys, adversarial suite, CI guard |
| Operator abuse | Separate realm, optional TOTP, reasons, audit visible to the merchant, no ability to alter sales |
| SMS abuse by a merchant | Consent gate, stop link, sending pause, complaint handling, per-business volume limits |
| Merchant inflating history to mislead a bank | Evidence classes, coverage statements. Only provider-verified counts as verified |
| Bulk scraping of receipts | Unguessable tokens, masked phone numbers, rate limits |

## 11.2 Baseline controls

Helmet, strict CORS, cookie and CSRF rules, argon2, rate limits in Redis, Zod at every boundary, secrets only in the environment, dependency audit in the gate, file sniffing and scanning, least-privilege database roles. Payment keys are server only. The app bundle holds no secret. Certificate pinning is deferred: it risks locking out an old app in the wild for a small gain at this stage.

## 11.3 Data protection

Register with the Data Protection Commission before live data (client, LEGAL-VERIFY). Privacy notices for merchants, staff and paying customers, linked from the payment page. Consent records per 7.18. Retention per Appendix B. Breach response in the runbook. Hosting location per OPEN-4.

## 11.4 Merchant agreement

The client's lawyer provides merchant terms covering: Omari is not a bank and holds no funds, Paid and Paid out mean different things, the merchant's duty to get customer consent, fees, verification, suspension, data use, and that a bank's decision is the bank's. Acceptance is recorded per version. Docavra's agreement versioning can be adapted.

## 11.5 App store constraints

- **Apple and Google on digital purchases.** Customer payments are for physical goods and services and fall outside in-app purchase rules. Omari's subscription and SMS credits are digital and riskier, so they are sold only on web, and the app does not link to or promote them on iOS (A7). VERIFY against current guidelines at submission.
- **Account deletion.** Apple requires deletion to be available in the app. Omari provides it, with financial records retained under Appendix B.
- **Google Play financial declarations** and data safety forms, by the client's account.
- **SMS permissions.** Unlike Laafia, Omari reads no SMS and sends none from the device, so this does not arise. Android OTP autofill uses the SMS Retriever approach with no permission.
- **Store review** needs a demo account. A new account trades at once (D13), so a reviewer can also sign up for one.

---

# 12. Data import

There is no legacy system, but merchants arrive with existing stock and customers.

- **Products and opening stock:** CSV on web with a template, preview and row-level errors. Opening stock writes `OPENING` movements with cost where known. In the app, a guided first-products flow with barcode scanning.
- **Customers:** CSV with phone and name. Consent defaults to none, and a merchant may attest that consent was obtained, which is recorded with the attestation text.
- **Opening credit balances:** imported as `CHARGE` entries labelled `OPENING`, excluded from sales figures.
- **No import of historic sales** in the pilot. A bank report covers activity captured through Omari only, which is exactly what the concept note promises.

---

# 13. Operations

## 13.1 Deployment

API and worker from one Docker image, migrated by the deploy script before start, on Docavra's `deploy.sh` pattern. Web deploys from `apps/web` on Vercel. Mobile by EAS Build and Update. The gate runs before each push (`npm run gate`) and whole on GitHub after it (`.github/workflows/checks.yml`: format, lint, types, layer rules, build, critical advisories, migrations from nothing, every test with coverage floors). A failing run does not stop a deploy: look at it before deploying the API. Deploy order: API first, then web and mobile, with the API staying compatible with older clients (3.8).

## 13.2 Monitoring

| Signal | Alert when |
|---|---|
| Pending payment age | Any attempt `PENDING` or `UNKNOWN` beyond 15 minutes. Count beyond a threshold |
| Provider failure rate | Above 10 percent over 10 minutes, per network |
| Notification delay | Status query finds success before the event arrived, more than a few times an hour |
| Settlement mismatches | Any new one |
| Invalid webhook signatures | More than a few per hour |
| Dead-lettered jobs | Any, on `provider-events` or `payments` |
| SMS failures | Failover triggered, or failure rate above 10 percent. Provider balance low |
| Inventory exceptions | Nightly invariant check finds any mismatch |
| Sync backlog | A device with operations older than 24 hours |
| Outbox lag | Oldest undispatched event older than 5 minutes |
| Verification queue | Case older than the promised window |

## 13.3 Runbooks

Written and rehearsed in Phase 9: provider outage, unresolved payment, wrong wallet paid, webhook backlog, SMS outage, stolen device, account takeover, data breach, database restore, forced app update, merchant suspension.

## 13.4 Backups and recovery

Neon point-in-time recovery, plus a nightly logical dump to R2, using Docavra's retention pattern (7 daily, 4 weekly). R2 versioning on verification documents. Monthly restore test recorded. Phones hold unsynced sales only briefly, which is why 7.10 reminds, and blocks sign-out.

## 13.5 Support

The pilot is high-touch. Operators can see a merchant's state without asking for screenshots. In-app help covers the main tasks. A reported problem carries a request id through to the logs.

## 13.6 Running costs

Categories: Neon, server, Redis, Vercel, R2, Sentry, Expo, Apple and Google accounts, SMS, USSD, and provider fees. Amounts follow Phase 0 quotes (OPEN-1). All in the client's accounts.

---

# 14. Testing strategy

## 14.1 Layers

| Layer | Tool | Covers |
|---|---|---|
| Core logic | Vitest, `fast-check` | Money, tax, quantities, state machines, sale totals |
| API use cases | Vitest with real Postgres | Rules, permissions, RLS, concurrency |
| HTTP | Supertest | Contracts, validation, forbidden paths |
| Mobile logic | Vitest on `src/lib` with a Node SQLite shim, as in Laafia | Local store, queue, sync, session, sale building |
| Mobile screens | Walks on real phones | As in Laafia: screens and native modules are exercised on the device, not simulated |
| Web | Vitest, Testing Library, Playwright walks | Owner, console and pay pages |
| Provider contract | Scripted memory provider, sandbox suite | Every section 9 payment scenario |

## 14.2 Mobile walks

Following Laafia: `eas build --profile development`, install on the phones, `expo start --dev-client --lan`, then walk the milestone's flows. The phone set is one low-end Android (2 GB, Transsion if possible), one mid-range Samsung, and one iPhone. Each milestone walk includes airplane-mode paths, killed-app recovery, a wrong device clock and two phones at the same branch. A `RUNNING.md` in the repo records every step, as in Laafia. Web is walked in the browser at 1440, 1024, 768, 390 and 344 with empty, seeded and maximum-length data.

## 14.3 Suites that must exist

- **Tenant isolation:** for every tenant table, generated by scanning the schema, read and write across businesses are refused, as `omari_app` and through the API.
- **Stock property test:** for any random sequence of receipts, sales, returns, transfers and adjustments, `on_hand` equals the sum of movements, and reservations equal the sum of live reservations.
- **Payment state machine property test:** any order and duplication of events produces one completion or one exception, never two completions.
- **Concurrency:** parallel sales on one position, parallel completions on one attempt, parallel holds on SMS credits.
- **Sync:** out-of-order delivery, duplicates, partial failure, an old schema version, a customer merge, a clock wrong in both directions.
- **Totals parity:** random baskets give identical totals on the phone code path and the server code path.
- **Report totals:** each report equals a direct source calculation on the seeded scenario set.
- **Scenarios:** S1 to S21 as named tests, S22 in the bank stage.
- **Adversarial money tests that must fail:** editing a completed sale's total, updating a movement, marking an attempt succeeded from any path outside payments, marketing to a withdrawn customer.

## 14.4 Live rehearsal

Before the pilot, the owner and client run real small payments on all three networks: success, decline, timeout by not answering, a late approval, a refund, a wallet change, then reconcile them against the settlement statement to the pesewa. Evidence is recorded in the Phase 9 exit report.

---

# 15. Delivery plan

## 15.1 Phases

Each phase ends at an acceptance gate. `BUILD-PLAN.md` holds the work packages. Calendar estimates follow provider selection, as the source plan says, and the owner has set no date (D26).

| Phase | Name | Source stage |
|---|---|---|
| 0 | Partner validation and walking skeleton | Stage 0 |
| 1 | Identity, onboarding, staff, devices, console | Stage 1 |
| 2 | Catalogue and stock core | Stage 2 |
| 3 | Sales and offline | Stage 2 |
| 4 | Layer One payments | Stage 3 |
| 5 | Stock depth: batches, transfers, stocktakes, recipes | Stage 2 (extended) |
| 6 | Customers, credit, consent, SMS | Stage 4 |
| 7 | Expenses, tax and reports | Stage 4 |
| 8 | Plans, subscriptions and platform fees | Added (D15) |
| 9 | Pilot hardening, store release, live rehearsal | First pilot release |
| 10 | Bank assessment access | Stage 5 |
| 11 | Layer Two direct bank settlement | Stage 6 |
| 12 | Lending arrangements and expansion | Stage 7 |
| Track | Marketplace, then Recap Express. GhQR. GRA E-VAT. Local languages. Printers | After the pilot, in an order the client sets |

## 15.2 Why this order

Phase 0 tests the riskiest assumption, the money route, before any feature exists. Payments come at Phase 4, right after the sales they attach to, and before the stock depth. If the provider's behaviour forces a design change, little has been built on top of it. Offline sync lands with the first sale in Phase 3, because retrofitting it is the worst rework in this product.

## 15.3 A warning about size

The pilot chosen in discovery is well beyond the source plan's first pilot: native on two platforms, offline sync, credit, batches, transfers, recipes, expenses and subscriptions. Every part was a considered choice, and the plan delivers all of it. If the owner or client wants an earlier pilot, these can be cut with least damage, in this order: recipes, stock transfers, amount-only attachment, static QR, batches (if pharmacies leave the first group), and iOS for the first merchants.

These must never be cut: reconciliation, exception handling, idempotency, tenant isolation, audit, evidence classes.

---

# 16. Risks and open items

## 16.1 Risks

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| A licence is required that the client cannot obtain quickly | Medium | Very high | First legal question in Phase 0, before major build |
| The provider will not settle subaccounts to wallets as assumed | Medium | Very high | Phase 0 items 1, 8 and 12. Adapter design. Fallback is D3's second option or another aggregator |
| Merchants resent next-day payout compared with direct MoMo | High | High | Paid and Paid out are clear. Test in pilot, press the provider for faster schedules, and direct-wallet routes are a later alternative |
| Personal wallet limits block merchant volume | Medium | High | Item 12. Merchant wallets may be required |
| MoMo prompts are unreliable on a network | Medium | Medium | Monitoring per network, honest UI, cash and credit always work |
| Full verification slows onboarding and loses informal traders | Medium | Medium | Informal path in 7.2, a one-day review target, measured in pilot |
| Scope delays the pilot | High | Medium | Cut order in 15.3 |
| Sync bugs lose trust | Medium | High | Laafia precedent, narrow op model, the 14.3 suite, walks on real phones |
| Recipes and batches confuse small merchants | Medium | Medium | Opt-in per product, hidden by default |
| Merchants do not bother recording sales | Medium | Very high | Amount-only path, fast sale screen, value shown early. Measured as a success criterion |
| Store rejection over digital purchases or financial declarations | Medium | Medium | 11.5. Android-first merchants can start through Play while iOS clears |
| One owner as sole developer | Medium | High | This documentation, `RUNNING.md`, small milestones, runbooks |

## 16.2 Contract note for the owner

Docavra modules will be copied into a codebase delivered to a client. The owner has this in hand (9 Nov 2026), so it does not gate Phase 0.

## 16.3 Open items

| # | Item | Who | Needed by |
|---|---|---|---|
| OPEN-1 | Plans, prices, platform fee rate, SMS margin, whether there is a free tier, what the pilot pays. Answered in part on 19 December 2026: Omari is not free. A deployment starts with Starter at GHS 99, Professional at GHS 249 and Business Plus at GHS 499 a month (migration `starting_plans`), each changed in the console; the fee rate and SMS margin stay open | Client | Phase 8 (rate needed for tests in Phase 4) |
| OPEN-2 | Whether the client's Paystack account passes 8.2 | Owner, with the client's sandbox keys | Phase 0 |
| OPEN-3 | Pilot targets in 1.7, the pilot city, and the first merchants | Client | Phase 9 |
| OPEN-4 | Must data be hosted in Ghana? | Client's lawyer | Phase 0 |
| OPEN-5 | Number of operators, maker-and-checker from the start, break-glass holders | Client | Phase 1 |
| OPEN-6 | Domain, store listing names, legal entity on stores | Client | Phase 0 |
| OPEN-7 | Automated Ghana Card checks | Client | After the pilot |
| OPEN-8 | The remaining rows in 1.8 (licence answered: none needed) | Client's lawyer | Before Phase 4 goes live |
| OPEN-9 | Current VAT and levy composition for default tax rules | Client's lawyer or accountant | Phase 7 |

---

# Appendix A: Permission catalogue (extract)

The usual of each role, until an owner changes it for their business (6.3). O Owner, M Manager, C Cashier, S Stock keeper. Scope is the member's branches, except for Owner.

| Permission | O | M | C | S |
|---|---|---|---|---|
| `sale.create`, `sale.collect_digital` | yes | yes | yes | no |
| `sale.view_own` | yes | yes | yes | no |
| `sale.view_all` | yes | yes | no | no |
| `sale.discount_within_limit` | yes | yes | yes | no |
| `sale.discount_any`, `sale.approve_override` (also accepts or rejects held operations, 7.10) | yes | yes | no | no |
| `sale.return_within_limit` | yes | yes | yes | no |
| `sale.return_any` | yes | yes | no | no |
| `sale.attach_details` | yes | yes | yes | no |
| `stock.view` | yes | yes | yes | yes |
| `stock.receive`, `stock.count` | yes | yes | no | yes |
| `stock.adjust`, `stocktake.post`, `stock.write_off` | yes | yes | no | no |
| `transfer.create`, `transfer.receive` | yes | yes | no | yes |
| `catalogue.manage`, `price.manage`, `recipe.manage` | yes | yes | no | no |
| `cost.view`, `profit.view` | yes | yes | no | no |
| `customer.view`, `customer.create` | yes | yes | yes | no |
| `customer.export` | yes | no | no | no |
| `credit.give` | yes | yes | yes | no |
| `credit.collect` | yes | yes | yes | no |
| `credit.write_off` | yes | yes | no | no |
| `campaign.manage` | yes | yes | no | no |
| `sms_credits.buy` | yes | yes | no | no |
| `expense.record` | yes | yes | no | no |
| `report.view_operational` | yes | yes | own day | stock only |
| `report.view_financial` | yes | yes | no | no |
| `staff.manage`, `device.manage` | yes | yes (not Owner or Manager roles) | no | no |
| `branch.manage`, `settings.business` | yes | no | no | no |
| `settlement.manage`, `subscription.manage`, `business.close` | yes | no | no | no |
| `bank.authorise` (bank stage) | yes | no | no | no |
| `audit.view` | yes | no | no | no |

Operator permissions (`verification.review`, `wallet.review`, `payment.resolve`, `refund.initiate`, `merchant.read`, `merchant.suspend`, `plan.manage`, `operator.manage`) are assigned through data-driven operator roles.

# Appendix B: Retention schedule (proposed, LEGAL-VERIFY)

| Record | Keep for |
|---|---|
| Sales, payments, stock movements, refunds, credit entries, tax | 7 years after the transaction |
| Audit events | 7 years |
| Verification documents | The relationship plus 6 years |
| Raw provider events | 7 years, cold after 90 days |
| Customer records | While the merchant is active, anonymised on a valid request, financial facts retained |
| Consent events | As long as the customer record, plus 3 years |
| Campaign and SMS message content | 12 months, counts for 7 years |
| USSD sessions | 90 days |
| Device and login events | 12 months |
| OTP challenges | 24 hours |
| Closed business | Records under the rows above, read-only and exportable on request |

The nightly `retention` job (`platform/retention.ts`) drops USSD sessions, the words of texts (their rows and counts stay) and raw provider events. The periods are platform settings under `retention.`, so what a lawyer confirms is typed into the console with no release. The database itself refuses to delete a provider event younger than six years. Codes, sign-ins, sessions and notifications have hourly sweeps. Nothing yet deletes the seven-year records (sales, payments, stock, tax, audit): the first are due in November 2033.

# Appendix C: Domain event catalogue (extract)

`business.submitted`, `business.approved`, `business.suspended`, `settlement.activated`, `settlement.retired`, `device.activated`, `device.revoked`, `product.changed`, `stock.received`, `stock.adjusted`, `stock.below_threshold`, `batch.expiring`, `transfer.sent`, `transfer.received`, `stocktake.posted`, `sale.created`, `sale.completed`, `sale.expired`, `sale.returned`, `payment.initiated`, `payment.succeeded`, `payment.failed`, `payment.reversed`, `payment.settled`, `exception.raised`, `exception.resolved`, `credit.charged`, `credit.repaid`, `consent.granted`, `consent.withdrawn`, `campaign.started`, `campaign.finished`, `sms_credits.purchased`, `subscription.past_due`, `subscription.suspended`, `authorization.granted`, `authorization.revoked`. Events are versioned and additive.

# Appendix D: Key error codes

`BUSINESS_NOT_APPROVED`, `BUSINESS_SUSPENDED`, `VERIFICATION_DUE`, `UNVERIFIED_LIMIT`, `DEVICE_REVOKED`, `DEVICE_PENDING`, `APP_VERSION_TOO_OLD`, `OFFLINE_WINDOW_EXCEEDED`, `INSUFFICIENT_STOCK`, `SALE_EXPIRED`, `SALE_NOT_PAYABLE`, `ATTEMPT_IN_PROGRESS`, `PAYMENT_RATE_LIMITED`, `PROVIDER_UNAVAILABLE`, `NO_ACTIVE_SETTLEMENT_ACCOUNT`, `AMOUNT_MISMATCH`, `INSUFFICIENT_SMS_CREDITS`, `NO_CONSENT`, `STEP_UP_REQUIRED`, `CONFLICT`, `FORBIDDEN`, `NOT_FOUND`, `VALIDATION_FAILED`, `IDEMPOTENCY_KEY_REUSED`.

# Appendix E: Ghanaian institutions and terms

| Term | Meaning |
|---|---|
| Bank of Ghana (BoG) | Central bank, licenses payment service providers |
| GhIPSS | Ghana Interbank Payment and Settlement Systems, a BoG subsidiary that runs GhQR and instant pay |
| GhQR | Ghana's universal QR scheme |
| NCA | National Communications Authority, covers short codes and sender IDs |
| DPC | Data Protection Commission |
| GRA | Ghana Revenue Authority |
| E-VAT | GRA's electronic VAT invoicing |
| NIA | National Identification Authority, issues the Ghana Card |
| Ghana Card | National ID |
| RGD | Registrar General's Department. Registers businesses, now under the Office of the Registrar of Companies (LEGAL-VERIFY the current name on certificates) |
| TIN | Taxpayer Identification Number |
| GhanaPost GPS | National digital address system |
| MoMo | Mobile money. Networks here: MTN, Telecel (formerly Vodafone), AT (formerly AirtelTigo) |
| Pesewa | One hundredth of a cedi |

# Appendix F: Reuse map

Starting points, to be read and adapted at the milestone that needs them. Copied code loses its source project's identifiers.

**From Docavra (`lfms-api/src`):**

| Module | Use in Omari |
|---|---|
| `platform/gateways/payment-providers/` (types, paystack, hubtel, memory) | Base of the payment adapter. Add payees and platform fees |
| `platform/gateways/sms.ts`, `platform/messaging/gsm` | SMS with Frog and Arkesel failover, and segment counting |
| `platform/gateways/` webhook-signature, gateway-error, captcha, virus-scanner, mail | As is |
| `platform/` audit, authz, config, crypto, csv, dates, errors, http, images, jobs, logging, money, net, notifications, outbox, redis, storage, webhooks, flags, retention, personal-data, alerts | Copy and adapt. `money` moves to `BIGINT` |
| `platform/auth` | Adapt to phone-first identity and device sessions |
| `console/` auth, roles, audit, approvals, billing, costs, operations | Operator console and plans |
| The assistant credit ledger (`ledger.ts`) | Pattern for SMS credits |
| `platform/gateways/fiscalisation-evat.ts` | Later GRA track |
| `scripts/ops/deploy.sh`, `scripts/ops/sender-id.ts`, gate scripts, `Dockerfile`, `docker-compose.yml` | Deploy and local infrastructure |
| `lfms-web/src/components/ui`, `docs/LAYOUT-RULES.md`, `docs/DESIGN-RULES.md`, `docs/CONVENTIONS.md`, `docs/PATTERNS.md` | Web kit and rules |

**From Laafia (`apps/mobile`):** `src/lib/db`, `src/lib/sync`, `src/lib/session`, `src/ui/` (kit, text, theme, toast, confirm), `src/features/` (Pin, TabBar, Activate), `eas.json`, `app.config.js`, `vitest.config.mts`, `test/node-db.ts`, and the `RUNNING.md` format. Also the workspace layout.

**Not reused:** Docavra's `platform/tenancy`, `platform/control` and `platform/licence` (Omari has no per-firm databases or licence keys). Laafia's SMS relay module.
