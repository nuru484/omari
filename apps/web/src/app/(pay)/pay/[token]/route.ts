import { isErrorCode } from "@omari/core";

import { readPay } from "@/lib/pay-api";
import {
  htmlResponse,
  notFoundPage,
  payPage,
  troublePage,
} from "@/lib/pay-html";

/**
 * The payment page (UI-SPEC 2.4): plain HTML with no script but the check
 * asked for when a page is too busy, so it opens
 * fast on a slow phone and works with scripts blocked. Every state is the
 * server's, read fresh each time.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params;
  const error = new URL(request.url).searchParams.get("error");
  try {
    const view = await readPay(token);
    if (!view) return htmlResponse(notFoundPage("pay"), 404);
    return htmlResponse(
      payPage(
        token,
        view,
        isErrorCode(error) ? error : null,
        request.headers.get("x-nonce"),
      ),
    );
  } catch {
    return htmlResponse(troublePage(`/pay/${token}`), 502);
  }
}
