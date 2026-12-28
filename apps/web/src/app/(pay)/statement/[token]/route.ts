import { statementNumber } from "@omari/core";

import { readPicture, readStatement } from "@/lib/pay-api";
import { htmlResponse, statementGonePage, troublePage } from "@/lib/pay-html";
import { statementPdf } from "@/lib/statement-pdf";

/** A long statement takes the API a while to add up again. */
export const maxDuration = 60;

/** A business's own statement as a PDF, for the ten minutes its link works. */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params;
  try {
    const found = await readStatement(token);
    if (typeof found === "string")
      return htmlResponse(
        statementGonePage(found),
        found === "changed" ? 409 : 404,
      );
    const file = await statementPdf(
      found,
      await readPicture(found.brand.logoUrl),
    );
    return new Response(new Uint8Array(file), {
      headers: {
        "Cache-Control": "no-store",
        "Content-Disposition": `attachment; filename="statement-${statementNumber(found.number)}.pdf"`,
        "Content-Type": "application/pdf",
        "X-Robots-Tag": "noindex",
      },
    });
  } catch {
    return htmlResponse(
      troublePage(`/statement/${encodeURIComponent(token)}`),
      502,
    );
  }
}
