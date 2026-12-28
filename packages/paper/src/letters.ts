/**
 * The letters the PDF's own fonts hold. Akan and Ewe ones become their
 * nearest, and anything else a question mark, so no name can stop a receipt.
 *
 * ponytail: the standard fonts, as they need no file; embed one with these
 * letters if a shop asks for them.
 */
export const plainLetters = (text: string): string =>
  text
    .replace(
      /[ɛƐɔƆŋŊɖƉƒƑɣƔʋƲ₵]/g,
      (letter) =>
        ({
          Ɔ: "O",
          Ɖ: "D",
          Ɛ: "E",
          Ƒ: "F",
          Ɣ: "G",
          Ŋ: "N",
          Ʋ: "V",
          "₵": "GHS ",
          ŋ: "n",
          ƒ: "f",
          ɔ: "o",
          ɖ: "d",
          ɛ: "e",
          ɣ: "g",
          ʋ: "v",
        })[letter] ?? letter,
    )
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[^\x20-\x7e\xa0-\xff]/g, "?");

/** Words broken into lines no wider than the space, a long word cut across. */
export function wrap(
  text: string,
  width: number,
  measure: (text: string) => number,
): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/).filter(Boolean)) {
    let rest = word;
    const joined = line ? `${line} ${rest}` : rest;
    if (measure(joined) <= width) {
      line = joined;
      continue;
    }
    if (line) lines.push(line);
    while (measure(rest) > width) {
      let cut = rest.length - 1;
      while (cut > 1 && measure(rest.slice(0, cut)) > width) cut--;
      lines.push(rest.slice(0, cut));
      rest = rest.slice(cut);
    }
    line = rest;
  }
  return line ? [...lines, line] : lines;
}
