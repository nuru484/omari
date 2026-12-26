import { readPicture, readReceipt } from "@/lib/pay-api";
import { htmlResponse, notFoundPage, troublePage } from "@/lib/pay-html";
import { receiptPdf } from "@/lib/receipt-pdf";

/** The receipt behind a link, as a PDF to keep. */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params;
  try {
    const receipt = await readReceipt(token);
    if (!receipt) return htmlResponse(notFoundPage("receipt"), 404);
    const file = await receiptPdf(
      receipt,
      await readPicture(receipt.brand.logoUrl),
    );
    return new Response(new Uint8Array(file), {
      headers: {
        "Cache-Control": "no-store",
        "Content-Disposition": `attachment; filename="receipt-${receipt.number.replace(/[^\w-]/g, "")}.pdf"`,
        "Content-Type": "application/pdf",
        "X-Robots-Tag": "noindex",
      },
    });
  } catch {
    return htmlResponse(troublePage(`/r/${token}`), 502);
  }
}
