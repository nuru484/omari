import { isPayToken, startPay } from "@/lib/pay-api";

/**
 * Where the payment form posts, as a plain HTML form with no script. It
 * hands the number to the API and sends the browser back to the page, which
 * shows whatever the server now says: waiting, or the form again with why.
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
    return typeof value === "string" ? value : "";
  };
  // Filled only by a script: it is told nothing, and nothing is sent.
  if (text("website"))
    return new Response(null, {
      headers: { Location: `/pay/${token}` },
      status: 303,
    });
  const refused = await startPay(
    request,
    token,
    text("cf-turnstile-response"),
    {
      msisdn: text("msisdn"),
      // Asked only after a try that failed; else it is read from the number.
      ...(text("network") ? { network: text("network") } : {}),
      // Ticked by the customer, or not sent at all: never assumed.
      optIn: form.get("optIn") === "1",
    },
  );
  // Relative, so the browser stays on the host it came in by. 303 turns the
  // POST into a GET: a reload never sends the form again.
  return new Response(null, {
    headers: {
      Location: refused ? `/pay/${token}?error=${refused}` : `/pay/${token}`,
    },
    status: 303,
  });
}
