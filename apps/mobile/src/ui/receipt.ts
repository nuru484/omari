import { type BrandingView, localPhone } from "@omari/core";
import { File, Paths } from "expo-file-system";
import * as Print from "expo-print";
import * as Sharing from "expo-sharing";

import { type Receipt, RECEIPT_PAPER, receiptHtml } from "../lib/receipt";
import { API_URL } from "../lib/runtime";
import { toast } from "./toast";

/** Makes the receipt's PDF on the phone and hands it to WhatsApp or anything else. */
export async function shareReceiptPdf(
  receipt: Receipt,
  brand: BrandingView | undefined,
): Promise<void> {
  try {
    const { uri } = await Print.printToFileAsync({
      ...RECEIPT_PAPER,
      html: receiptHtml(
        receipt,
        brand && {
          logo: brand.logoUrl && `${API_URL}/v1${brand.logoUrl}`,
          phone: brand.contactPhone && localPhone(brand.contactPhone),
          tagline: brand.tagline,
        },
      ),
    });
    // Whoever receives it sees the receipt's number, not a string of letters.
    const named = new File(Paths.cache, `Receipt ${receipt.number}.pdf`);
    if (named.exists) named.delete();
    await new File(uri).move(named);
    await Sharing.shareAsync(named.uri, {
      dialogTitle: `Receipt ${receipt.number}`,
      mimeType: "application/pdf",
      UTI: "com.adobe.pdf",
    });
  } catch {
    toast("Could not make the receipt. Try again.", "error");
  }
}
