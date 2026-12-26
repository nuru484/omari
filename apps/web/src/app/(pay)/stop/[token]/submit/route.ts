import { isPayToken, pressStop } from "@/lib/pay-api";

/**
 * Where the stop page's button posts. The API stops the messages, or undoes
 * that, and the browser goes back to the page, which says where things stand.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params;
  if (!isPayToken(token)) return new Response(null, { status: 404 });
  const form = await request.formData();
  const action = form.get("action") === "UNDO" ? "UNDO" : "STOP";
  // The hidden field is filled only by a script: nothing is changed for it.
  if (!form.get("website"))
    await pressStop(request, token, action).catch(() => false);
  // Relative, so the browser stays on the host it came in by. 303 turns the
  // POST into a GET: a reload never presses the button again.
  return new Response(null, {
    headers: { Location: `/stop/${token}` },
    status: 303,
  });
}
