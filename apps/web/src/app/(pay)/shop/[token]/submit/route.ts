import { Money, zPhone } from "@omari/core";

import { isPayToken, payShop } from "@/lib/pay-api";

/**
 * Where a shop's QR form posts. The amount typed in cedis becomes pesewas
 * here; the API makes the sale and starts the payment, and the browser
 * goes on to that sale's payment page. A refusal goes back to the form
 * with the amount typed, and which field was wrong.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params;
  if (!isPayToken(token)) return new Response(null, { status: 404 });
  const form = await request.formData();
  const text = (name: string) => {
    const value = form.get(name);
    return typeof value === "string" ? value.trim().slice(0, 20) : "";
  };
  const [typed, msisdn] = [text("amount"), text("msisdn")];
  // The amount goes back with a refusal so it is not typed twice. The
  // number does not: an address is kept in logs and in the browser's history.
  const back = (problem: string) =>
    seeOther(
      `/shop/${token}?${new URLSearchParams({ amount: typed, problem }).toString()}`,
    );

  // Filled only by a script: it is told nothing, and nothing is sent.
  if (text("website")) return seeOther(`/shop/${token}`);
  let amount: Money;
  try {
    amount = Money.parse(typed.replaceAll(",", ""));
  } catch {
    return back("amount");
  }
  if (!zPhone.safeParse(msisdn).success) return back("number");
  const human = form.get("cf-turnstile-response");
  const answer = await payShop(
    request,
    token,
    typeof human === "string" ? human : "",
    {
      amount: Money.toWire(amount),
      msisdn,
      // Ticked by the customer, or not sent at all: never assumed.
      optIn: form.get("optIn") === "1",
    },
  );
  if ("payToken" in answer) return seeOther(`/pay/${answer.payToken}`);
  // The number was checked above, so what the API found wrong is the amount.
  return back(
    answer.refused === "VALIDATION_FAILED" ? "amount" : answer.refused,
  );
}

// Relative, so the browser stays on the host it came in by. 303 turns the
// POST into a GET: a reload never sends the form again.
const seeOther = (location: string) =>
  new Response(null, { headers: { Location: location }, status: 303 });
