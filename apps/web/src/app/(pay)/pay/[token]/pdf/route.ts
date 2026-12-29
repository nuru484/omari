import { chargeFile, chargePdf } from "@/lib/charge-pdf";
import { readChargePaper } from "@/lib/pay-api";
import { htmlResponse, notFoundPage, troublePage } from "@/lib/pay-html";
import { pdfResponse } from "@/lib/pdf-response";
import { siteUrl } from "@/lib/site";

/** What a business pays Omari for, as an invoice, or with ?of=receipt its receipt. */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params;
  const receipt = new URL(request.url).searchParams.get("of") === "receipt";
  try {
    const charge = await readChargePaper(token);
    // Nothing has a receipt before it is paid.
    if (!charge || (receipt && charge.state !== "PAID"))
      return htmlResponse(notFoundPage("invoice"), 404);
    return pdfResponse(
      await chargePdf(charge, { payUrl: `${siteUrl}/pay/${token}`, receipt }),
      chargeFile(charge.number, receipt),
    );
  } catch {
    return htmlResponse(troublePage(`/pay/${token}`), 502);
  }
}
