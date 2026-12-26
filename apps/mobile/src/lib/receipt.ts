import { BRAND_GOLD, LOGO, Money } from "@omari/core";

/** A sale as its receipt says it, whichever of the phone and the server told it. */
export interface Receipt {
  branch: string;
  business: string;
  customer: null | string;
  /** Where it can be opened and downloaded again; null for a sale from before receipts. */
  link: null | string;
  lines: { amount: string; count: string; name: string; price: string }[];
  note: null | string;
  number: string;
  paid: { amount: string; how: string }[];
  tax: null | string;
  total: string;
  when: string;
}

export const escapeHtml = (text: string) =>
  text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const e = escapeHtml;
const cedis = (wire: string) => Money.format(Money.fromWire(wire));

/** The paper a receipt is printed on: A5, in points. */
export const RECEIPT_PAPER = { height: 595, width: 420 };

/** The business's own look, with its logo's whole address. */
export interface ReceiptBrand {
  logo: null | string;
  phone: null | string;
  tagline: null | string;
}

/**
 * The receipt as the page a phone turns into a PDF. It needs no network;
 * a logo that cannot be fetched is left out by the page.
 */
export const receiptHtml = (
  receipt: Receipt,
  brand?: ReceiptBrand,
): string => `<!doctype html><html><head><meta charset="utf-8"><style>
@page{margin:28px}
*{box-sizing:border-box}
body{margin:0;font:13px/1.5 system-ui,Roboto,sans-serif;color:#1a1a1a}
header{display:flex;justify-content:space-between;gap:16px;padding-bottom:14px;border-bottom:3px solid ${BRAND_GOLD}}
h1{margin:0;font-size:19px;line-height:1.3;overflow-wrap:anywhere}
img{display:block;max-width:130px;max-height:56px;margin-bottom:10px}
.soft{color:#5c5850}.right{text-align:right;white-space:nowrap}
table{width:100%;margin-top:18px;border-collapse:collapse}
td{padding:8px 0;border-bottom:1px solid #e7e1d2;vertical-align:top}
td:last-child{text-align:right;white-space:nowrap;padding-left:12px}
small{display:block;color:#5c5850;font-size:11px}
.total td{border:0;padding-top:14px;font-size:19px;font-weight:700}
.plain td{border:0;padding:3px 0}
footer{margin-top:26px;font-size:11px;color:#5c5850;text-align:center;overflow-wrap:anywhere}
</style></head><body>
<header><div>${brand?.logo ? `<img src="${e(brand.logo)}" alt="" onerror="this.remove()">` : ""}<h1>${e(receipt.business)}</h1><div class="soft">${[
  brand?.tagline,
  receipt.branch,
  brand?.phone,
]
  .filter((line) => typeof line === "string" && line !== "")
  .map((line) => e(line ?? ""))
  .join(
    "<br>",
  )}</div></div><div class="right"><strong>Receipt</strong><div class="soft">${e(receipt.number)}<br>${e(receipt.when)}</div></div></header>
${receipt.customer ? `<p>For <strong>${e(receipt.customer)}</strong></p>` : ""}
<table>${
  receipt.lines.length > 0
    ? receipt.lines
        .map(
          (line) =>
            `<tr><td>${e(line.name)}<small>${e(line.count)} at ${e(cedis(line.price))}</small></td><td>${e(cedis(line.amount))}</td></tr>`,
        )
        .join("")
    : `<tr><td>${e(receipt.note ?? "Goods")}</td><td>${e(cedis(receipt.total))}</td></tr>`
}<tr class="total"><td>Total</td><td>${e(cedis(receipt.total))}</td></tr></table>
<table class="plain" style="margin-top:6px">${receipt.paid
  .map(
    (one) =>
      `<tr><td class="soft">${e(one.how)}</td><td>${e(cedis(one.amount))}</td></tr>`,
  )
  .join(
    "",
  )}${receipt.tax ? `<tr><td class="soft">Tax</td><td>${e(cedis(receipt.tax))}</td></tr>` : ""}</table>
<footer>Thank you for buying from us.${receipt.link ? `<br>${e(receipt.link)}` : ""}<br><svg viewBox="${LOGO.nameBox}" fill-rule="evenodd" style="height:16px;margin-top:10px"><path fill="${BRAND_GOLD}" d="${LOGO.gold}"/><path fill="#1a1a1a" d="${LOGO.arc}${LOGO.word}"/></svg></footer>
</body></html>`;
