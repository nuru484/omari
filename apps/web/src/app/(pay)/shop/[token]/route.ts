import { isErrorCode } from "@omari/core";

import { readShop } from "@/lib/pay-api";
import {
  htmlResponse,
  notFoundPage,
  shopPage,
  troublePage,
} from "@/lib/pay-html";

/**
 * A shop's own QR opens here (design 7.13): plain HTML with no script,
 * like the payment page it leads to. The customer types what they pay.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params;
  const query = new URL(request.url).searchParams;
  const problem = query.get("problem");
  try {
    const view = await readShop(token);
    if (!view) return htmlResponse(notFoundPage("shop"), 404);
    return htmlResponse(
      shopPage(
        token,
        view,
        problem === "amount" || problem === "number" || isErrorCode(problem)
          ? problem
          : null,
        query.get("amount") ?? "",
        request.headers.get("x-nonce"),
      ),
    );
  } catch {
    return htmlResponse(troublePage(`/shop/${token}`), 502);
  }
}
