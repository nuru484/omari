import qrcode from "qrcode-generator";

/**
 * A QR code for a link, as one SVG path over a grid `size` modules wide.
 * Medium error correction: a counter phone's screen is clean, and a smaller
 * grid means bigger modules for the customer's camera.
 */
export function qrPath(text: string): { path: string; size: number } {
  const qr = qrcode(0, "M");
  qr.addData(text);
  qr.make();
  const size = qr.getModuleCount();
  let path = "";
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++)
      if (qr.isDark(y, x)) path += `M${String(x)} ${String(y)}h1v1h-1z`;
  return { path, size };
}
