# UI Specification: Omari

Companion to `SYSTEM-DESIGN.md` v0.1 and `BUILD-PLAN.md` v0.1. This document is written for a designer, human or AI, and for the developer who will implement the designs. It defines the shells, the design system, the components with every state, and the full screen inventory by build phase.

| Field           | Value                                                                                                                           |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Version         | 0.1                                                                                                                             |
| Visual identity | Section 3.1 is a starting direction chosen for this product. Claude Design may refine it. The constraints in 3.1 stay           |
| Screen count    | 271 numbered items across phases 0 to 10 (screens, sheets and dialogs, with some closely related ones grouped under one number) |
| Surfaces        | Native merchant app, owner and manager web, operator console, customer payment page, USSD, and later the bank portal            |

## How to use this document with Claude Design

Give Claude Design sections 1 to 3 once, at the start, and ask for the design system and shells first (prompt 5.0). Then, for each build phase, give it section 3 again, or a link to the system it already produced, plus that phase's list from section 4. Section 5 has a ready-to-paste prompt per phase. Split any group over ten screens, as indicated. Designs are visual references. The phone screens are built in React Native, so no web-only effects.

Give the developer the same list alongside the designs, so both refer to identical screen names.

---

# 1. Product context for the designer

**What it is:** a phone app that lets a small Ghanaian business sell, get paid by mobile money, track stock, keep customers, and build a record a bank can trust.

**Who uses it, all day:**

- A cashier at a provision shop, with a queue, one hand on the phone and the other bagging goods.
- A market trader in direct sun, on a cheap Android with a cracked screen and little data left.
- A pharmacy assistant checking what expires next month.
- A food vendor at lunchtime who has no time to type.
- An owner who checks the day's takings from home at night, and does the monthly work on a laptop.
- An operator at Omari reviewing a business's documents and chasing a payment that has not reconciled.
- A customer who has never heard of Omari, scanning a QR code at a counter and wondering if this is safe.

**The mood:** direct, sturdy and honest. It should feel like a good receipt: plain, exact, and something you can trust with your money. Not a neobank with gradients and illustrations. Not a government form. Not an enterprise tool squeezed onto a phone.

**Four things that shape every screen:**

1. **Speed at the counter.** A repeat item should be sold in three taps. The Sell screen opens fast and works with one thumb. Typing is the last resort.
2. **Money must never lie.** Paid appears only when it is true. A waiting payment can never be mistaken for a paid one, even at a glance in bright light. Confirmed and recorded money look different everywhere. Stale or unsynced numbers say so.
3. **It works in bad conditions.** Sun, cheap screens, big font settings, slow networks, no network. High contrast, large targets, no reliance on hover, colour alone or fine detail. Offline is a normal state, designed like any other.
4. **Complexity stays hidden until needed.** A boutique never sees batches. A trader never sees recipes. A cashier never sees cost prices. Features appear when a business turns them on, and actions a role cannot take are absent.

**Environment:**

| Surface          | Used on                                                                                       | Character                                                 |
| ---------------- | --------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| Merchant app     | Android 7 and up from about 360 px wide, and iPhone. Light theme only, for outdoor legibility | Native-feeling, bottom tabs, sheets, large targets        |
| Owner web        | Laptop first, working down to 344 px                                                          | Calm, dense where useful, tables for registers            |
| Operator console | Desktop first, working down to 344 px                                                         | Dense and exact, a work queue tool                        |
| Payment page     | Any phone browser, including old ones and slow networks                                       | Almost nothing but the essentials, one column, very light |
| USSD             | Any phone                                                                                     | Text only, plain words, short lines                       |

---

# 2. Application shells

## 2.0 The shared pattern (25 December 2026)

This section wins over older wording about shells below. The phone app, the owner's web and the console share one pattern:

- A bar on top holds the logo and the name of the page: white on the web, with a thin line under it. The page does not repeat it as a visible heading; the heading stays for screen readers.
- On the web, a grouped menu sits on the left, its icons in one deep gold. It folds to icons, and is a drawer on a phone. White on both sides; the console says "Operator console" beside the page's name.
- No browser-drawn dropdown or date picker: `SelectField`, `DateField` and `PeriodChip` in `components/ui`. The days a page is about are a chip above its card, with an arrow each side. In a card, the main button is on the left and the filters on the right of one row (`.list-filters`); what the menu already links to is not repeated there.
- Light unless the person switches it; the computer's own setting is not followed.
- The phone app follows its own look (26 December 2026), taken from the Grey app: white pages for lists and forms, pale grey pages with white cards for one thing and its details, a back arrow over a large title, small light type, no shadows. Home has the person or the shop at the top left and the bell at the top right. Tabs along the bottom: Home, Sales, Sell, Stock, More. Tabs follow the role of whoever holds the phone. More opens Your profile, which holds the PIN, fingerprint unlocking and closing the account.
- In the phone app, choices and questions come up in a drawer from the bottom that follows the finger: pulled up, a long one opens further; pulled down, it closes.
- In a list on the phone, a line that opens a page keeps to one line for its name and one for its detail, cut short where it would meet the amount. The page it opens says everything in full. An icon stands in a list only where it differs from line to line and helps tell them apart.
- On the web the consoles keep this frame and wear the phone app's look (26 December 2026): Host Grotesk, small and light; white cards on pale grey with 14 px corners and no shadow; boxed fields; buttons in sentence case; filters as pills, black when chosen. A list page has its tools on the grey page and its rows on one white card (`.list-line`, or a table). The public site and the sign-in pages keep their own look.
- A part of a page that holds settings or details is read first and changed second (26 December 2026): facts, with an Edit button that puts the form in their place (`EditPart`). A switch may act at once. A fact too long for its line goes under its name, from the left.
- Settings open from the person's own menu, as tabs down the left (along the top on a phone), not from the sidebar. The business is changed from its name over the sidebar.
- Every list says its own loading shape (`components/skeletons.tsx`): `ListState` asks for one.
- Every picture is set through `PictureField` on the web and `PhotoSheet` on the phone: choose, frame, preview, watch it go, be told it is saved. Pressing a picture shows it large.
- A page about one thing is `RecordPage`: on the left a slip that stays in sight, with its mark, name or amount, status, buttons and facts under a dashed line; on the right its parts, each on a card. A phone has them one under another.
- On the public site at phone width, section headings, steps, prices and the closing call are centred; anything read in lines or lists starts at the left; main buttons run the full width. The menu shuts when a page is chosen, on Escape, and on a press outside it.
- The counter is a grid of coloured product tiles with category tabs, and Basket and Charge at the bottom.

## 2.1 Merchant app

**Structure:** a bottom tab bar, stacked screens within each tab, and bottom sheets for actions and short forms. No hamburger menu.

Tabs depend on role. The first tab listed is where that role lands.

| Role           | Tabs                               |
| -------------- | ---------------------------------- |
| Owner, Manager | Home, Sell, Stock, Customers, More |
| Cashier        | Sell, Sales, Customers, More       |
| Stock keeper   | Stock, Receive, Count, More        |

**Top bar:** 56 px. Root screens show the title on the left and the sync status and notifications on the right. Stacked screens show a back chevron, the title and at most one action. The branch name appears under the title when the person works in more than one.

**Sync status:** always visible on root screens as short text with an icon: "Up to date", "3 waiting to sync", "Offline". Tapping opens Sync status.

**Offline banner:** a slim bar under the top bar. "You're offline. Cash and credit sales still work." It never blocks the screen.

**One person, one phone (owner, 26 Dec 2026):** a sale belongs to whoever is signed in. There is no switching between staff on a phone. A colleague who borrows one signs the other person out and signs in.

**More tab:** a settings-style list, showing only what the role can use: Sales, Reports, Expenses, Staff, Branches, Devices, Payouts, Messages to customers, Settings, Help, Sign out.

**Touch and type:** 48 px minimum targets. Body 16. All screens survive the largest system font without clipping money or actions. Content never sits under the tab bar or the keyboard.

## 2.2 Owner and manager web

Reuses Docavra's web kit and layout rules, restyled to Omari's tokens. A left rail with Home, Sales, Payments, Stock, Products, Customers, Messages, Reports, Expenses and Settings, which is a sidebar with an icon for each page: it folds to its icons at the desk, and below 768 px slides in as a sheet from a menu button in the top bar. It sits in the layout, so it stays while pages change, and each page rises in as it arrives (none of this for a person who asks for reduced motion). The console uses the same sidebar. Selling is not here: the counter stays in the app (design D8). Registers use tables with search and filters where a list passes 8 entries. Records are read-only views with Edit opening a form.

Every signed-in page, here and in the console, ends in a footer: the business's name (Omari's logo in the console) on the left at the desk, and the copyright line, Terms, Privacy and Contact. Each person has a Profile, from the menu under their picture: their name, a new password (a texted code first; in the console the old password, and a code when they have an authenticator), two-step sign-in, and the browsers they are signed in on with a way out of the others. A new password signs every other phone and browser out. Email, phone number and role are not theirs to change there.

## 2.3 Operator console

Same kit, a distinct and more neutral header so an operator never confuses it with a merchant's view. Rail: Queues (Verification, Wallet changes, Exceptions), Businesses, Payments, Reconciliation, Devices, Messaging, Plans, Settings, Operators, Audit. Every queue shows the age of its oldest item. Reading a sensitive merchant record first asks for a reason.

## 2.4 Payment page

One column, max 420 px, no navigation, no account, no marketing. From the top: verified business name large, branch and a small verified mark, the amount as the biggest thing on the page, optionally a collapsed list of items, the number field, the network choice, the opt-in, one button. A short line at the bottom: "Omari will never ask for your MoMo PIN." A small "Secured by Omari" and links to terms and privacy. No images except the mark. Must look right with no custom font loaded and scripts blocked.

## 2.5 USSD

Text script in 4.5. Every screen fits one message. Numbered choices. Plain words. The business's verified name appears before any commitment.

## 2.6 Authentication and onboarding

App onboarding is a stepper with one task per screen, a progress indicator, and "Save and finish later" on all of it. Web and console sign-in use one centred column. The console adds a TOTP step for an operator who has turned one on.

## 2.7 Bank portal (phase 10)

Uses the console's density with its own header and the bank's name. Reports read like documents, built for printing. Evidence classes are unmistakable.

## 2.8 Public and legal pages

Home, About, Features, Pricing, FAQ, Contact, Terms and Privacy, and the sign-in and sign-up pages, in one frame. The layout, type, shapes and hover states follow the owner's reference (xtratheme.com/elementor/pet-shop), measured on 25 December 2026; the colours, words, pictures and logo are Omari's own. Claims only what the product does. No invented customers or figures: where the reference has testimonials and statistics, the site gives product facts.

---

# 3. Design system

## 3.1 Visual identity

A starting direction, chosen for sunlight, low-end screens and trust.

**Colour.** One intentional primary, used for what you can press. Status colours carry the money story and must not be borrowed for decoration.

| Token                      | Value                 | Use                                                                                                                                  |
| -------------------------- | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `primary`                  | `#F0A30A` brand gold  | Primary actions and the active tab, with `text` black on it (8:1). The two change places under a pointer; a thumb gets a deeper gold |
| `link`                     | `#875400`             | Words in gold: the primary is too light to read as text                                                                              |
| `leaf`                     | `#FBE3AC`             | Pale gold: blocks of the public site; the tile behind an icon                                                                        |
| `primary-soft`             | `#FEF2D3`             | Selected rows, quiet emphasis                                                                                                        |
| `text`                     | `#1A1A1A`             | Body                                                                                                                                 |
| `muted`                    | `#5C5850`             | Secondary text. Must still pass 4.5:1 on `surface`                                                                                   |
| `line`                     | `#E7E1D2`             | Borders and dividers                                                                                                                 |
| `bg`                       | `#FAF7EF`             | Screen background                                                                                                                    |
| `surface`                  | `#FFFFFF`             | Cards, sheets, fields                                                                                                                |
| `paid` / `paid-soft`       | `#067647` / `#DCFAE6` | Paid, Confirmed, Paid out                                                                                                            |
| `waiting` / `waiting-soft` | `#B54708` / `#FFEAD9` | Waiting, Checking, low stock, expiring                                                                                               |
| `danger` / `danger-soft`   | `#B42318` / `#FEE4E2` | Failed, expired, negative stock, destructive actions                                                                                 |

**Constraints that stay if the palette is refined:** the brand is gold and black (the client's logo, 25 December 2026), so waiting is orange, never gold, and green and red stay with money. Contrast to WCAG AA on all text, and higher on money. The palette lives in `globals.css` and `ui/theme.ts`. Status is never shown by colour alone: always a word, usually with an icon. No gradients. No shadows: depth comes from borders and background contrast. No illustrations in working screens. Avoid beige, brass, or purple gradient clichés.

**Theme:** the app and payment page are light only. Web and console follow Docavra's kit, with light and dark.

**Type.** On the phone, Host Grotesk for everything, light and small. In the consoles too. On the public site, Poppins for everything that is read, Balsamiq Sans for what is announced (names, titles and the large amounts), and Atkinson Hyperlegible Mono for sale numbers, codes and references, where a zero must not pass for an O. Changed 25 December 2026 to the owner's reference; Figtree and Bricolage Grotesque before it.

| Role                                 | App | Web |
| ------------------------------------ | --- | --- |
| Hero amount (Paid, QR, Basket total) | 40  | 36  |
| Screen title                         | 22  | 22  |
| Section                              | 18  | 16  |
| Body                                 | 16  | 14  |
| Small                                | 14  | 13  |

**Logo:** drawn from `packages/core/src/brand.ts` on the web, the phone and the payment page. The whole name where there is room (site header and footer, sidebar, sign-in, welcome, QR sticker, payment page); the O alone where there is not or where the name is beside it (collapsed sidebar, loading and PIN screens, section headings, app icon, favicon). Its gold never changes; its black turns white on a dark ground.

**Shape:** radius 6 on controls and 10 on cards, with the bottom right corner let out (14 to 18 on controls, 28 on cards). Full pills only for status badges. **Icons:** one outline set, Lucide, at 20 and 24, with labels wherever meaning matters.

## 3.2 Spacing and layout

4 px base: 4, 8, 12, 16, 24, 32. Phone side gutter 16. Sticky footers hold the primary action in thumb reach. Web widths follow Docavra's rules: registers wide, records held to a comfortable measure, key-value sections never full width.

## 3.3 Copy

Plain English at about a primary school reading level in the app and on the payment page. Short sentences. Name the next step. Never blame the user. Show amounts as `GHS 1,250.50`, dates as `9 Nov 2026`, times as `14:05`. No emoji. All strings live in a catalogue so languages can follow.

| In the system     | Word on screen          |
| ----------------- | ----------------------- |
| Provider-verified | Confirmed               |
| Merchant-reported | Recorded                |
| Payment attempt   | Payment                 |
| Settlement        | Payout                  |
| Paid out          | Paid out                |
| Tender            | Payment method          |
| Credit tender     | On credit               |
| `EXTERNAL` tender | Direct MoMo or transfer |
| Amount-only sale  | Quick sale              |
| Selling unit      | Sold as                 |
| On-hand           | In stock                |
| Reservation       | Held for a sale         |
| Exception         | Needs attention         |
| Campaign          | Message to customers    |
| Consent           | Agreed to messages      |
| Sale code         | Sale code               |
| Merchant code     | Shop code               |

## 3.4 The status language

This matters more than any other part of the system. Each must be recognisable from arm's length, in sunlight.

| State               | Treatment                                                                                                                                             |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Not paid yet**    | White screen, QR and amount, "Waiting for the customer". No green anywhere                                                                            |
| **Checking**        | Amber band: "Checking this payment. Do not hand over goods yet."                                                                                      |
| **Paid**            | Full-screen green with a large check icon, white amount at 40, the word Paid, a sound and a haptic. Comes only from the server. Holds until dismissed |
| **Failed**          | Red band with the reason in plain words and two choices: try again, or use another method                                                             |
| **Expired**         | Neutral with an explanation. Cash tendered must be returned, said clearly                                                                             |
| **Confirmed badge** | Green soft pill with shield-check icon and the word Confirmed                                                                                         |
| **Recorded badge**  | Neutral outline pill with pencil icon and the word Recorded                                                                                           |
| **Paid out**        | Green text on a payment row. Before it, "Payout pending" in muted text. Paid never implies money has reached the wallet                               |
| **Needs attention** | Amber tag with a count on any list that has them                                                                                                      |
| **Negative stock**  | Red figure with a minus sign and "Check this item"                                                                                                    |
| **Waiting to sync** | Small cloud-off icon and the word Waiting on the row                                                                                                  |

## 3.5 Components and their states

Every component below must be designed in every listed state.

### App components

- **Buttons:** primary (one per screen), secondary, text, danger. Height 48, full width in sticky footers. States: default, pressed, disabled with a reason line, loading (spinner keeps width).
- **Text field:** label above, value, help, error below with an icon. States: empty, focused, filled, error, disabled. Variants: money with GHS prefix and numeric keypad, phone with number keypad, search, with barcode button.
- **Quantity stepper:** minus, value, plus, tap value to type. Handles decimals when the unit allows.
- **Number pad:** large custom pad for amounts, with hold-to-delete. PIN pad variant with lockout state.
- **Product row:** 56 px tall with optional thumbnail, name in up to two lines, variant, price, stock. States: in stock, low, out, negative, tapped, in basket with a count. Long names wrap, price is never cut.
- **Basket footer:** item count and total, sticky, tappable to expand.
- **Sale row:** time, number, customer or Walk-in, amount, method icon, status badge, waiting-to-sync mark.
- **Money line:** label left, amount right, never truncated. Total variant.
- **Status badge:** per 3.4.
- **Sheet:** grab handle, title, scroll content, sticky primary. Stays clear of the keyboard. Variants: action list, form, confirmation, destructive confirmation.
- **Tab bar:** icons with labels, badge counts.
- **Banner:** offline, provider paused, subscription, update required.
- **Toast:** one line, auto-hides, never the only record of a failure.
- **Skeleton:** matches the row shape. Empty state: one sentence with its main action.
- **Scanner:** camera viewport, torch toggle, last scan shown, manual entry fallback, permission-denied state.
- **Stepper header:** for onboarding, with step count and "Finish later".
- **Document capture:** guide frame, retake, upload progress, failed upload retry.
- **QR display:** maximum size with quiet zone, brightness raised automatically, amount above, sale code below in Mono.

### Web and console components

From Docavra's kit, restyled: buttons, inputs, select and combobox, date and range picker, table with sticky header and paging, filter bar, badges, tabs on routes, dialogs, drawers, jump-to, export confirmation, read-only record layout with a rail, figure tiles without icons, charts for trends. Console adds: queue row with age, document viewer with zoom and rotate, reason dialog, before-and-after diff, event payload viewer.

### Payment page components

Business header with verified mark, amount block, number field (network choice only after a failed try), opt-in checkbox with exact wording, primary button, waiting indicator (works without scripts), receipt block. Each with error, slow and already-paid states.

## 3.6 Interaction rules

These come from the owner's standing rules on Docavra and apply here.

- Actions a role cannot take are absent, not greyed. A temporary block, such as QR while offline, stays visible and explains itself.
- Records open as read-only views. A form appears only after Edit.
- A destructive or money-moving action asks once, in plain words, naming the amount and the person.
- Every export asks first.
- Search appears when a list passes 8 entries. Filters never appear on an empty list.
- Long content wraps or scales. Money and actions are never cut off. Test with the longest business name and largest amount on the smallest phone.
- Empty lists keep their main action.
- Skeletons follow the shape of the content. Every page of the dashboard and the console has its own, in `components/page-skeletons.tsx`: the frame draws the whole page while it finds out who is asking, and the page takes its records' shape from the same place. A new page adds its shape there.
- A record's actions sit on the part they change: one "Manage" menu a card, each line with what it does. The one that stops a business stands alone, last. An approval is shut until its checks pass, and says what is left.
- A shop's QR page (28 December 2026) takes two steps. First what is being paid for: a search box that finds products as they are typed, near spellings too, what was bought at that branch lately, and what is picked adding itself up at the shop's own prices; or an amount, under "Enter an amount instead". Then the MoMo number the prompt goes to. Stock is not shown, and a thing the book says is finished can still be paid for: the customer is holding it.
- The invoice a customer opens is the same sheet as its PDF, with Pay and Download above it.
- The phone app is light or dark, chosen under Theme on the Profile page (28 December 2026). It opens again to change. Both sets of colours are in `apps/mobile/src/ui/palette.ts`, and a test holds every pair of words and ground to 4.5:1.
- Paying less than the total puts the rest on the customer's credit by itself, on the web and the phone, and asks who is buying if nobody was named (owner, 28 December 2026). "They pay the rest another way now" splits the payment instead. Change is handed back at the counter and appears nowhere in Omari.
- An invoice only asks to be paid (owner, 28 December 2026). Issuing one takes nothing from stock and nobody owes it. Its first payment, at the shop or from the customer's own page, makes it a sale; what was not paid then is the customer's credit. Quotes are gone.
- The shop's QR and link stand on Home, for the branch picked, and under Shop QR in the menu.
- No optimistic updates on money. Stock and customer edits in the app are local-first, and marked until synced.
- Figure tiles carry no decorative icons.

## 3.7 Native patterns

Sheets replace modals. Swipe-back on iOS, system back on Android, and the back button dismisses sheets first. Pull to refresh triggers a sync on lists. Haptics on Paid, on a scan and on errors. Scanner beep with a mute setting. Keep the screen awake on the waiting and counting screens. Raise brightness on the QR screen and restore it after. Motion is short and functional, respects reduced-motion settings, and is never required to understand state.

---

# 4. Screen inventory by build phase

Tags: **(App)** merchant app, **(Web)** owner web, **(Console)**, **(Pay)** payment page, **(Bank)**.

## 4.0 Phase 0: Foundation

1. **App kit reference** (App). Every app component in every state.
2. **Web kit reference** (Web). Every web component, in Omari's tokens, light and dark.
3. **Update required** (App). Blocks new digital sales, explains, links to the store, still syncs.
4. **Web errors** (Web). 403, 404, 500 with a request id, and maintenance, as one design set.
5. **Payment link not found** (Pay). Plain message. Tells the customer to ask the shop.

## 4.1 Phase 1: Identity, onboarding, staff, devices, console

**Sign-up and sign-in, app (8)**

6. **Welcome** (App). What Omari does in three short lines, Create account, Sign in.
7. **Phone number** (App). Ghana prefix, big field. Invalid and rate-limited states.
8. **Enter code** (App). Six digits, autofill, resend with a timer, wrong and expired states.
9. **Create password** (App). With reveal and simple rules.
10. **Sign in** (App). Phone and password, forgot link.
11. **Reset password** (App). Phone, code, new password.
12. **Choose business** (App). For a person at several businesses, with role and branch per row.
13. **Waiting for approval** (App). A new phone awaiting an Owner or Manager's approval.

**Onboarding, app (11)**

14. **Business details** (App). Name, category, registered or informal.
15. **First branch** (App). Name, location, optional digital address.
16. **Ghana Card** (App). Number entry, front capture, back capture.
17. **Selfie** (App). Guide frame and retake.
18. **Business documents** (App). Registered: certificate and TIN. Informal: photo of the trading place.
19. **Settlement wallet** (App). Network, number, explains payouts arrive here and on what timing.
20. **Wallet code** (App). OTP to the wallet's number, with a name check result where available.
21. **Review and submit** (App). Everything, each with an edit link. Accept terms.
22. **Application status** (App). In review, with the expected time, and what happens next. Help and delete account.
23. **More information needed** (App). The operator's message, with only the affected step reopened.
24. **Approved and Not approved** (App). Approved leads to first products. Not approved shows the reason and how to reapply.

**PIN, staff, branches, devices, app (13)**

25. **Set PIN** (App). Enter and confirm, biometrics offer.
26. **Unlock** (App). Laid out like sign-in: logo, name, six PIN boxes, biometrics, lockout, forgot, sign out.
27. **Switch staff.** Removed 26 Dec 2026: each person uses their own phone.
28. **Staff list** (App). Name, role, branches, status.
29. **Invite staff** (App). Phone, name, role, branches, what that role can do in plain words.
30. **Staff detail** (App). Read-only view, edit, suspend, remove.
31. **Accept invitation** (App). Business name and inviter, then set password and PIN.
32. **Branches** (App). List.
33. **Branch form** (App). Add or edit. Close, with reasons if blocked.
34. **Devices.** Removed from the app 26 Dec 2026. The web dashboard lists phones.
35. **Device detail.** Removed from the app 26 Dec 2026. Rename and remove on the web.
36. **Transfer ownership.** Removed from the app 26 Dec 2026. Asked for through Support.
37. **Close business or delete account** (App). Download my records first, then close or delete, each with one line, step-up and confirmation.

**Web, owner (6)**

38. **Sign in** (Web). Phone and password, and a code on a new browser for someone who has asked for that in Profile.
39. **Choose business** (Web).
40. **Staff** (Web). Register and record. **Access** gives one person more or less than their role. **Roles** (Owner) is a grid of what each role allows, as in the console.
41. **Branches** (Web). Register and record.
42. **Devices** (Web). Register with revoke.
43. **Audit trail** (Web). Filterable list including operator reads, with before and after.

**Console (15)**

44. **Sign in and TOTP** (Console). The code only for an operator with an authenticator. Adding one, its recovery codes and removing it are in Settings, open to every operator.
45. **Verification queue** (Console). Oldest first, with age, category and registered or informal.
46. **Verification case** (Console). Details beside documents, checklist, name comparison, history of submissions. Document views are audited.
47. **Request more information** (Console). Dialog per item, with the message the merchant will see.
48. **Reject** (Console). Reason dialog.
49. **Businesses** (Console). Register with status filters and search.
50. **Business record** (Console). Read-only profile, staff, branches, devices, settlement, flags, notes. Sensitive parts ask for a reason.
51. **Suspend or reinstate** (Console). Reason dialog, naming effects.
52. **Reason prompt** (Console). Reused when opening a sensitive record.
53. **Platform settings** (Console). Website holds the phone, WhatsApp, email, hours, address and map place the public site shows; the site shows stand-ins and stays out of search until they are set. Grouped, each with a description and effective date where money is involved.
54. **Feature flags** (Console). Global and per business.
55. **Operators** (Console). Register, invite, deactivate. A table: name with email, role, status, how they sign in, actions.
56. **Operator roles** (Console). Permission matrix.
57. **Audit browser** (Console). Filter by actor, business and action, with row diffs.
58. **Legal versions** (Console). Edit opens the words in force and publishes the change as a new version. View acceptance and earlier versions.

**Public (3)**

59. **Landing** (Web). What it does, how a merchant joins, store links. No invented claims.
60. **Terms** (Web).
61. **Privacy** (Web). Includes a notice for paying customers.

## 4.2 Phase 2: Catalogue and stock core

**App (15)**

62. **First products guide** (App). Scan, type or import on web. Skippable.
63. **Products** (App). Search, categories, scan button, archived filter.
64. **Product record** (App). Variants, units, prices, stock per branch, history link. Cost hidden by role.
65. **Add or edit product** (App). Name, category, kind, photo, tracked or not. Advanced options folded away.
66. **Variants** (App). Sheet with size and colour, add and remove.
67. **Sold as** (App). Selling units, each with factor, price and barcode. A plain example: "1 carton = 24 pieces".
68. **Scanner** (App). Per 3.5.
69. **Unknown barcode** (App). Sheet: search and link, or create.
70. **Stock** (App). Search, low-stock filter, value for permitted roles.
71. **Stock item** (App). In stock, held for sales, cost if permitted, movements with sources.
72. **Receive stock** (App). Items, quantities, cost, supplier text. Works by scanning.
73. **Receive confirmation** (App). New quantity and average cost per line.
74. **Adjust stock** (App). Reason, quantity, note, manager rule.
75. **Low stock** (App). List, with quick receive.
76. **First sync** (App). Progress with resume, and data use notice.

**Web (11)**

77. **Products** (Web). Register with search, filters and bulk archive.
78. **Product record** (Web). Read-only with variants, units, branch prices, stock, price history.
79. **Product form** (Web). Full form.
80. **Categories** (Web). With drag to reorder.
81. **Import: upload** (Web). Template download, and file drop.
82. **Import: preview** (Web). Row-level errors, valid count, what will happen.
83. **Import: result** (Web). Created, skipped, download errors.
84. **Stock overview** (Web). Register by item and branch, with value and thresholds.
85. **Movements** (Web). Filterable ledger, each row linked to its source.
86. **Stock receipts** (Web). List, record and form.
87. **Adjustment** (Web). Dialog with reason.

## 4.3 Phase 3: Sales and offline

**Selling, app (15)**

88. **Sell** (App). The most important screen. Search, scan, recent and favourite items as large tiles, basket footer, Quick sale. Staff name visible. Works offline.
89. **Item sheet** (App). Quantity, Sold as choice, price, discount, batch only if tracked.
90. **Basket** (App). Lines, edit, customer, discount, tax if on, total, Charge.
91. **Quick sale** (App). Number pad, optional note, Charge.
92. **Choose customer** (App). Sheet with search, Walk-in, Add.
93. **Add customer** (App). Sheet: phone, name, Agreed to messages with exact wording.
94. **Payment method** (App). Four choices, Cash, Mobile money, Credit and Transfer, and one button. Cash shows the change to give.
95. **Cash** (App). Amount received, quick amounts, change due in large type.
96. **On credit** (App). Customer required, balance before and after, due date, limit warning.
97. **Direct MoMo or transfer** (App). Amount, reference, note that it counts as Recorded.
98. **Mixed payment** (App). Add methods until the total is met. One digital method at most.
99. **Manager approval.** Removed 26 Dec 2026: a discount over the person's limit is refused at the counter.
100.  **Sale complete** (App). Amount, number, Recorded or Confirmed, share the receipt as a PDF, New sale as the main action.
101.  **Stock warning** (App). Sheet: not enough in stock by the book, sell anyway or change.
102.  **Not enough credit limit** (App). Sheet with Manager override.

**Sales, app (9)**

103. **Sales** (App). The whole shop's sales: Today, or Every day grouped by day, with totals and waiting-to-sync marks.
104. **Sale record** (App). Lines, methods, status badges, customer, who, device, flags, return action.
105. **Return: choose lines** (App). What can still be returned.
106. **Return: stock and refund** (App). Restock or damaged per line, refund method, amount.
107. **Return: confirm and done** (App).
108. **Needs details** (App). Quick sales and customer-started payments without products.
109. **Attach products** (App). Basket-like, must total the sale, states the date used.
110. **Sync status** (App). Queue, oldest age, last success, Sync now, what's blocked.
111. **Needs attention** (App). Rejected and flagged items, each with what to do.

**Web (6)**

112. **Sales** (Web). Register with date, branch, staff, method and evidence filters.
113. **Sale record** (Web). Read-only with linked movements, payments, customer, return history.
114. **Return** (Web). Dialog flow for managers.
115. **Needs attention** (Web). Negative stock, clock drift, offline overrides, for review.
116. **Held operations** (Web). From revoked devices, or staff suspended or no longer allowed. A table; Review shows what was sold, how it was paid and why it is held, then accept or reject with a reason.
117. **Daily summary** (Web). Per branch, per staff, by method.

## 4.4 Phase 4: Layer One payments

**App (17)**

118. **Waiting for payment** (App). QR at maximum size, amount, USSD instructions with shop code and sale code, time left, Not paid yet, Cancel. Screen stays awake.
119. **Checking** (App). Per 3.4.
120. **Paid** (App). Per 3.4.
121. **Payment failed** (App). Reason, retry, other method.
122. **Sale expired** (App). What happened, and cash return if mixed.
123. **Cancel sale** (App). Sheet. Blocked with an explanation while a payment is live.
124. **Provider paused** (App). Banner and explanation on method choice.
125. **Wallet settings** (App). Current wallet masked, status, Change.
126. **Change wallet** (App). Steps: new number and network, code, name check, confirm, under review, cooling period with a date.
127. **Payouts** (App). By day, gross, fees, net, Paid out or pending.
128. **Payout detail** (App). Its payments.
129. **Payment record** (App). Method, number masked, time, gross, fees, net, Confirmed, payout state.
130. **Payment needs attention: list** (App).
131. **Late payment** (App). Plain explanation with two choices: complete the sale, or record a refund.
132. **Payment issue detail** (App). Wrong amount or payout check, what Omari is doing.
133. **Shop QR** (App). Static code for this branch, share, shop code.
134. **Send payment link** (App). For a credit balance, previews SMS and credit use.

**Payment page (10)**

135. **Pay this sale** (Pay). Per 2.4.
136. **Pay this shop** (Pay). Static QR, with amount entry first.
137. **Approve on your phone** (Pay). Waiting, per-network help for a missed prompt, no PIN reminder.
138. **Paid** (Pay). Green, amount, business, receipt link.
139. **Payment failed** (Pay). Reason, try again.
140. **Link expired** (Pay). Ask the shop for a new code.
141. **Already paid** (Pay). Opens the receipt.
142. **Too many attempts** (Pay). Plain wait message.
143. **Challenge** (Pay). Only when limits trip.
144. **Not available now** (Pay). Provider paused, with a suggestion to pay another way.

**USSD script (1)**

145. **USSD menus** (USSD). In 4.5.

**Web (6)**

146. **Payments** (Web). Register with status, method, payout filters.
147. **Payment record** (Web). Same as the app, with fuller detail.
148. **Payouts** (Web). Register and detail.
149. **Mobile money problems** (Web). List and resolution. A tab of Needs attention, beside Sales to confirm.
150. **Shop QR printing** (Web). Print sheet per branch with serial, rotate.
151. **Wallet settings** (Web). View and change.

**Console (12)**

152. **Wallet change queue** (Console). With age and risk notes.
153. **Wallet change case** (Console). Old and new, name check, business history, approve or reject.
154. **Payments search** (Console). Reference, phone, business, status.
155. **Payment detail** (Console). State history, destination snapshot, fees, events.
156. **Event viewer** (Console). Raw payload, signature verdict, processing result.
157. **Reconciliation runs** (Console). Date, counts, outcome, Run now.
158. **Run detail** (Console). Matched, applied, raised.
159. **Exceptions queue** (Console). By kind, age and owner.
160. **Exception detail** (Console). What happened and what to do about it lead, by kind; then a timeline, the payment, references to copy, the sale. Resolution with a reason.
161. **Provider refund** (Console). Maker and checker steps.
162. **Provider health** (Console). Per-network success rate, delays, the pause switch.
163. **Settlement statements** (Console). By day, against the provider's amounts.

## 4.5 USSD script

Each screen fits one message. `YY` and names are examples.

```
*XXX*YY#
Welcome to Omari.
Enter shop code:

1234567
Hafsa Stores, Tamale
1 Pay a sale code
2 Enter an amount
0 Cancel

1
Enter sale code:

482913
Pay GHS 90.00 to Hafsa Stores?
1 Yes
2 No

(new customer only, if the shop has messages on)
Get offers from Hafsa Stores by SMS?
1 Yes
2 No

(end of session)
Approve the MoMo prompt on your phone to pay.
Omari never asks for your PIN here.
```

**Errors:** "That shop code is not right. Try again:" (three tries). "No open sale with that code. Ask the shop." "This shop cannot take payments right now." "Amount must be between GHS 1 and GHS X."

## 4.6 Phase 5: Stock depth

**Batches and expiry (7)**

164. **Batch fields on receive** (App). Batch number, expiry, shown only for tracked items.
165. **Batches of an item** (App). By expiry, with quantities.
166. **Expiring soon** (App). 30, 60, 90 days, branch filter.
167. **Expired stock warning** (App). Sheet. Blocks a Cashier, Manager override.
168. **Write off expired** (App). Quantity, reason, confirm.
169. **Who bought this batch** (Web). List with customers where recorded.
170. **Expiry report** (Web). Register by item and branch, with value.

**Transfers (6)**

171. **Transfers** (App). In and out, with status.
172. **New transfer** (App). Destination, items by scan, batch if tracked.
173. **Transfer record** (App). Lines, status, cancel for managers.
174. **Receive transfer** (App). Confirm quantities, difference with a reason.
175. **Transfers** (Web). Register.
176. **Transfer record** (Web).

**Stocktakes (7)**

177. **Stocktakes** (App). List with status.
178. **New stocktake** (App). Whole branch or categories.
179. **Count** (App). Scan or search, enter count, no book figure, saved locally, progress. Screen stays awake.
180. **Review variances** (App). Sorted by value, Manager only.
181. **Post stocktake** (App). Summary and confirmation.
182. **Stocktakes** (Web). Register, record with variances, linked recipes for ingredients.
183. **Late sale after count** (Web). Flag with correction action.

**Recipes (5)**

184. **Recipes** (App). List with current version.
185. **Edit recipe** (App). Ingredients, quantities, resulting cost if permitted.
186. **Recipes** (Web). Register and record with version history.
187. **Edit recipe** (Web).
188. **Ingredient shortfall note** (App). Flag shown on a sale record and in Needs attention.

## 4.7 Phase 6: Customers, credit, consent and SMS

**Customers and credit, app (9)**

189. **Customers** (App). Search, balance filter, messages filter.
190. **Customer record** (App). Contact, balance, purchases, consent state, notes, actions.
191. **Edit customer** (App).
192. **Credit account** (App). Entries, balance, due date, limit.
193. **Record repayment** (App). Cash or send link, works offline for cash.
194. **Send reminder** (App). Preview, credit use.
195. **Write off** (App). Reason and confirmation.
196. **Record agreement** (App). Sheet with the exact wording and who recorded it.
197. **Who owes** (App). List by amount and age, with bulk reminder.

**Messages, app (6)**

198. **Messages to customers** (App). List with status and results.
199. **New message: write** (App). Text with live count, merge fields, stop link shown and fixed.
200. **New message: audience** (App). Choices with live recipient count.
201. **New message: review and send** (App). Count, credits, sender, when.
202. **Message results** (App). Delivered, failed, skipped, opt-outs.
203. **SMS credits** (App). Balance and history. On iOS, no purchase link (design 11.5).

**Payment page additions (2)**

204. **Receipt** (Pay). The same sheet as its PDF: business, items, methods, tax, number, Confirmed label, masked phone.
205. **Stop messages** (Pay). One-tap, confirmation with the business's name, undo.

**Web (13)**

206. **Customers** (Web). Register.
207. **Customer record** (Web).
208. **Customer import** (Web). With attestation wording.
209. **Customer export** (Web). Step-up and confirmation.
210. **Credit book** (Web). Register with ageing.
211. **Messages** (Web). Register.
212. **New message** (Web). One page with the same parts as the app.
213. **Message results** (Web).
214. **Sender name** (Web). Current sender, request own, status.
215. **SMS credits** (Web). Balance, packs, buy, history.
216. **Buy credits result** (Web). Success, pending, failed.
217. **Receipt settings** (Web). On or off, and footer text.
218. **Message settings** (Web). Marketing on or off, opt-in wording preview.

**Console (4)**

219. **Sender ID approvals** (Console). Queue and decision.
220. **Messaging overview** (Console). Volumes, failures, provider balance, failover.
221. **Pause a business's sending** (Console). Reason dialog.
222. **Complaints** (Console). Record and link to a business.

## 4.8 Phase 7: Expenses, tax and reports

**App (7)**

223. **Home** (App). Owner and Manager: today's sales, confirmed and recorded, pending, low stock, items needing attention. Not a chart wall.
224. **Reports** (App). List by what the role can see.
225. **Daily summary** (App).
226. **Sales report** (App). Period, branch, evidence split, product-detail coverage.
227. **Stock report** (App). Value, low stock, variances.
228. **Credit report** (App). Totals and ageing.
229. **Expenses and add expense** (App). List and sheet with photo.

**Web (17)**

230. **Home** (Web). Today, this month, exceptions, unsettled, devices, expiring.
231. **Reports hub** (Web). Opens on an overview for the days chosen (12 November 2026): what was sold with how it moved against the days before, the sales over the days as columns split by what stands behind the money, what brought in most, and mobile money; then every report as a card. Each report leads with its figures and draws what it can (columns over time, ranked bars, a bar cut to shares) above the table that holds the exact figures. A cashier and a stock keeper see their one report as a card, with no overview. From 28 December 2026 the page opens on the business statement (item 231a), then the daily summary, sales, profit, stock and tax, then the overview, and every other report under "More reports". A printed report carries the shop's logo, name, place and phone, the days, who printed it, and page numbers.
     231a. **Business statement** (Web, App, public). Purchases, sales, payments received, payments that failed, returns, expenses and credit for any days, as a PDF and an Excel file, for the owner and managers who may see cost. What the provider confirmed and what the shop recorded each have a total, and the two are never added together. Each statement keeps its figures for good under a random 12-character number; `/s` shows them to whoever types it or scans its code, and nothing of any customer. It covers a day at the least and 12 months at the most. The worker makes the files, so no request waits for one: the page asks how it is getting on and downloads it when it is ready, and it is kept for a day. A file is made only while the records still come to the same figures. Up to 5,000 lines are printed one by one; past that the PDF goes by day and Excel holds every line.
232. **Sales report** (Web).
233. **Payments report** (Web).
234. **Products report** (Web).
235. **Stock report** (Web).
236. **Customers report** (Web).
237. **Credit report** (Web).
238. **Expenses and profit report** (Web). States what it cannot see.
239. **Tax report** (Web).
240. **Staff report** (Web).
241. **Exceptions report** (Web).
242. **Export confirmation** (Web). Reused.
243. **Expenses** (Web). Register, record and form.
244. **Expense categories** (Web).
245. **Tax settings** (Web). TIN, rules with effective dates, inclusive or exclusive, source of default.
246. **Business settings** (Web). Profile, discount limits, return window, reservation expiry, selling beyond stock, feature switches such as batches and recipes.

**Report states on every report:** loading, empty, stale banner, device-not-synced warning, coverage note.

## 4.9 Phase 8: Plans, subscriptions and platform fees

**Web (5)**

247. **Plan and billing** (Web). Current plan, limits and use, fee rate, next invoice.
248. **Choose plan** (Web).
249. **Invoices** (Web). Register and record, with pay.
250. **Pay invoice result** (Web).
251. **Suspended notice** (Web). What still works, how to fix it.

**App (2)**

252. **Subscription status** (App). Read-only. iOS has no purchase link.
253. **Subscription banners** (App). Trial ending, past due, suspended, with what still works.

**Console (5)**

254. **Plans** (Console). Register.
255. **Plan form** (Console). Price, limits, fee, allowance, effective date.
256. **Subscriptions** (Console). Register with state filters.
257. **Manual payment or grant** (Console). Reason dialog.
258. **Revenue** (Console). Subscriptions, platform fees, SMS margin, by month.

## 4.10 Phase 9: Pilot hardening

259. **Support** (App and web). Send a message about anything, see Omari's answers, and read the help topics.
260. **Help** (Web). Same for owners.
261. **Pilot measures** (Console). The targets in design 1.7, per week.
262. **Stale devices** (Console). Devices with old queues, with contact details.
     262a. **Platform reports** (Console, 12 November 2026). Every business together for the days chosen, for an operator who may read businesses: what was sold and by how many businesses, the mobile money that went through and Omari's fee on it, sales over the days, who sold most, mobile money by network, messages sent, and where businesses stand now. Read from the same rollups a business's own reports read.

## 4.11 Phase 10: Bank assessment access

263. **Authorise a bank** (App). Bank, scope, period, what it can and cannot see, step-up.
264. **Authorisations** (Web). Register with revoke.
265. **Who read my data** (Web). Log of bank reads.
266. **Sign in and TOTP** (Bank).
267. **Businesses** (Bank). Those that authorised this bank, with period remaining.
268. **Business report** (Bank). Sales value, frequency, consistency, seasonality, inventory activity, evidence split, adjustments, coverage statement. Print-ready.
269. **Export** (Bank). Confirmation, watermark notice.
270. **Access ended** (Bank). Revoked or expired.
271. **Banks and bank users** (Console). Onboarding.

---

# 5. Prompts for Claude Design

Each prompt assumes sections 2 and 3 are supplied and the design system exists. Optionally add reference links in place of `[REFERENCES]`.

## 5.0 Design system and shells

> Design the design system and shells for Omari, a mobile-first app that lets small Ghanaian businesses sell, get paid by mobile money and track stock, following the attached UI specification sections 1 to 3 exactly. Optional references: [REFERENCES]. Produce: (1) the tokens from 3.1, refined only within its constraints; (2) a reference sheet of every App component in 3.5 in every state; (3) the status language in 3.4 shown side by side, tested at small size and in simulated bright light, because Paid must never be mistaken for waiting; (4) the merchant app shell for each role in 2.1 with tabs, top bar, sync status and offline banner; (5) the payment page in 2.4 on a 360 px phone; (6) the owner web shell in 2.2 and the console shell in 2.3, in light and dark, visibly different from each other. Plain, sturdy and honest, like a good receipt. No gradients, no shadows, no illustrations, no emoji. Native-feeling phone screens at 360 to 430 px with 48 px targets and 16 px body.

## 5.1 Phase 1, in five groups

> Using the design system, design the app sign-up and sign-in screens, 4.1 items 6 to 13, with all error, rate-limit and expired states.

> Design business onboarding, 4.1 items 14 to 24, as a one-task-per-screen stepper for someone who may be new to apps. Show document capture with retake and failed upload. Item 19 must explain that payouts arrive in this wallet and when. Show the in-review, needs-info, approved and not-approved outcomes.

> Design PIN, staff, branch and device screens, 4.1 items 25 to 37. Each person uses their own phone, and it must be obvious who is signed in.

> Design owner web items 38 to 43, using the kit.

> Design the console items 44 to 58. The verification case puts documents beside details with a checklist, built for an operator reviewing many cases accurately. Then design public pages 59 to 61 with no invented claims.

## 5.2 Phase 2, in two groups

> Design the app catalogue and stock screens, 4.2 items 62 to 76. Hide advanced options for simple shops. Item 67 needs a plain explanation of selling by piece and carton. Item 71's movements must show why stock changed, each with its source.

> Design the web catalogue and stock screens, 4.2 items 77 to 87, including the three import steps with row-level errors.

## 5.3 Phase 3, in three groups

> Design the Sell flow, 4.3 items 88 to 102. This is the most important flow in the product. A repeat item must sell in three taps with one thumb in a queue. Show Sell empty, with recent items, with a full basket, offline, and with the longest product names at the largest system font. Cash shows change due in large type. QR and USSD stay visible offline and explain themselves.

> Design sales, returns and sync, items 103 to 111. Show waiting-to-sync marks, and make Sync status reassuring and exact.

> Design the web sales screens, items 112 to 117.

## 5.4 Phase 4, in four groups

> Design the digital payment moment on the app, items 118 to 124, and show the states next to each other. Not paid yet, Checking, Paid, Failed and Expired must be unmistakable at arm's length. Paid is full-screen green and comes only from the server. The QR takes the screen, with the shop code and sale code readable for a customer using USSD.

> Design the rest of the app items 125 to 134: wallet change with its cooling period, payouts where Paid and Paid out are clearly different, and the late payment choice explained for a shopkeeper with no payment knowledge.

> Design the payment page, items 135 to 144, for a stranger on an old phone and a slow network deciding whether this is safe. The verified business name and amount dominate. Very light, no images, works with no custom font. It must feel trustworthy without decoration.

> Design web and console items 146 to 163. The console is a work tool for finance operators: payment state history, raw events, reconciliation runs, and an exception queue sorted by age and money.

## 5.5 Phase 5, in two groups

> Design batches, expiry and transfers, items 164 to 176, for people who are not stock professionals. Batch fields only appear on tracked items.

> Design stocktakes and recipes, items 177 to 188. The count screen hides the book figure and stays fast while scanning. Recipes are for a food vendor, not a chef system.

## 5.6 Phase 6, in three groups

> Design customers and the credit book, items 189 to 197. Item 192 reads like a clear account of who owes what. Item 196 shows the exact consent wording.

> Design messages to customers, items 198 to 205, including live recipient and credit counts, and the fixed stop link. Item 204 is the receipt page, item 205 the one-tap stop page.

> Design web and console items 206 to 222.

## 5.7 Phase 7, in two groups

> Design app Home and reports, items 223 to 229. Home is numbers a shopkeeper understands at a glance, not a chart wall. Confirmed and Recorded stay separate.

> Design the web reports and settings, items 230 to 246. Every report shows its coverage note and stale and not-synced states. The profit report says plainly what it cannot see.

## 5.8 Phase 8

> Design plans and billing, items 247 to 258. The suspended notice stresses what still works. The iOS status screen has no purchase link.

## 5.9 Phase 9

> Design help and the pilot console screens, items 259 to 262. Help explains Paid and Paid out in two plain sentences.

## 5.10 Phase 10

> Design bank access, items 263 to 271. The Owner's authorisation shows clearly what a bank will and will not see. The business report reads like a document a bank officer can print, with evidence classes unmistakable and no score anywhere.
