import { Money, zPhone } from "@omari/core";

import { isPayToken, payShop, readPicked } from "@/lib/pay-api";

/**
 * Where the second step at a shop's QR posts: the number, with what it is
 * for and what that was shown to come to. The API makes the sale and starts
 * the payment, and the browser goes on to that sale's payment page. A
 * refusal goes back to the same step, which prices it all again.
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
  const values = form
    .getAll("i")
    .filter((value): value is string => typeof value === "string");
  const [amount, msisdn] = [text("amount"), text("msisdn")];
  // Filled only by a script: it is told nothing, and nothing is sent.
  if (text("website") || !/^\d{1,12}$/.test(amount))
    return seeOther(`/shop/${token}`);
  const items = values.length > 0 ? readPicked(values) : null;
  if (values.length > 0 && !items)
    return seeOther(`/shop/${token}?problem=NOT_FOUND`);
  // What it is for goes back with a refusal, so it is not picked twice. The
  // number does not: an address is kept in logs and in the browser's history.
  const back = (problem: string) => {
    const again = new URLSearchParams(
      items
        ? values.map((value) => ["i", value])
        : { amount: Money.format(Money.fromWire(amount)).replace("GHS ", "") },
    );
    again.set("problem", problem);
    return seeOther(`/shop/${token}/pay?${again.toString()}`);
  };
  if (!zPhone.safeParse(msisdn).success) return back("number");
  const human = form.get("cf-turnstile-response");
  const answer = await payShop(
    request,
    token,
    typeof human === "string" ? human : "",
    {
      amount,
      ...(items ? { items } : {}),
      msisdn,
      // Ticked by the customer, or not sent at all: never assumed.
      optIn: form.get("optIn") === "1",
    },
  );
  if ("payToken" in answer) return seeOther(`/pay/${answer.payToken}`);
  // The number was checked above, so what the API found wrong is the amount.
  return answer.refused === "VALIDATION_FAILED"
    ? seeOther(`/shop/${token}?problem=amount`)
    : back(answer.refused);
}

// Relative, so the browser stays on the host it came in by. 303 turns the
// POST into a GET: a reload never sends the form again.
const seeOther = (location: string) =>
  new Response(null, { headers: { Location: location }, status: 303 });
