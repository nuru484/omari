import { isPayToken, sendPayCode } from "@/lib/pay-api";

/**
 * Where the payment page posts the code a customer's network texted them,
 * as a plain form. The browser goes back to the page, which shows whatever
 * the server now says, or the code asked for again with why.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params;
  if (!isPayToken(token)) return new Response(null, { status: 404 });
  const form = await request.formData();
  const code = form.get("code");
  const refused = form.get("website")
    ? null
    : await sendPayCode(request, token, typeof code === "string" ? code : "");
  return new Response(null, {
    headers: {
      Location: refused ? `/pay/${token}?error=${refused}` : `/pay/${token}`,
    },
    status: 303,
  });
}
