import { describe, expect, it } from "vitest";

import { legalBlocks, zLegalPublish } from "./legal";

describe("legalBlocks", () => {
  it("reads headings, paragraphs joined across lines, and lists", () => {
    const body = [
      "# Terms",
      "",
      "Omari is not a bank",
      "and holds no money.",
      "",
      "## What we keep",
      "- Your number",
      "- Your sales",
      "After the list.",
      "",
      "",
      "Last words.",
    ].join("\r\n");
    expect(legalBlocks(body)).toEqual([
      { text: "Terms", type: "heading" },
      { text: "Omari is not a bank and holds no money.", type: "paragraph" },
      { text: "What we keep", type: "subheading" },
      { items: ["Your number", "Your sales"], type: "list" },
      { text: "After the list.", type: "paragraph" },
      { text: "Last words.", type: "paragraph" },
    ]);
  });

  it("keeps markup as the words it is", () => {
    expect(
      legalBlocks("<script>alert(1)</script> **bold** #not a heading"),
    ).toEqual([
      {
        text: "<script>alert(1)</script> **bold** #not a heading",
        type: "paragraph",
      },
    ]);
  });

  it("gives nothing for an empty text", () => {
    expect(legalBlocks(" \n\n ")).toEqual([]);
  });
});

describe("zLegalPublish", () => {
  const good = { body: "Words", kind: "TERMS", version: "2026-11.1" };
  it("accepts a named version of a known text", () => {
    expect(zLegalPublish.parse({ ...good, body: "  Words \n" }).body).toBe(
      "Words",
    );
  });

  it.each([
    { ...good, version: "two words" },
    { ...good, version: "" },
    { ...good, version: "x".repeat(21) },
    { ...good, kind: "COOKIES" },
    { ...good, body: " " },
    { ...good, body: "x".repeat(80_001) },
  ])("refuses %o", (input) => {
    expect(zLegalPublish.safeParse(input).success).toBe(false);
  });
});
