import { invoicePdf } from "@/lib/invoice-pdf";
import { readInvoice, readPicture } from "@/lib/pay-api";
import { htmlResponse, notFoundPage, troublePage } from "@/lib/pay-html";

/** The quote or invoice behind a link, as a PDF to keep. */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params;
  try {
    const invoice = await readInvoice(token);
    if (!invoice) return htmlResponse(notFoundPage("invoice"), 404);
    const file = await invoicePdf(
      invoice,
      await readPicture(invoice.brand.logoUrl),
    );
    return new Response(new Uint8Array(file), {
      headers: {
        "Cache-Control": "no-store",
        "Content-Disposition": `attachment; filename="${(invoice.number ?? "invoice").replace(/[^\w-]/g, "")}.pdf"`,
        "Content-Type": "application/pdf",
        "X-Robots-Tag": "noindex",
      },
    });
  } catch {
    return htmlResponse(troublePage(`/i/${token}`), 502);
  }
}
