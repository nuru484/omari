import type { BranchView, MembershipView, ReceiptView } from "@omari/core";

import { deliveryPdf } from "@/lib/delivery-pdf";
import { readPicture } from "@/lib/pay-api";
import { pdfResponse } from "@/lib/pdf-response";
import { readAsOwner } from "@/lib/session";

/**
 * Stock that came in, as a PDF. Read as whoever is signed in, so the API
 * decides what they may see: this server adds nothing of its own.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ businessId: string; receiptId: string }> },
) {
  const { businessId, receiptId } = await params;
  const at = `/businesses/${encodeURIComponent(businessId)}`;
  const [receipt, mine, open] = await Promise.all([
    readAsOwner<ReceiptView>(
      `${at}/stock/receipts/${encodeURIComponent(receiptId)}`,
    ),
    readAsOwner<{ businesses: MembershipView[] }>("/me/businesses"),
    readAsOwner<{ branches: BranchView[] }>(`${at}/branches`),
  ]);
  const shop = mine?.businesses.find((one) => one.businessId === businessId);
  // Signed out, or not theirs: the page itself says which.
  if (!receipt || !shop)
    return Response.redirect(
      new URL(request.url.replace(/\/pdf(\?.*)?$/, "")),
      303,
    );
  return pdfResponse(
    await deliveryPdf(
      receipt,
      {
        branch:
          open?.branches.find((one) => one.id === receipt.branchId)?.name ??
          shop.name,
        brand: shop.brand,
        name: shop.name,
      },
      await readPicture(shop.brand?.logoUrl ?? null),
    ),
    `Stock-receipt-${receipt.receivedOn}.pdf`,
  );
}
