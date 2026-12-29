/** A PDF opened in the browser, to read, print or save. */
export const pdfResponse = (file: Uint8Array, name: string): Response =>
  new Response(new Uint8Array(file), {
    headers: {
      "Cache-Control": "no-store",
      "Content-Disposition": `inline; filename="${name}"`,
      "Content-Type": "application/pdf",
      "X-Robots-Tag": "noindex",
    },
  });
