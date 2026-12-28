import { isErrorCode, Money } from "@omari/core";

import { isPayToken, priceBasket, readPicked, readShop } from "@/lib/pay-api";
import {
  htmlResponse,
  notFoundPage,
  shopPayPage,
  troublePage,
} from "@/lib/pay-html";

/**
 * The second step at a shop's QR: what the customer picked, or the amount
 * they typed, with what it comes to, and the number the prompt goes to.
 * What is wrong with either goes back to the first step.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params;
  if (!isPayToken(token)) return htmlResponse(notFoundPage("shop"), 404);
  const query = new URL(request.url).searchParams;
  const asked = query.get("problem");
  const problem = asked === "number" || isErrorCode(asked) ? asked : null;
  const back = (why: string, amount = "") =>
    new Response(null, {
      headers: {
        Location: `/shop/${token}?${new URLSearchParams({ ...(amount ? { amount } : {}), problem: why }).toString()}`,
      },
      status: 303,
    });
  try {
    const view = await readShop(token);
    if (!view) return htmlResponse(notFoundPage("shop"), 404);
    const nonce = request.headers.get("x-nonce");
    const values = query.getAll("i");
    if (values.length > 0) {
      const picked = readPicked(values);
      if (!picked) return back("NOT_FOUND");
      const basket = await priceBasket(request, token, picked);
      if ("refused" in basket) return back(basket.refused);
      return htmlResponse(
        shopPayPage(
          token,
          view,
          { amount: basket.total, basket },
          problem,
          nonce,
        ),
      );
    }
    const typed = (query.get("amount") ?? "").trim().slice(0, 20);
    let amount: bigint;
    try {
      amount = Money.parse(typed.replaceAll(",", ""));
    } catch {
      return back("amount", typed);
    }
    if (amount < BigInt(view.minAmount) || amount > BigInt(view.maxAmount))
      return back("amount", typed);
    return htmlResponse(
      shopPayPage(
        token,
        view,
        { amount: amount.toString(), basket: null },
        problem,
        nonce,
      ),
    );
  } catch {
    return htmlResponse(troublePage(`/shop/${token}`), 502);
  }
}
