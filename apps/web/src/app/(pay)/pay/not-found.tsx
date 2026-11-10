// UI-SPEC 4.0 item 5.
export default function PaymentLinkNotFound() {
  return (
    <>
      <h1 className="type-page-title">This payment link does not work</h1>
      <p className="mt-3 text-base">
        It may be typed wrongly, or the sale may be closed. Ask the shop for a
        new link or QR code.
      </p>
    </>
  );
}
