import type { PayCodeView, SaleRow } from "@omari/core";

import type { Api } from "./api";

/*
 * The branch's own QR (design 7.13): customers scan it and type what they
 * pay. Such a sale is made by no phone, so it is on none: the phone asks
 * the server for the code, and for what was paid and still needs saying
 * what it was for.
 */

export interface ShopQr {
  code: PayCodeView;
  /** Paid from the QR, with nobody having said yet what for. Newest first. */
  unexplained: SaleRow[];
}

/** The link a branch's QR carries: the web app's own address and the code's path. */
export const shopLink = (payUrl: string, code: PayCodeView): string =>
  `${payUrl.replace(/\/pay\/?$/, "")}${code.path}`;

/** The QR of the branch this phone is at, and its payments waiting for details. */
export async function readShopQr(api: Api): Promise<ShopQr> {
  const [code, waiting] = [
    (await api.request("GET", "/pay-code")) as PayCodeView,
    (await api.request("GET", "/sales/unexplained")) as { sales: SaleRow[] },
  ];
  return { code, unexplained: waiting.sales };
}
