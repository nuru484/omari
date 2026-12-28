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
  type ShopPayView,
  type StopView,
  type InvoiceState,
  proofWord,
  type PublicInvoice,
  type PublicStatement,
  statementNumber,
} from "@omari/core";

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
.head{display:flex;flex-direction:column;align-items:center;text-align:center}
.logo{display:block;width:64px;height:64px;margin-bottom:12px;border-radius:16px;object-fit:contain}
.mark{display:grid;place-items:center;width:64px;height:64px;margin-bottom:12px;border-radius:50%;background:#fef2d3;color:#8a5600;font-size:22px;font-weight:600}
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
.foot{display:flex;align-items:center;justify-content:center;gap:8px;margin-top:28px}
`.replaceAll("\n", "");

// The logo under the words, for whoever knows it by sight.
const MARK = `<svg aria-hidden="true" viewBox="${LOGO.nameBox}" fill-rule="evenodd" style="display:block;height:18px"><path fill="${BRAND_GOLD}" d="${LOGO.gold}"/><path fill="${BRAND_BLACK}" d="${LOGO.arc}${LOGO.word}"/></svg>`;

/** A whole page: the document around a body, with what makes it refresh by itself. */
function page(options: {
  body: string;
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
  }<title>${e(options.title)}</title><style>${CSS}</style></head><body><main><div class="grow"><div class="card">${options.body}</div>${options.under ?? ""}</div><p class="help foot">Secured by ${MARK}</p></main></body></html>`;
}

/** Who is being paid: their logo, or their initial until they have one, and their name. */
const payee = (
  said: string,
  view: { branch?: string; business: string; logoUrl?: null | string },
  verified: boolean,
): string =>
  `<header class="head">${
    view.logoUrl
      ? `<img class="logo" src="/api/v1${e(view.logoUrl)}" alt="">`
      : `<span class="mark" aria-hidden="true">${e(Array.from(view.business.trim())[0]?.toUpperCase() ?? "")}</span>`
  }<p class="help">${said}</p><h1>${e(view.business)}</h1>${
    view.branch
      ? `<p class="help" style="margin-top:2px;overflow-wrap:anywhere">${e(view.branch)}</p>`
      : ""
  }${verified ? '<p class="verified">Verified business</p>' : ""}</header>`;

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

/**
 * A shop's own QR (design 7.13): the customer types what they are paying
 * and the wallet it comes from. The amount they typed comes back with a
 * refusal, so it is not typed twice.
 */
export function shopPage(
  token: string,
  view: ShopPayView,
  problem: null | ShopPayProblem = null,
  typedAmount = "",
  nonce: null | string = null,
): string {
  const [least, most] = [money(view.minAmount), money(view.maxAmount)];
  const refusal =
    problem && problem !== "amount" && problem !== "number"
      ? (REFUSAL[problem] ??
        (problem === "NO_ACTIVE_SETTLEMENT_ACCOUNT"
          ? "This shop cannot take mobile money here right now. Pay the shop another way."
          : ERRORS[problem].message))
      : null;
  const badAmount = problem === "amount";
  if (view.paused)
    return page({
      body: `${payee("Payment to", view, true)}${PAUSED}`,
      title: "Pay with Omari",
    });
  return page({
    body: `${payee("You are paying", view, true)}<form method="post" action="/shop/${e(token)}/submit">${
      refusal ? `<p class="alert" role="alert">${e(refusal)}</p>` : ""
    }<div><label for="amount">Amount to pay (GHS)</label><input id="amount" name="amount" type="text" inputmode="decimal" autocomplete="off" required maxlength="12" placeholder="0.00" aria-describedby="amount-help${
      badAmount ? " amount-error" : ""
    }"${typedAmount ? ` value="${e(typedAmount)}"` : ""}${
      badAmount ? ' aria-invalid="true"' : ""
    }>${
      badAmount
        ? `<p class="error" id="amount-error">Enter an amount from ${e(least)} to ${e(most)}, like 25 or 12.50.</p>`
        : ""
    }<p class="help" id="amount-help" style="margin-top:6px">Ask the shop how much to pay. From ${e(least)} to ${e(most)}.</p></div>${payerFields(view.business, problem === "number")}${humanCheck(problem, nonce)}<button type="submit">Pay</button></form>`,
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
  const lines =
    receipt.lines.length > 0
      ? `<section style="margin-top:24px"><h2>What you bought</h2><ul>${receipt.lines
          .map(
            (line) =>
              `<li><span>${e(count(line.count))} x ${e(line.name)}</span><span>${e(money(line.lineTotal))}</span></li>`,
          )
          .join("")}</ul></section>`
      : "";
  const paid =
    receipt.tenders.length === 0
      ? '<p style="margin-top:8px">There was nothing to pay.</p>'
      : `<ul>${receipt.tenders
          .map(
            (tender) =>
              `<li><span>${e(methodWord(tender.method))}<small>${
                tender.verified
                  ? "Confirmed by the mobile money provider"
                  : "Recorded by the shop"
              }</small></span><span>${e(money(tender.amount))}</span></li>`,
          )
          .join("")}</ul>`;
  return page({
    body: `<header>${
      receipt.brand.logoUrl
        ? `<img src="/api/v1${e(receipt.brand.logoUrl)}" alt="" style="display:block;max-width:160px;max-height:72px;margin-bottom:14px">`
        : ""
    }<p class="help">Receipt from</p><h1>${e(receipt.business)}</h1><p class="help" style="margin-top:4px;overflow-wrap:anywhere">${[
      receipt.brand.tagline,
      receipt.branch,
      receipt.brand.contactPhone && localPhone(receipt.brand.contactPhone),
    ]
      .filter((line) => line !== null)
      .map(e)
      .join(
        "<br>",
      )}</p></header><p class="amount">${e(money(receipt.total))}</p><p class="help" style="margin-top:4px">Sale <span class="id">${e(receipt.number)}</span>, ${e(when(receipt.occurredAt))}</p>${
      receipt.phone
        ? `<p class="help" style="margin-top:4px">For the customer on <span class="id">${e(receipt.phone)}</span></p>`
        : ""
    }${lines}<section style="margin-top:24px"><h2>How it was paid</h2>${paid}</section>${
      receipt.tax
        ? `<section style="margin-top:24px"><h2>Tax</h2><ul>${receipt.tax.parts
            .map(
              (part) =>
                `<li><span>${e(part.name)}, ${e(rateWord(part.rateBp))}</span><span>${e(money(part.amount))}</span></li>`,
            )
            .join("")}<li><span><strong>Tax in all</strong><small>${
            receipt.tax.inclusive
              ? "Inside the prices: the total already holds it"
              : "Added on top of the prices, and part of the total"
          }</small></span><span><strong>${e(money(receipt.tax.total))}</strong></span></li></ul>${
            receipt.tin
              ? `<p class="help" style="margin-top:8px">TIN <span class="id">${e(receipt.tin)}</span></p>`
              : ""
          }</section>`
        : ""
    }${
      receipt.footer
        ? `<p style="margin-top:24px;overflow-wrap:anywhere">${e(receipt.footer)}</p>`
        : ""
    }<a class="button" style="margin-top:24px" href="/r/${e(token)}/pdf">Download PDF</a>`,
    title: "Your receipt",
  });
}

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

/** A quote or an invoice, for the customer it was sent to: what it is for, what is left, and a way to pay. */
export function invoicePage(
  invoice: PublicInvoice,
  token: string,
  problem = false,
): string {
  const quote = invoice.kind === "QUOTE";
  const word = quote ? "Quote" : "Invoice";
  const part = invoice.left !== "0" && invoice.left !== invoice.total;
  const row = (label: string, value: string) =>
    `<li><span>${e(label)}</span><span>${e(value)}</span></li>`;
  const words = (title: string, text: null | string) =>
    text
      ? `<section style="margin-top:24px"><h2>${title}</h2><p style="margin-top:6px;white-space:pre-line;overflow-wrap:anywhere">${e(text)}</p></section>`
      : "";
  return page({
    body: `<header>${
      invoice.brand.logoUrl
        ? `<img src="/api/v1${e(invoice.brand.logoUrl)}" alt="" style="display:block;max-width:160px;max-height:72px;margin-bottom:14px">`
        : ""
    }<p class="help">${word} from</p><h1>${e(invoice.business)}</h1><p class="help" style="margin-top:4px;overflow-wrap:anywhere">${[
      invoice.brand.tagline,
      invoice.branch,
      invoice.brand.contactPhone && localPhone(invoice.brand.contactPhone),
      invoice.tin && `TIN ${invoice.tin}`,
    ]
      .flatMap((line) => (line ? [e(line)] : []))
      .join("<br>")}</p></header><p class="amount">${e(
      money(part ? invoice.left : invoice.total),
    )}</p><p class="help" style="margin-top:4px">${part ? `Left of ${e(money(invoice.total))}. ` : ""}${word} <span class="id">${e(invoice.number ?? "")}</span>${
      invoice.issuedOn ? `, ${e(dayText(invoice.issuedOn))}` : ""
    }</p><p class="help" style="margin-top:4px">${quote ? "Good until" : "Due"} ${e(dayText(invoice.dueOn))}</p>${
      STANDS[invoice.state]
        ? `<div class="box${invoice.state === "OVERDUE" ? " wait" : ""}"><p style="margin:0">${STANDS[invoice.state]}</p></div>`
        : ""
    }${
      problem
        ? '<div class="alert" role="alert" style="margin-top:20px">This cannot be paid here just now. Try again in a minute, or ask the shop.</div>'
        : ""
    }${
      invoice.payable
        ? `<form method="post" action="/i/${e(token)}/pay"><button type="submit">Pay ${e(money(invoice.left))} with mobile money</button></form>`
        : ""
    }<section style="margin-top:24px"><h2>For ${e(invoice.customer.name)}</h2><ul>${invoice.lines
      .map(
        (line) =>
          `<li><span>${e(line.name)}<small>${e(count(line.count))} ${e(line.unit)} at ${e(money(line.unitPrice))}${line.discount === "0" ? "" : `, less ${e(money(line.discount))}`}</small></span><span>${e(money(line.lineTotal))}</span></li>`,
      )
      .join("")}${(invoice.tax?.parts ?? [])
      .map((one) =>
        row(
          `${one.name}, ${rateWord(one.rateBp)}${invoice.tax?.inclusive ? ", inside the prices" : ""}`,
          money(one.amount),
        ),
      )
      .join("")}${row("Total", money(invoice.total))}${
      invoice.paid === "0" ? "" : row("Paid", money(invoice.paid))
    }${part ? row("Left to pay", money(invoice.left)) : ""}</ul></section>${words("Note", invoice.note)}${words("Terms", invoice.terms)}<a class="link" href="/i/${e(token)}/pdf">Download it as a PDF</a>`,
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

/** The paper itself could not be drawn, with why and what to do. */
export const statementGonePage = (why: "changed" | "ended"): string =>
  page({
    body:
      why === "changed"
        ? `<h1>Make this statement again</h1><p style="margin-top:12px">${e(ERRORS.STATEMENT_CHANGED.message)}</p>`
        : '<h1>This link has ended</h1><p style="margin-top:12px">A link to a statement works for ten minutes. Go back to Reports in Omari and download it again.</p>',
    title: "Business statement",
  });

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
