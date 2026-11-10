import { z } from "zod";

/** The texts the platform publishes: the merchant terms and the privacy notice. */
export const LEGAL_KINDS = ["TERMS", "PRIVACY"] as const;
export type LegalKind = (typeof LEGAL_KINDS)[number];

/**
 * A version to publish. Once published a version is never edited: a change
 * is a new version, so each acceptance names the words that were read
 * (design 11.4). The text is plain: a line starting with "# " or "## " is a
 * heading, lines starting with "- " are a list, a blank line ends a paragraph.
 */
export const zLegalPublish = z.strictObject({
  // The API takes 100 kB of JSON; this leaves room for it.
  body: z.string().trim().min(1).max(80_000),
  kind: z.enum(LEGAL_KINDS),
  version: z
    .string()
    .trim()
    .min(1)
    .max(20)
    .regex(/^[A-Za-z0-9._-]+$/, "Use letters, digits, dots and dashes"),
});

/** The version of a text in force, as anyone may read it. */
export interface LegalDocumentView {
  body: string;
  kind: LegalKind;
  publishedAt: string;
  version: string;
}

/** A piece of a legal text, ready to draw. */
export type LegalBlock =
  | { items: string[]; type: "list" }
  | { text: string; type: "heading" | "paragraph" | "subheading" };

/**
 * Splits a legal text into headings, paragraphs and lists (the format in
 * `zLegalPublish`). It only reads the text: nothing in it is treated as
 * markup, so the web and the phone draw it as plain words.
 */
export function legalBlocks(body: string): LegalBlock[] {
  const blocks: LegalBlock[] = [];
  let paragraph: string[] = [];
  let items: string[] = [];
  const flush = () => {
    if (paragraph.length > 0)
      blocks.push({ text: paragraph.join(" "), type: "paragraph" });
    if (items.length > 0) blocks.push({ items, type: "list" });
    paragraph = [];
    items = [];
  };
  for (const raw of body.split(/\r?\n/)) {
    const line = raw.trim();
    if (line === "") flush();
    else if (line.startsWith("## ")) {
      flush();
      blocks.push({ text: line.slice(3).trim(), type: "subheading" });
    } else if (line.startsWith("# ")) {
      flush();
      blocks.push({ text: line.slice(2).trim(), type: "heading" });
    } else if (line.startsWith("- ")) {
      if (paragraph.length > 0) flush();
      items.push(line.slice(2).trim());
    } else {
      if (items.length > 0) flush();
      paragraph.push(line);
    }
  }
  flush();
  return blocks;
}
