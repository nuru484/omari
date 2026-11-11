import { describe, expect, it } from "vitest";

import { csvLine, parseCsv } from "../../../platform/csv";
import { IMPORT_TEMPLATE, readImport } from "./read-import";

const sheet = (...rows: string[][]) =>
  [
    [
      "name",
      "category",
      "variant",
      "counted_in",
      "sold_as",
      "holds",
      "price",
      "barcode",
      "opening_stock",
      "cost",
    ],
    ...rows,
  ]
    .map(csvLine)
    .join("\n");

describe("parseCsv", () => {
  it("reads quoted fields, doubled quotes, line breaks inside quotes and a byte-order mark", () => {
    expect(
      parseCsv(
        '﻿name,price\r\n"Rice, 5 kg","1,250.50"\n"He said ""hi""\nthere",2\r\n\r\nlast,3',
      ),
    ).toEqual([
      ["name", "price"],
      ["Rice, 5 kg", "1,250.50"],
      ['He said "hi"\nthere', "2"],
      [""],
      ["last", "3"],
    ]);
    expect(parseCsv("")).toEqual([]);
  });

  it("writes a line a spreadsheet reads back the same", () => {
    const fields = ["Rice, 5 kg", 'say "hi"', "plain", "two\nlines"];
    expect(parseCsv(csvLine(fields))).toEqual([fields]);
  });
});

describe("readImport", () => {
  it("reads the template into its two products", () => {
    const read = readImport(IMPORT_TEMPLATE);
    expect(read.problems).toEqual([]);
    expect(read.rows).toBe(4);
    expect(read.products).toEqual([
      {
        category: "Drinks",
        line: 2,
        opening: [{ cost: 3_800_000n, quantity: 36_000n }],
        product: {
          categoryId: null,
          kind: "STOCKED",
          name: "Milo 400g",
          tracksBatches: false,
          variants: [
            {
              baseUnit: "piece",
              name: null,
              units: [
                {
                  barcode: "6001068627301",
                  factor: "1000",
                  name: "piece",
                  price: "4550",
                },
                {
                  barcode: null,
                  factor: "24000",
                  name: "carton",
                  price: "105000",
                },
              ],
            },
          ],
        },
      },
      {
        category: "Shoes",
        line: 4,
        opening: [
          { cost: 8_500_000n, quantity: 4000n },
          { cost: 8_500_000n, quantity: 6000n },
        ],
        product: {
          categoryId: null,
          kind: "STOCKED",
          name: "Ladies sandal",
          tracksBatches: false,
          variants: [
            {
              baseUnit: "pair",
              name: "Size 38",
              units: [
                { barcode: null, factor: "1000", name: "pair", price: "12000" },
              ],
            },
            {
              baseUnit: "pair",
              name: "Size 39",
              units: [
                { barcode: null, factor: "1000", name: "pair", price: "12000" },
              ],
            },
          ],
        },
      },
    ]);
  });

  it("needs only a name and a price, in any order of columns, with any capitals", () => {
    const read = readImport(" Price , NAME\n4.5,Sugar\n\n  ,  \n1,Salt");
    expect(read.problems).toEqual([]);
    expect(read.rows).toBe(2);
    expect(
      read.products.map((found) => [found.line, found.product.name]),
    ).toEqual([
      [2, "Sugar"],
      [5, "Salt"],
    ]);
    expect(read.products[0]?.product.variants[0]).toEqual({
      baseUnit: "piece",
      name: null,
      units: [{ barcode: null, factor: "1000", name: "piece", price: "450" }],
    });
  });

  it("reads nothing in stock as no opening stock", () => {
    const read = readImport("name,price,opening_stock,cost\nSugar,12,0,9");
    expect(read.problems).toEqual([]);
    expect(read.products[0]?.opening).toEqual([null]);
  });

  it("refuses a file that is not the template's shape", () => {
    expect(readImport("").problems[0]?.message).toMatch(/empty/);
    expect(readImport("name,prise\nA,1").problems).toEqual([
      {
        column: null,
        line: 0,
        message:
          "The first row names a column the template does not have: prise.",
      },
    ]);
    expect(readImport("name,category\nA,B").problems[0]?.message).toMatch(
      /"price"/,
    );
    const many = [
      "name,price",
      ...Array.from({ length: 5001 }, (_, n) => `P${String(n)},1`),
    ].join("\n");
    expect(readImport(many).problems[0]?.message).toMatch(/at most 5000/);
  });

  it("says what is wrong on each line, and leaves the whole product out", () => {
    const read = readImport(
      sheet(
        ["Good", "", "", "", "", "", "1", "", "", ""],
        ["", "", "", "", "", "", "1", "", "", ""],
        ["Bad price", "", "", "", "", "", "four", "", "", ""],
        ["Bad price", "", "", "", "carton", "12", "40", "", "", ""],
        ["Holds nothing", "", "", "", "", "0", "1", "", "", ""],
        ["Bad code", "", "", "", "", "", "1", "has space", "", ""],
        ["Twice", "", "", "", "", "", "1", "12345678", "", ""],
        ["Again", "", "", "", "", "", "1", "12345678", "", ""],
        ["Cost alone", "", "", "", "", "", "1", "", "", "3"],
        ["Stock twice", "", "", "", "", "", "1", "", "5", ""],
        ["Stock twice", "", "", "", "pack", "6", "5", "", "5", ""],
        ["Mixed", "", "", "piece", "", "", "1", "", "", ""],
        ["Mixed", "", "", "kg", "bag", "5", "5", "", "", ""],
        ["Unnamed", "", "", "", "", "", "1", "", "", ""],
        ["Unnamed", "", "Large", "", "", "", "2", "", "", ""],
        ["Same unit", "", "", "", "piece", "", "1", "", "", ""],
        ["Same unit", "", "", "", "Piece", "2", "2", "", "", ""],
        ["Two shelves", "Drinks", "", "", "", "", "1", "", "", ""],
        ["Two shelves", "Food", "", "", "pack", "6", "5", "", "", ""],
        ["Negative", "", "", "", "", "", "-1", "", "-2", ""],
      ),
    );
    expect(read.products.map((found) => found.product.name)).toEqual([
      "Good",
      "Twice",
    ]);
    expect(
      read.problems.map(
        (problem) =>
          `${String(problem.line)} ${problem.column ?? "-"}: ${problem.message}`,
      ),
    ).toEqual([
      "3 name: Give the product a name.",
      "4 price: Enter a price, such as 4.50.",
      "6 holds: It must hold more than nothing.",
      "7 barcode: A barcode is 4 to 32 letters and digits, with no spaces.",
      "9 barcode: This barcode is also on line 8.",
      "10 opening_stock: A cost needs the stock it is for.",
      "12 opening_stock: Give a variant's opening stock on one of its rows only.",
      "14 counted_in: Its rows are counted in different things.",
      "15 variant: Name each variant when there is more than one.",
      "17 -: Two units have the same name.",
      "19 category: Its rows name different categories.",
      "21 price: Enter a price, such as 4.50.",
      "21 opening_stock: Enter how many you have, such as 36 or 2.5.",
    ]);
  });
});
