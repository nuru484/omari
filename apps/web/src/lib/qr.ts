import qrcode from "qrcode-generator";

/**
 * A QR code for a link, as one SVG path over a grid `size` modules wide.
 * Quartile error correction: this one is printed and lives on a counter,
 * where it is scuffed, splashed and half covered, and must still scan.
 */
export function qrPath(text: string): { path: string; size: number } {
  const qr = qrcode(0, "Q");
  qr.addData(text);
  qr.make();
  const size = qr.getModuleCount();
  let path = "";
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++)
      if (qr.isDark(y, x)) path += `M${String(x)} ${String(y)}h1v1h-1z`;
  return { path, size };
}
