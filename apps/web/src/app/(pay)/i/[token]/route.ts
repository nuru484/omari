import { readInvoice } from "@/lib/pay-api";
import {
  htmlResponse,
  invoicePage,
  notFoundPage,
  troublePage,
} from "@/lib/pay-html";

/** A quote or an invoice, for whoever holds its link: plain HTML, like the payment page. */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params;
  try {
    const invoice = await readInvoice(token);
    if (!invoice) return htmlResponse(notFoundPage("invoice"), 404);
    const problem = new URL(request.url).searchParams.has("problem");
    return htmlResponse(invoicePage(invoice, token, problem));
  } catch {
    return htmlResponse(troublePage(`/i/${token}`), 502);
  }
}
