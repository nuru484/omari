import { payInvoicePath } from "@/lib/pay-api";

/** Pay was pressed: on to the payment page for what is left, or back with why not. */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params;
  const path = await payInvoicePath(request, token).catch(() => null);
  return new Response(null, {
    headers: { Location: path ?? `/i/${token}?problem=1` },
    status: 303,
  });
}
