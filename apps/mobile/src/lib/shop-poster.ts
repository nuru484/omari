import { BRAND_GOLD, LOGO, type PayCodeView } from "@omari/core";

import { qrPath } from "./qr";
import { escapeHtml as e } from "./receipt";

/** Space around a QR, in modules, that a camera needs to find its edges. */
const QUIET = 4;

/** The shop's QR as one A4 page to print and paste where customers pay. */
export function posterHtml(code: PayCodeView, link: string): string {
  const qr = qrPath(link);
  const box = String(qr.size + 2 * QUIET);
  return `<!doctype html><html><head><meta charset="utf-8"><style>
@page{size:A4;margin:0}
*{box-sizing:border-box}
body{margin:0;font-family:Helvetica,Arial,sans-serif;color:#1a1a1a;text-align:center}
main{padding:18mm 16mm 0}
h1{margin:0;font-size:46pt;letter-spacing:-1pt}
h2{margin:5mm 0 0;font-size:24pt;overflow-wrap:anywhere}
p{margin:3mm 0 0;font-size:15pt;color:#444}
.code{display:inline-block;margin:9mm 0 5mm;padding:4mm;border:2.5mm solid ${BRAND_GOLD};border-radius:6mm}
.code svg{display:block;width:112mm;height:112mm}
footer{margin-top:9mm;font-size:10pt;color:#666}
</style></head><body><main>
<h1>Scan to pay</h1>
<h2>${e(code.businessName)}</h2>
<p>${e(code.branchName)}</p>
<div class="code"><svg viewBox="-${String(QUIET)} -${String(QUIET)} ${box} ${box}" shape-rendering="crispEdges"><path d="${qr.path}" fill="#000"/></svg></div>
<p>Pay with mobile money. Type the amount, then approve on your phone.</p>
${code.ussd ? `<p>No smartphone? Dial <b>${e(code.ussd.dial)}</b> and enter shop code <b>${e(code.ussd.shopCode)}</b>.</p>` : ""}
<footer><svg viewBox="${LOGO.nameBox}" fill-rule="evenodd" style="height:9mm"><path fill="${BRAND_GOLD}" d="${LOGO.gold}"/><path fill="#1a1a1a" d="${LOGO.arc}${LOGO.word}"/></svg><br>Code ${e(code.serial)}</footer>
</main></body></html>`;
}
