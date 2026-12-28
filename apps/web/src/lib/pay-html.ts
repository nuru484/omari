import {
  BRAND_BLACK,
  BRAND_GOLD,
  LOGO,
  CONSENT_WORDING,
  type ErrorCode,
  ERRORS,
  localPhone,
  methodWord,
  rateWord,
  Money,
  PAYER_NETWORKS,
  type PayerNetwork,
  type PayView,
  Quantity,
  type SaleReceiptView,
  SHOP_BASKET_MAX,
  type ShopBasketView,
  type ShopPayView,
  type StopView,
  type InvoiceState,
  proofWord,
  type PublicInvoice,
  type PublicStatement,
  statementNumber,
} from "@omari/core";

import { proofLine, taxWord } from "./receipt-pdf";
import { SHOP_SCRIPT } from "./shop-script";

/*
 * The pages a customer sees (UI-SPEC 2.4, design 7.13): paying a sale, and
 * its receipt. Plain HTML built on the server, with their few styles in the
 * page and no script at all, so they open in a second on a slow phone and
 * on an old browser. The application's own runtime is several times the
 * 100 KB these pages are allowed, which is why they are not React pages.
 *
 * Everything shown is escaped here, once, by `e`.
 */

const e = (text: string): string =>
  text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");

const money = (wire: string) => Money.format(Money.fromWire(wire));
const count = (wire: string) => Quantity.format(Quantity.fromWire(wire));

const NETWORK_NAME: Record<PayerNetwork, string> = {
  AT: "AT",
  MTN: "MTN",
  TELECEL: "Telecel",
};

/** The catalogue speaks to the cashier; here the customer is reading. */
const REFUSAL: Partial<Record<ErrorCode, string>> = {
  PAYMENT_RATE_LIMITED:
    "Too many tries from here or to this number. Wait ten minutes, or pay the shop another way.",
  PROVIDER_UNAVAILABLE:
    "Mobile money is not working right now. Try again soon, or pay the shop another way.",
};

/** How often the waiting page asks again by itself. */
export const REFRESH_SECONDS = 3;

// Light only, one column, in the look of the app: a white card on pale grey.
// The two weights of its typeface are 10 KB each, and the page reads the
// same before they come. Colours are the kit's.
const CSS = `
@font-face{font-family:"Host Grotesk";font-weight:400;font-display:swap;src:url(/fonts/host-grotesk-400.woff2) format("woff2")}
@font-face{font-family:"Host Grotesk";font-weight:600 700;font-display:swap;src:url(/fonts/host-grotesk-600.woff2) format("woff2")}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;background:#f6f6f8;color:#101114;font:15px/1.5 "Host Grotesk",system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
main{max-width:440px;min-height:100vh;min-height:100dvh;margin:0 auto;padding:24px 16px;display:flex;flex-direction:column}
.grow{flex:1;display:flex;flex-direction:column;justify-content:center}
.card{padding:24px 20px;border-radius:16px;background:#fff}
h1{margin:2px 0 0;font-size:20px;line-height:1.3;font-weight:600;overflow-wrap:anywhere}
h2{margin:0;font-size:15px;line-height:1.4;font-weight:600}
p{margin:0}
.help{font-size:13px;color:#5d6472}
.head{display:flex;align-items:center;gap:14px}
.head>div{flex:1;min-width:0}
.head h1{margin:0;font-size:18px}
.head .help{line-height:1.35}
.under{display:flex;flex-wrap:wrap;align-items:center;gap:4px 8px;margin-top:4px}
.under .name{-webkit-line-clamp:1}
.under .verified{margin:0}
.logo{display:block;flex:none;width:56px;height:56px;border-radius:14px;object-fit:contain}
.mark{display:grid;place-items:center;flex:none;width:56px;height:56px;border-radius:50%;background:#fef2d3;color:#8a5600;font-size:22px;font-weight:600}
.amount{margin-top:20px;font-size:34px;font-weight:600;line-height:1.15;letter-spacing:-.02em}
.id{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:13px}
.verified{display:inline-flex;align-items:center;gap:6px;margin-top:10px;padding:3px 10px;border-radius:99px;background:#dcfae6;font-size:12px;font-weight:600;color:#067647}
.verified:before{content:"";width:9px;height:5px;margin-top:-3px;border:solid;border-width:0 0 2px 2px;transform:rotate(-45deg)}
.box{margin-top:20px;padding:16px;border:1px solid #e8e9ee;border-radius:14px;background:#fff}
.box.wait{border:0;background:#fef2d3}
.box.paid{margin-top:0;padding:32px 20px;border:0;background:#067647;color:#fff;text-align:center}
.box.paid h2{font-size:26px}
.box p{margin-top:8px}
.alert{padding:12px 14px;border-radius:10px;background:#fee4e2;color:#b42318;font-size:14px}
ul{margin:8px 0 0;padding:0;list-style:none}
li{display:flex;justify-content:space-between;align-items:baseline;gap:12px;padding:10px 0;border-bottom:1px solid #f1f2f6}
li:last-child{border-bottom:0}
li span:first-child{min-width:0;overflow-wrap:anywhere}
li span:last-child{flex:none;font-weight:600}
li small{display:block;font-size:13px;color:#5d6472}
form{margin-top:24px;display:flex;flex-direction:column;gap:18px}
label,legend{font-size:14px;font-weight:600}
fieldset{margin:0;padding:0;border:0;min-width:0}
input[type=tel],input[type=text]{display:block;width:100%;height:50px;margin-top:6px;padding:0 14px;border:1px solid #d0d3dc;border-radius:10px;background:#fff;color:inherit;font:inherit;font-size:16px}
#amount{height:60px;font-size:24px;font-weight:600}
input::placeholder{color:#8b91a0}
input[type=tel]:focus-visible,input[type=text]:focus-visible{outline:2px solid #101114;outline-offset:-1px}
input[aria-invalid=true]{border:2px solid #b42318}
.error{margin-top:6px;font-size:13px;color:#b42318}
.networks{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin-top:8px}
.networks label{display:flex;align-items:center;justify-content:center;gap:8px;height:48px;padding:0 8px;border:1px solid #d0d3dc;border-radius:10px;background:#fff;font-weight:400;cursor:pointer}
.networks label:has(:checked){border-color:#f0a30a;background:#fef2d3}
.check{display:flex;align-items:flex-start;gap:10px;font-size:13px;font-weight:400;color:#5d6472}
.check span{min-width:0;overflow-wrap:anywhere}
.check input{flex:none;width:20px;height:20px;margin:0;accent-color:#f0a30a}
button,.button{display:flex;align-items:center;justify-content:center;width:100%;min-height:52px;padding:8px 16px;text-align:center;border:0;border-radius:10px;background:#f0a30a;color:#101114;font:inherit;font-size:16px;font-weight:600;text-decoration:none;cursor:pointer}
button:hover,.button:hover{background:#d99308}
button:focus-visible,.button:focus-visible,a:focus-visible,summary:focus-visible{outline:2px solid #101114;outline-offset:2px}
.box.paid .button{margin-top:16px;background:#fff;color:#067647}
a{color:inherit}
.link{display:inline-flex;align-items:center;min-height:44px;margin-top:4px;font-weight:600}
details{margin-top:12px}
summary{min-height:44px;display:flex;align-items:center;font-weight:600;cursor:pointer}
.center{text-align:center}
.trap{position:absolute;left:-9999px;width:1px;height:1px;overflow:hidden}
main.wide{max-width:860px}
main.slim{max-width:560px}
main.top .grow{justify-content:flex-start}
[hidden]{display:none!important}
.find{position:relative;margin-top:20px}
.find input{margin:0;padding-left:44px;height:52px;border-radius:12px}
.find svg{position:absolute;left:15px;top:16px;width:20px;height:20px;color:#5d6472;pointer-events:none}
input[type=search]{display:block;width:100%;border:1px solid #d0d3dc;background:#fff;color:inherit;font:inherit;font-size:16px;appearance:none}
input[type=search]:focus-visible{outline:2px solid #101114;outline-offset:-1px}
.item{align-items:center}
.item img,.item i{flex:none;width:44px;height:44px;border-radius:10px;object-fit:cover;background:#f1f2f6}
.item i{display:grid;place-items:center;font-style:normal;font-weight:600;color:#5d6472}
.item>span:not(.steps){flex:1;min-width:0;overflow-wrap:anywhere;font-weight:400}
.item .add{width:auto;min-height:44px;padding:0 18px;flex:none;border-radius:99px;background:#fef2d3;color:#101114;font-size:14px}
.item .add:hover,.steps button:hover{background:#f8dfa0}
.name{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:3;overflow:hidden;overflow-wrap:anywhere}
.item.long{flex-wrap:wrap}
.item.long>span:not(.steps){flex-basis:calc(100% - 60px)}
.item.long .add,.item.long .steps{margin-left:auto}
#picked .item.long>span:not(.steps){flex-basis:100%}
.item .name{cursor:pointer}
.name.whole{display:block}
.steps{display:flex;align-items:center;flex:none}
.steps b{min-width:28px;text-align:center;font-weight:600}
.steps button{width:44px;min-height:44px;padding:0;border-radius:50%;background:#fef2d3;color:#101114;font-size:20px}
button:disabled{background:#e8e9ee;color:#5d6472;cursor:not-allowed}
.bar{position:sticky;bottom:0;margin:16px -20px -24px;padding:12px 20px 20px;border-top:1px solid #e8e9ee;border-radius:0 0 16px 16px;background:#fff}
.bar details{margin:0 0 8px}
.bar ul{max-height:36vh;margin:0;overflow-y:auto}
.quiet{background:#fff;color:#101114;border:1px solid #d0d3dc}
.quiet:hover{background:#f6f6f8}
.do{display:flex;flex-wrap:wrap;gap:10px;margin-bottom:16px}
.do form,.do .button{flex:1 1 220px;margin:0}
.paper{padding:48px;background:#fff;box-shadow:0 1px 3px rgba(16,17,20,.12);color:#1a1a1a;font:13px/1.45 Helvetica,Arial,sans-serif}
.paper .soft{color:#5c5850}
.paper .top{display:flex;justify-content:space-between;align-items:flex-start;gap:24px;padding-bottom:18px;border-bottom:3px solid #f0a30a}
.paper .top>*{min-width:0;overflow-wrap:anywhere}
.paper .logo{width:auto;max-width:200px;height:auto;max-height:75px;margin-bottom:14px;border-radius:0}
.paper h1{margin:0;font-size:20px;font-weight:700}
.paper .kind{margin:0 0 12px;font-size:32px;font-weight:700;line-height:1;text-align:right}
.paper dl{display:grid;grid-template-columns:auto auto;justify-content:end;gap:5px 20px;margin:0;text-align:right}
.paper dt{color:#5c5850}
.paper dd{margin:0;font-weight:700}
.paper table{width:100%;margin-top:26px;border-collapse:collapse}
.paper th{padding:8px 13px;background:#1a1a1a;color:#fff;font-size:12px;text-align:right;white-space:nowrap}
.paper td{padding:9px 13px;border-bottom:1px solid #e7e1d2;text-align:right;vertical-align:top;font-variant-numeric:tabular-nums}
.paper th:first-child,.paper td:first-child{width:46%;text-align:left;overflow-wrap:anywhere}
.paper .sums{margin:22px 0 0 auto;width:min(100%,360px)}
.paper .sums p{display:flex;justify-content:space-between;gap:16px;padding:4px 13px}
.paper .sums .big{margin-top:8px;padding:10px 13px;background:#fbf7ed;font-size:17px;font-weight:700}
.paper .strong{font-weight:700}
.paper .stamp{margin-top:18px;color:#f0a30a;font-size:26px;font-weight:700}
.paper .end{display:flex;justify-content:space-between;align-items:center;gap:16px;margin-top:40px;padding-top:12px;border-top:1px solid #e7e1d2;font-size:11px}
.slip{padding:40px}
.paper.slip .kind{margin:0 0 6px;font-size:18px}
.slip .top>:last-child{flex:none;text-align:right}
.slip .rows{margin-top:10px}
.slip .rows p{display:flex;justify-content:space-between;gap:16px;padding:4px 0}
.slip .rows span:first-child{min-width:0;overflow-wrap:anywhere}
.slip .rows span:last-child{flex:none;font-variant-numeric:tabular-nums}
.slip small{display:block;font-size:12px;color:#5c5850}
.slip .rows .line{padding:11px 0;border-bottom:1px solid #e7e1d2;font-size:14px}
.slip .rows .big{padding:18px 0 12px;font-size:22px;font-weight:700}
.slip .end{justify-content:center;border:0}
@media(max-width:560px){.paper{margin:0 -8px;padding:24px 16px}.paper .top{gap:14px}.paper .kind{font-size:22px}.paper h1{font-size:16px}.paper dl{grid-template-columns:auto;gap:1px}.paper dd{margin-bottom:5px}.paper .wide-only{display:none}.paper th,.paper td{padding-left:8px;padding-right:8px}.paper th:first-child,.paper td:first-child{width:auto}}
@media(min-width:561px){.paper .phone-only{display:none}}
@media print{body{background:#fff}main.wide,main.slim{max-width:none;padding:0}.do,.foot,.box{display:none}.paper{box-shadow:none;padding:0}}
.foot{display:flex;align-items:center;justify-content:center;gap:8px;margin-top:28px}
`.replaceAll("\n", "");

// The logo under the words, for whoever knows it by sight.
const MARK = `<svg aria-hidden="true" viewBox="${LOGO.nameBox}" fill-rule="evenodd" style="display:block;height:18px"><path fill="${BRAND_GOLD}" d="${LOGO.gold}"/><path fill="${BRAND_BLACK}" d="${LOGO.arc}${LOGO.word}"/></svg>`;

/** A whole page: the document around a body, with what makes it refresh by itself. */
function page(options: {
  /** Stands on the page itself, with no card around it. */
  bare?: boolean;
  body: string;
  /** Where the page begins and how wide it is; a small card in the middle without it. */
  look?: "top" | "top slim" | "top wide";
  /** Reloads this path after a few seconds, with or without scripts. */
  refresh?: string;
  title: string;
  /** Said in small print under the card. */
  under?: string;
}): string {
  return `<!doctype html><html lang="en-GH"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><meta name="color-scheme" content="light"><link rel="icon" href="/favicon.ico" sizes="any"><link rel="icon" type="image/png" sizes="192x192" href="/icons/icon-192.png"><link rel="apple-touch-icon" href="/icons/icon-192.png">${
    options.refresh
      ? `<meta http-equiv="refresh" content="${String(REFRESH_SECONDS)};url=${e(options.refresh)}">`
      : ""
  }<title>${e(options.title)}</title><style>${CSS}</style></head><body><main${options.look ? ` class="${options.look}"` : ""}><div class="grow">${options.bare ? options.body : `<div class="card">${options.body}</div>`}${options.under ?? ""}</div><p class="help foot">Secured by ${MARK}</p></main></body></html>`;
}

/** Who is being paid, on one line: their logo, or their initial until they have one, and beside it their name and branch. */
const payee = (
  said: string,
  view: { branch?: string; business: string; logoUrl?: null | string },
  verified: boolean,
): string =>
  `<header class="head">${
    view.logoUrl
      ? `<img class="logo" src="/api/v1${e(view.logoUrl)}" alt="">`
      : `<span class="mark" aria-hidden="true">${e(Array.from(view.business.trim())[0]?.toUpperCase() ?? "")}</span>`
  }<div><p class="help">${said}</p><h1 class="name">${e(view.business)}</h1>${
    view.branch || verified
      ? `<p class="under">${view.branch ? `<span class="help name">${e(view.branch)}</span>` : ""}${verified ? '<span class="verified">Verified business</span>' : ""}</p>`
      : ""
  }</div></header>`;

/** What is being bought: each line, and how the amount here relates to the whole sale. */
function items(view: PayView): string {
  if (view.items.length === 0) return "";
  const part =
    view.saleTotal !== view.amount
      ? `<p class="help" style="margin-top:8px">You pay ${e(money(view.amount))} here, of a sale of ${e(money(view.saleTotal))}. The rest is paid at the counter.</p>`
      : "";
  return `<section style="margin-top:24px"><h2>What you are buying</h2><ul>${view.items
    .map(
      (line) =>
        `<li><span>${e(count(line.count))} x ${e(line.name)}</span><span>${e(money(line.lineTotal))}</span></li>`,
    )
    .join("")}</ul>${part}</section>`;
}

/*
 * Where a missed prompt is found on each network. VERIFY the wording on
 * the client's account (design 8.2, item 10): only what is widely
 * published is stated, and the rest stays general.
 */
const MISSED_PROMPT = `<details><summary>No prompt on your phone?</summary><p>Keep this page open. On MTN, dial *170#, choose My Wallet, then My Approvals. On another network, open its mobile money menu and look for a payment waiting to be approved.</p><p>If nothing is there after a minute, tap Check again. You are not charged unless you approve.</p></details>`;

/** A field nobody sees and only a script fills: a form sent with it filled goes nowhere. */
const TRAP =
  '<div class="trap" aria-hidden="true"><label>Website<input type="text" name="website" tabindex="-1" autocomplete="off"></label></div>';

/**
 * Cloudflare's check that a person is there: only on the form given back
 * because its address or its shop's code was too busy. The one script a
 * payment page ever runs, stamped with the page's own nonce.
 */
const humanCheck = (problem: null | string, nonce: null | string): string => {
  const key = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
  return problem === "HUMAN_CHECK_REQUIRED" && key && nonce
    ? `<div class="cf-turnstile" data-sitekey="${e(key)}" data-size="flexible"></div><script nonce="${e(nonce)}" src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer></script>`
    : "";
};

/** The wallet a payment comes from, and the customer's own choice to hear from the shop. */
const payerFields = (
  business: string,
  badNumber: boolean,
  /** Whether the payer may agree to the business's messages: not when the business itself is paying Omari. */
  offerMessages = true,
  /** After a try that failed: a moved number is on another network than it looks. */
  askNetwork = false,
): string =>
  `${TRAP}<div><label for="msisdn">Your mobile money number</label><input id="msisdn" name="msisdn" type="tel" inputmode="tel" autocomplete="tel" required maxlength="20" placeholder="024 123 4567"${badNumber ? ' aria-invalid="true" aria-describedby="msisdn-error"' : ""}>${
    badNumber
      ? '<p class="error" id="msisdn-error">Enter a Ghana mobile money number, like 024 123 4567.</p>'
      : ""
  }</div>${
    askNetwork
      ? `<fieldset><legend>Moved to another network?</legend><p class="help">If you kept your number when you changed network, choose the one you are on now.</p><div class="networks">${PAYER_NETWORKS.map(
          (network) =>
            `<label><input type="radio" name="network" value="${network}"> ${NETWORK_NAME[network]}</label>`,
        ).join("")}</div></fieldset>`
      : ""
  }${
    offerMessages
      ? `<label class="check"><input type="checkbox" name="optIn" value="1"><span>${e(CONSENT_WORDING.text(business))}</span></label>`
      : ""
  }`;

/** Why a shop's QR page gave the form back: which field, or the API's refusal. */
export type ShopPayProblem = "amount" | "number" | ErrorCode;

const FIND =
  '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></svg>';

/**
 * A shop's own QR (design 7.13), the first of two steps: what is being paid
 * for. The customer looks for what they bought and picks it, and it adds
 * itself up; or types an amount, for a shop with no products here and for a
 * browser that runs no script. The number comes on the next page.
 */
export function shopPage(
  token: string,
  view: ShopPayView,
  problem: null | ShopPayProblem = null,
  typedAmount = "",
  nonce: null | string = null,
): string {
  const [least, most] = [money(view.minAmount), money(view.maxAmount)];
  if (view.paused)
    return page({
      body: `${payee("Payment to", view, true)}${PAUSED}`,
      title: "Pay with Omari",
    });
  const badAmount = problem === "amount";
  const refusal = problem && !badAmount ? shopRefusal(problem) : null;
  const pick = view.hasItems && nonce !== null;
  const amount = `<form method="get" action="/shop/${e(token)}/pay"${pick ? ' style="margin-top:8px"' : ""}><div><label for="amount">Amount to pay (GHS)</label><input id="amount" name="amount" type="text" inputmode="decimal" autocomplete="off" required maxlength="12" placeholder="0.00" aria-describedby="amount-help${
    badAmount ? " amount-error" : ""
  }"${typedAmount ? ` value="${e(typedAmount)}"` : ""}${
    badAmount ? ' aria-invalid="true"' : ""
  }>${
    badAmount
      ? `<p class="error" id="amount-error">Enter an amount from ${e(least)} to ${e(most)}, like 25 or 12.50.</p>`
      : ""
  }<p class="help" id="amount-help" style="margin-top:6px">Ask the shop how much to pay. From ${e(least)} to ${e(most)}.</p></div><button type="submit"${pick ? ' class="quiet"' : ""}>Pay</button></form>`;
  return page({
    body: `${payee("You are paying", view, true)}${
      refusal
        ? `<p class="alert" role="alert" style="margin-top:20px">${e(refusal)}</p>`
        : ""
    }${
      pick
        ? `<section id="shop" data-token="${e(token)}" data-most="${e(view.maxAmount)}" data-lines="${String(SHOP_BASKET_MAX)}"${problem === "NOT_FOUND" ? ' data-afresh="1"' : ""} hidden><form class="find" role="search">${FIND}<input id="find" type="search" autocomplete="off" maxlength="80" placeholder="Find what you bought" aria-label="Find what you bought" aria-controls="list"></form><h2 id="title" style="margin-top:20px">Bought here lately</h2><p class="help" id="said" role="status"></p><ul id="list"></ul></section><details${badAmount ? " open" : ""}><summary>Enter an amount instead</summary>${amount}</details><noscript><p class="help">To pick what you bought, turn on JavaScript in your browser.</p></noscript><form class="bar" id="bar" method="get" action="/shop/${e(token)}/pay" hidden><details><summary id="things">What you picked</summary><ul id="picked"></ul></details><button type="submit" id="pay">Pay</button></form><script nonce="${e(nonce)}">${SHOP_SCRIPT}</script>`
        : amount
    }`,
    ...(pick ? { look: "top" as const } : {}),
    title: "Pay with Omari",
    under: PRIVACY,
  });
}

const shopRefusal = (problem: ErrorCode | "number"): null | string =>
  problem === "number"
    ? null
    : (REFUSAL[problem] ??
      (problem === "NO_ACTIVE_SETTLEMENT_ACCOUNT"
        ? "This shop cannot take mobile money here right now. Pay the shop another way."
        : problem === "AMOUNT_MISMATCH"
          ? "A price has just changed. Check the new total before you pay."
          : problem === "EXPIRED_STOCK"
            ? "One of these is past its date. Show it to the shop before you pay."
            : problem === "NOT_FOUND"
              ? "The shop no longer sells one of these. Pick again."
              : ERRORS[problem].message));

/** What the second step is for: things picked, or an amount typed. */
export type ShopPaying =
  { amount: string; basket: null } | { amount: string; basket: ShopBasketView };

/**
 * The second step at a shop's QR: what it comes to, and the mobile money
 * number the prompt goes to. Everything it is for travels in the form, so
 * going back and forward changes nothing.
 */
export function shopPayPage(
  token: string,
  view: ShopPayView,
  paying: ShopPaying,
  problem: null | ShopPayProblem = null,
  nonce: null | string = null,
): string {
  const { amount, basket } = paying;
  const refusal = problem && problem !== "amount" ? shopRefusal(problem) : null;
  const hidden = (name: string, value: string) =>
    `<input type="hidden" name="${name}" value="${e(value)}">`;
  return page({
    body: `${payee("You are paying", view, true)}<p class="amount center">${e(money(amount))}</p>${
      basket
        ? `<ul style="margin-top:16px">${basket.lines
            .map(
              (line) =>
                `<li><span>${String(line.count)} x ${e(line.name)}</span><span>${e(money(line.total))}</span></li>`,
            )
            .join(
              "",
            )}${basket.taxAdded === "0" ? "" : `<li><span>Tax in the total</span><span>${e(money(basket.taxAdded))}</span></li>`}</ul>`
        : ""
    }<form method="post" action="/shop/${e(token)}/submit">${
      refusal ? `<p class="alert" role="alert">${e(refusal)}</p>` : ""
    }<p>Enter your MoMo number. You will get a prompt on that phone to approve the payment.</p>${
      basket
        ? basket.lines
            .map((line) => hidden("i", `${line.unitId}:${String(line.count)}`))
            .join("")
        : ""
    }${hidden("amount", amount)}${payerFields(view.business, problem === "number")}${humanCheck(problem, nonce)}<button type="submit">Send me the prompt</button></form><p class="center"><a class="link" href="/shop/${e(token)}">Change what you are paying for</a></p>`,
    title: "Pay with Omari",
    under: `<p class="help center" style="margin-top:16px">You approve the amount on your own phone before anything is paid. Omari will never ask for your MoMo PIN.</p>${PRIVACY}`,
  });
}

const PRIVACY =
  '<p class="help center" style="margin-top:8px"><a href="/privacy">How Omari uses your number</a></p>';

/** Shown in place of the form while mobile money is paused across Omari. */
const PAUSED =
  '<section class="box wait"><h2>Mobile money is not available right now</h2><p>Nothing was charged. Pay the shop another way, or try this page again later.</p></section>';

/**
 * The payment page: who is being paid, how much, and one thing to do.
 * Every state is the server's, so reloading shows the same thing. `error`
 * is why the last submit was refused, if it was.
 */
export function payPage(
  token: string,
  view: PayView,
  error: ErrorCode | null = null,
  nonce: null | string = null,
): string {
  const amount = e(money(view.amount));
  const path = `/pay/${e(token)}`;
  const canPay = view.state === "PAYABLE" || view.state === "FAILED";
  // A sale, or what the customer owes the shop from before (design 7.17).
  const owed = view.purpose === "CREDIT_REPAYMENT";
  // Or what a business buys from Omari itself: SMS credits (design 7.21).
  const toOmari = view.purpose === "PLATFORM";
  const what = owed
    ? "Paying what you owe, reference"
    : toOmari
      ? "Purchase"
      : "Sale";
  const badNumber = canPay && error === "VALIDATION_FAILED";
  const refusal =
    canPay && error && !badNumber
      ? (REFUSAL[error] ?? ERRORS[error].message)
      : view.state === "FAILED" && !badNumber
        ? "That payment did not go through. You can try again."
        : null;

  const head = payee(
    view.state === "PAID"
      ? "You paid"
      : view.state === "EXPIRED"
        ? "Payment to"
        : "You are paying",
    view,
    !toOmari,
  );

  let body: string;
  if (view.state === "PAID")
    body = `<section class="box paid" style="margin-top:20px"><h2>Paid</h2><p class="amount" style="margin-top:8px">${amount}</p><p>${owed ? "For what you owed, reference" : toOmari ? "Purchase" : "Sale"} <span class="id">${e(view.number)}</span></p>${
      view.receiptPath
        ? `<a class="button" href="${e(view.receiptPath)}">See your receipt</a>`
        : ""
    }</section><p class="center" style="margin-top:20px">${
      toOmari
        ? "What you paid for is on your Omari account now. You can close this page and go back to Omari."
        : "The shop has been told. You can close this page."
    }</p>`;
  else {
    body = `<p class="amount center">${amount}</p><p class="help center" style="margin-top:4px">${what} <span class="id">${e(view.number)}</span></p>`;
    if (view.state === "WAITING" && view.needsCode)
      body += `<form method="post" action="${path}/code">${TRAP}<div><label for="code">Code from your network</label><p class="help" style="margin-top:2px">Your network has texted you a code. Type it here to go on.</p><input id="code" name="code" type="text" inputmode="numeric" autocomplete="one-time-code" required maxlength="10" placeholder="123456"${error ? ' aria-invalid="true" aria-describedby="code-error"' : ""}>${
        error
          ? `<p class="error" id="code-error">${error === "OTP_INVALID" || error === "VALIDATION_FAILED" ? "That code is not right. Check the message and type it again." : e(ERRORS[error].message)}</p>`
          : ""
      }</div><button type="submit">Continue</button></form><p class="center" style="margin-top:12px"><a class="link" href="${path}">Check again</a></p>`;
    else if (view.state === "WAITING")
      body += `<section class="box wait"><h2>Approve on your phone</h2><p>A request for ${amount} is on its way to your phone. Approve it there with your PIN.</p><p>This page checks every few seconds. Keep it open.</p><a class="link" href="${path}">Check again</a>${MISSED_PROMPT}</section>`;
    if (view.state === "EXPIRED")
      body += toOmari
        ? '<section class="box"><h2>This purchase has expired</h2><p>Nothing was paid here. Start it again from Messages in Omari.</p></section>'
        : `<section class="box"><h2>${owed ? "This link has expired" : "This sale has expired"}</h2><p>Nothing was paid here. Ask the shop for a new ${owed ? "link" : "QR code"}.</p></section>`;
    if (view.state !== "EXPIRED") body += items(view);
    // UI-SPEC item 144: paused across Omari, the page says so and asks nothing.
    if (canPay && view.paused) body += PAUSED;
    else if (canPay)
      body += `<form method="post" action="${path}/submit">${
        refusal ? `<p class="alert" role="alert">${e(refusal)}</p>` : ""
      }${payerFields(view.business, badNumber, !toOmari, view.state === "FAILED")}${humanCheck(error, nonce)}<button type="submit">Pay ${amount}</button></form>`;
  }

  const under =
    (view.state === "PAID" || view.state === "EXPIRED"
      ? ""
      : '<p class="help center" style="margin-top:16px">Omari will never ask for your MoMo PIN.</p>') +
    PRIVACY;

  return page({
    body: head + body,
    under,
    ...(view.state === "WAITING" && !view.needsCode
      ? { refresh: `/pay/${token}` }
      : {}),
    title: view.state === "PAID" ? "Paid" : "Pay with Omari",
  });
}

const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
const two = (n: number) => String(n).padStart(2, "0");
/** "9 Nov 2026", from 2026-11-09. */
const dayText = (day: string) => {
  const [year = "", month = "", date = ""] = day.split("-");
  return `${String(Number(date))} ${MONTHS[Number(month) - 1] ?? ""} ${year}`;
};
/** "9 Nov 2026, 14:05" in Ghana's time, which is the world's own. */
const when = (iso: string) => {
  const at = new Date(iso);
  return `${String(at.getUTCDate())} ${MONTHS[at.getUTCMonth()] ?? ""} ${String(at.getUTCFullYear())}, ${two(at.getUTCHours())}:${two(at.getUTCMinutes())}`;
};

/**
 * A sale's receipt, for whoever holds its link (design 7.19): the shop,
 * what was bought and how it was paid. Nothing of who bought.
 */
export function receiptPage(receipt: SaleReceiptView, token: string): string {
  const { contactPhone, logoUrl, tagline } = receipt.brand;
  const row = (
    label: string,
    amount: string,
    small?: string,
    className = "soft",
  ) =>
    `<p class="${className}"><span>${e(label)}${small ? `<small>${e(small)}</small>` : ""}</span><span>${e(money(amount))}</span></p>`;
  const lines =
    receipt.lines.length === 0
      ? row("Goods", receipt.total, undefined, "line")
      : receipt.lines
          .map((line) =>
            row(
              line.name.replace(/, piece$/, ""),
              line.lineTotal,
              `${count(line.count)} bought`,
              "line",
            ),
          )
          .join("");
  const paid =
    receipt.tenders.length === 0
      ? '<p class="soft">There was nothing to pay.</p>'
      : receipt.tenders
          .map((tender) =>
            row(
              methodWord(tender.method),
              tender.amount,
              proofLine(tender.verified),
            ),
          )
          .join("");
  const { tax } = receipt;
  return page({
    bare: true,
    body: `<div class="do"><a class="button quiet" href="/r/${e(token)}/pdf">Download it as a PDF</a></div><article class="paper slip"><header class="top"><div>${
      logoUrl ? `<img class="logo" src="/api/v1${e(logoUrl)}" alt="">` : ""
    }<h1>${e(receipt.business)}</h1><p class="soft">${[
      tagline,
      receipt.branch,
      contactPhone && localPhone(contactPhone),
      receipt.tin && `TIN ${receipt.tin}`,
    ]
      .flatMap((one) => (one ? [e(one)] : []))
      .join(
        "<br>",
      )}</p></div><div><p class="kind">Receipt</p><p class="soft">${e(receipt.number)}<br>${e(when(receipt.occurredAt))}</p></div></header>${
      receipt.phone
        ? `<p class="soft" style="margin-top:18px">For the customer on ${e(receipt.phone)}</p>`
        : ""
    }<div class="rows">${lines}${row("Total", receipt.total, undefined, "big")}${paid}${
      tax
        ? tax.parts
            .map((part) =>
              row(`${part.name}, ${rateWord(part.rateBp)}`, part.amount),
            )
            .join("") + row(taxWord(tax.inclusive), tax.total)
        : ""
    }</div>${
      receipt.footer
        ? `<p style="margin-top:20px;overflow-wrap:anywhere">${e(receipt.footer)}</p>`
        : ""
    }<footer class="end">${MARK}</footer></article>`,
    look: "top slim",
    title: "Your receipt",
  });
}

/** "10 January 2027", as on the PDF. */
const longDay = (day: string) =>
  new Intl.DateTimeFormat("en-GB", {
    dateStyle: "long",
    timeZone: "UTC",
  }).format(new Date(`${day}T00:00:00Z`));
const STANDS: Record<InvoiceState, string> = {
  ACCEPTED: "You accepted this quote.",
  DECLINED: "This quote was turned down.",
  DRAFT: "",
  LAPSED: "This quote is out of date. Ask the shop for a new one.",
  OVERDUE: "This invoice is overdue.",
  PAID: "This invoice is paid. Thank you.",
  PART_PAID: "Part of this invoice is paid.",
  SENT: "",
  VOID: "This invoice was cancelled. There is nothing to pay.",
};

/**
 * A quote or an invoice as its customer opens it: the same sheet of paper as
 * the PDF, with what they can do about it above. A phone keeps the sheet and
 * puts how many, and at what price, under each name.
 */
export function invoicePage(
  invoice: PublicInvoice,
  token: string,
  problem = false,
): string {
  const quote = invoice.kind === "QUOTE";
  const word = quote ? "Quote" : "Invoice";
  const part = invoice.paid !== "0";
  const figure = (wire: string) => e(money(wire).replace("GHS ", ""));
  const fact = (label: string, value: null | string) =>
    value ? `<dt>${label}</dt><dd>${e(value)}</dd>` : "";
  const lines = (all: (null | string | undefined)[]) =>
    all.flatMap((one) => (one ? [e(one)] : [])).join("<br>");
  const sum = (label: string, value: string, className = "soft") =>
    `<p class="${className}"><span>${e(label)}</span><span>${e(money(value))}</span></p>`;
  const words = (title: string, text: null | string) =>
    text
      ? `<h2 style="margin-top:20px;font-size:13px;font-weight:700">${title}</h2><p class="soft" style="margin-top:4px;white-space:pre-line;overflow-wrap:anywhere">${e(text)}</p>`
      : "";
  const { address, name, tin } = invoice.customer;
  const { contactPhone, logoUrl, tagline } = invoice.brand;
  return page({
    bare: true,
    body: `${
      STANDS[invoice.state]
        ? `<div class="box${invoice.state === "OVERDUE" ? " wait" : ""}" style="margin:0 0 16px"><p style="margin:0">${STANDS[invoice.state]}</p></div>`
        : ""
    }${
      problem
        ? '<div class="alert" role="alert" style="margin-bottom:16px">This cannot be paid here just now. Try again in a minute, or ask the shop.</div>'
        : ""
    }<div class="do">${
      invoice.payable
        ? `<form method="post" action="/i/${e(token)}/pay"><button type="submit">Pay ${e(money(invoice.left))} with mobile money</button></form>`
        : ""
    }<a class="button quiet" href="/i/${e(token)}/pdf">Download it as a PDF</a></div><article class="paper"><header class="top"><div>${
      logoUrl ? `<img class="logo" src="/api/v1${e(logoUrl)}" alt="">` : ""
    }<h1>${e(invoice.business)}</h1><p class="soft">${lines([
      tagline,
      invoice.branch,
      contactPhone && localPhone(contactPhone),
      invoice.tin && `TIN ${invoice.tin}`,
    ])}</p></div><div><p class="kind">${word.toUpperCase()}</p><dl>${fact("Number", invoice.number)}${fact("Date", invoice.issuedOn && longDay(invoice.issuedOn))}${fact(quote ? "Good until" : "Due", longDay(invoice.dueOn))}${fact("Your order", invoice.reference)}</dl></div></header><p class="soft" style="margin-top:22px;font-size:12px">${quote ? "Quote for" : "Bill to"}</p><p style="font-size:16px;font-weight:700;overflow-wrap:anywhere">${e(name)}</p><p class="soft" style="white-space:pre-line;overflow-wrap:anywhere">${lines([address, tin && `TIN ${tin}`])}</p><table><thead><tr><th scope="col">Description</th><th scope="col" class="wide-only">Quantity</th><th scope="col" class="wide-only">Price (GHS)</th><th scope="col">Amount (GHS)</th></tr></thead><tbody>${invoice.lines
      .map(
        (line) =>
          `<tr><td>${e(line.name)}<span class="soft phone-only"><br>${e(count(line.count))} ${e(line.unit)} at ${figure(line.unitPrice)}</span>${line.discount === "0" ? "" : `<br><span class="soft">Less ${e(money(line.discount))}</span>`}</td><td class="wide-only">${e(count(line.count))} ${e(line.unit)}</td><td class="wide-only">${figure(line.unitPrice)}</td><td>${figure(line.lineTotal)}</td></tr>`,
      )
      .join(
        "",
      )}</tbody></table><div class="sums">${invoice.discount === "0" ? "" : sum("Discount given", invoice.discount)}${(
      invoice.tax?.parts ?? []
    )
      .map((one) =>
        sum(
          `${one.name}, ${rateWord(one.rateBp)}${invoice.tax?.inclusive ? " (in the prices)" : ""}`,
          one.amount,
        ),
      )
      .join("")}${
      part
        ? `${sum("Total", invoice.total, "strong")}${sum("Paid", invoice.paid)}${sum("Left to pay", invoice.left, "big")}`
        : sum("Total", invoice.total, "big")
    }</div>${
      invoice.state === "VOID" || invoice.state === "PAID"
        ? `<p class="stamp">${invoice.state === "VOID" ? "CANCELLED" : "PAID"}</p>`
        : ""
    }${words("Note", invoice.note)}${words("Terms", invoice.terms)}<footer class="end soft">${MARK}<span>${word} ${e(invoice.number ?? "")}</span></footer></article>`,
    look: "top wide",
    title: `${word} ${invoice.number ?? ""} from ${invoice.business}`,
  });
}

/**
 * A customer's stop link (design 7.18, UI-SPEC item 205): one press stops
 * a business's messages, and says so with the business's name. Opening the
 * page stops nothing, so a link that is only looked at is harmless. Right
 * after stopping, the same page lets a slip be undone.
 */
export function stopPage(token: string, view: StopView): string {
  const business = e(view.business);
  const form = (action: "STOP" | "UNDO", label: string, quiet = false) =>
    `<form method="post" action="/stop/${e(token)}/submit" style="margin-top:20px"><input type="hidden" name="action" value="${action}">${TRAP}<button type="submit"${
      quiet
        ? ' style="background:#fff;color:#1a1a1a;border:1px solid #1a1a1a"'
        : ""
    }>${label}</button></form>`;
  const body =
    view.state === "GRANTED"
      ? `<h1>Stop messages from ${business}?</h1><p style="margin-top:12px">You will get no more offers or news from ${business} by SMS. Receipts for what you buy, and reminders of anything you owe, are not offers and are not changed by this.</p>${form("STOP", "Stop these messages")}`
      : view.state === "WITHDRAWN"
        ? `<h1>You will get no more offers from ${business}</h1><p style="margin-top:12px">It is done. ${business} can no longer send you offers or news by SMS. This is for ${business} only: another shop you buy from is not changed.</p>${
            view.canUndo
              ? `<p class="help" style="margin-top:20px">Pressed by mistake?</p>${form("UNDO", "Keep getting these messages", true)}`
              : ""
          }`
        : `<h1>${business} does not send you offers</h1><p style="margin-top:12px">You have not agreed to get offers from ${business}, so there is nothing to stop.</p>`;
  return page({ body, title: "Stop messages" });
}

/** A link that opens nothing: said plainly, with what to do. */
export function notFoundPage(
  kind: "invoice" | "pay" | "receipt" | "shop" | "stop",
): string {
  return page({
    body:
      kind === "stop"
        ? '<h1>This link does not work</h1><p style="margin-top:12px">It may be typed wrongly. To stop messages from a shop, open the link at the end of a message it sent you, or tell the shop.</p>'
        : kind === "shop"
          ? '<h1>This shop code does not work</h1><p style="margin-top:12px">The shop may have replaced it. Nothing was paid. Ask the shop for their new code, or pay another way.</p>'
          : kind === "pay"
            ? '<h1>This payment link does not work</h1><p style="margin-top:12px">It may be typed wrongly, or the sale may be closed. Ask the shop for a new link or QR code.</p>'
            : kind === "invoice"
              ? '<h1>This invoice link does not work</h1><p style="margin-top:12px">It may be typed wrongly, or the shop may not have sent it yet. Ask the shop for the link again.</p>'
              : '<h1>This receipt link does not work</h1><p style="margin-top:12px">It may be typed wrongly, or the shop\'s phone may not have sent the sale yet. Try again in a little while, or ask the shop.</p>',
    title:
      kind === "receipt"
        ? "Your receipt"
        : kind === "invoice"
          ? "Your invoice"
          : kind === "stop"
            ? "Stop messages"
            : "Pay with Omari",
  });
}

/**
 * What Omari holds under a statement's number, for a lender to lay beside the
 * paper they were given: the business, the days and the totals, and nothing
 * of any customer.
 */
export function statementPage(one: PublicStatement): string {
  const { credit, expenses, failed, purchases, received, returns, sales } =
    one.summary;
  const row = (label: string, count: null | number, amount: string) =>
    `<li><span>${label}${count === null ? "" : `<small>${count.toLocaleString("en-GH")} ${count === 1 ? "record" : "records"}</small>`}</span><span>${e(money(amount))}</span></li>`;
  const part = (title: string, rows: string) =>
    `<section style="margin-top:24px"><h2>${title}</h2><ul>${rows}</ul></section>`;
  return page({
    body: `<header><p class="help">Statement <span class="id">${e(statementNumber(one.number))}</span></p><h1>${e(one.business)}</h1><p class="help" style="margin-top:4px;overflow-wrap:anywhere">${e(dayText(one.from))} to ${e(dayText(one.to))}<br>${one.covers ? `Branches: ${e(one.covers)}` : "All branches"}</p>${
      one.verified
        ? '<span class="verified">Business checked by Omari</span>'
        : '<p class="help" style="margin-top:10px">Omari had not yet checked who owns this business when this was made.</p>'
    }</header><div class="box"><p style="margin:0">Omari made this statement on ${e(dayText(one.issuedAt.slice(0, 10)))}. Lay these totals beside the paper you were given. If any is different, do not rely on the paper.</p></div>${part(
      "Payments received",
      row(
        proofWord(true),
        received.confirmed.count,
        received.confirmed.amount,
      ) +
        row(
          proofWord(false),
          received.recorded.count,
          received.recorded.amount,
        ),
    )}<p class="help" style="margin-top:8px">Recorded is the shop's own word, for cash and for money sent outside Omari. The two are never added together.</p>${part(
      "Everything else",
      row("Purchases", purchases.count, purchases.amount) +
        row("Sales", sales.count, sales.amount) +
        row("Of that, sold on credit", null, sales.onCredit) +
        row("Payments that failed", failed.count, failed.amount) +
        row("Returns", returns.count, returns.amount) +
        row("Expenses", expenses.count, expenses.amount) +
        (credit
          ? row("Credit paid back", null, credit.paidBack) +
            row("Owed by customers at the end", null, credit.owed)
          : ""),
    )}<a class="link" href="/s">Check another statement</a>`,
    title: `Statement of ${one.business}`,
  });
}

/** Where a lender types the number on a statement. */
export function statementFormPage(wrong?: string): string {
  return page({
    body: `<h1>Check a business statement</h1><p style="margin-top:12px">Type the number printed on the statement. Omari shows the totals it holds for it, to lay beside the paper.</p><form method="get" action="/s"><div><label for="number">Statement number</label><input id="number" name="number" type="text" required maxlength="40" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="7K4P-92QX-M3T0" value="${e(wrong ?? "")}"${wrong === undefined ? "" : ' aria-invalid="true" aria-describedby="wrong"'}>${
      wrong === undefined
        ? ""
        : '<p class="error" id="wrong" role="alert">Omari made no statement with this number. Check it against the paper: it has 12 letters and figures.</p>'
    }</div><button type="submit">Check it</button></form>`,
    title: "Check a business statement",
  });
}

/** The page could not be read: the customer is told to try again, never left with a blank. */
export function troublePage(retry: string): string {
  return page({
    body: `<h1>We could not load this page</h1><p style="margin-top:12px">Nothing was charged by opening it. Check your connection and try again.</p><a class="link" href="${e(retry)}">Try again</a>`,
    title: "Omari",
  });
}

/** An HTML answer that is never kept by a browser or anything between. */
export const htmlResponse = (html: string, status = 200): Response =>
  new Response(html, {
    headers: {
      "Cache-Control": "no-store",
      "Content-Type": "text/html; charset=utf-8",
    },
    status,
  });
