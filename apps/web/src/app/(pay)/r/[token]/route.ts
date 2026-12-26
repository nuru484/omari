import { readReceipt } from "@/lib/pay-api";
import {
  htmlResponse,
  notFoundPage,
  receiptPage,
  troublePage,
} from "@/lib/pay-html";

/** A sale's receipt, for whoever holds its link: plain HTML, like the payment page. */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params;
  try {
    const receipt = await readReceipt(token);
    if (!receipt) return htmlResponse(notFoundPage("receipt"), 404);
    return htmlResponse(receiptPage(receipt, token));
  } catch {
    return htmlResponse(troublePage(`/r/${token}`), 502);
  }
}
