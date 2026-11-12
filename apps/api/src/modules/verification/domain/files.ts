import type { DocumentKind } from "@omari/core";

export type FileType = "application/pdf" | "image/jpeg" | "image/png";

export const EXTENSIONS: Record<FileType, string> = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
};

/** The most a document may weigh. The phone shrinks a photo well under this. */
export const MAX_DOCUMENT_BYTES = 5 * 1024 * 1024;
/** Uploads kept per kind of document, replaced ones included. */
export const MAX_UPLOADS_PER_KIND = 10;

const starts = (bytes: Uint8Array, magic: number[]) =>
  magic.every((byte, at) => bytes[at] === byte);

/**
 * What a file is, by its first bytes: never by the name or type the sender
 * gave. Null for anything that is not a JPEG, a PNG or a PDF.
 */
export function sniff(bytes: Uint8Array): FileType | null {
  if (starts(bytes, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (starts(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
    return "image/png";
  if (starts(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d])) return "application/pdf";
  return null;
}

// A face and a trading place are photographed where they are.
const PHOTO_ONLY = new Set<DocumentKind>(["SELFIE", "TRADING_PLACE"]);

/**
 * A photo for everything. A certificate may also be the PDF the registrar
 * issued, and a Ghana Card the PDF a scanner made of it.
 */
export const accepts = (kind: DocumentKind, type: FileType): boolean =>
  type !== "application/pdf" || !PHOTO_ONLY.has(kind);
