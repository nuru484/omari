// The antivirus industry's harmless test file: every scanner flags it.
const EICAR = String.raw`X5O!P%@AP[4\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*`;

export type ScanVerdict = "CLEAN" | "INFECTED";

/**
 * Scans an uploaded file before it is kept (design 6.12).
 *
 * ponytail: knows only the EICAR test file, which proves the refusal path.
 * A real scanner (ClamAV or a hosted one) goes behind this function at
 * hardening (build plan 9.1); until then uploads are limited to sniffed
 * images and PDFs from signed-in owners.
 */
export const scan = (bytes: Buffer): Promise<ScanVerdict> =>
  Promise.resolve(bytes.includes(EICAR) ? "INFECTED" : "CLEAN");
