import {
  Cost,
  Money,
  type ProductBody,
  Quantity,
  zBarcode,
  zProductInput,
} from "@omari/core";

import { csvLine, parseCsv } from "./csv";

/** The columns of the template, in its order. Only name and price must be there. */
export const IMPORT_COLUMNS = [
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
] as const;
type Column = (typeof IMPORT_COLUMNS)[number];

/** The most rows one file may hold. */
export const MAX_IMPORT_ROWS = 5000;

/**
 * The file a merchant starts from. Each row is one way a thing is sold;
 * rows with the same name are one product, and rows with the same name and
 * variant are units of that variant. Opening stock and cost are per variant,
 * in what it is counted in.
 */
export const IMPORT_TEMPLATE = `${[
  IMPORT_COLUMNS,
  [
    "Milo 400g",
    "Drinks",
    "",
    "piece",
    "piece",
    "1",
    "45.50",
    "6001068627301",
    "36",
    "38.00",
  ],
  ["Milo 400g", "Drinks", "", "piece", "carton", "24", "1050.00", "", "", ""],
  [
    "Ladies sandal",
    "Shoes",
    "Size 38",
    "pair",
    "pair",
    "1",
    "120.00",
    "",
    "4",
    "85.00",
  ],
  [
    "Ladies sandal",
    "Shoes",
    "Size 39",
    "pair",
    "pair",
    "1",
    "120.00",
    "",
    "6",
    "85.00",
  ],
]
  .map(csvLine)
  .join("\r\n")}\r\n`;

export interface ImportProblem {
  /** The column at fault, when one is. */
  column: null | string;
  /** The line in the sheet, counting the header as 1. 0 is the file itself. */
  line: number;
  message: string;
}

export interface ImportedProduct {
  category: null | string;
  /** The first line of the product in the sheet. */
  line: number;
  /** The stock each variant opens with, in the order of the product's variants. */
  opening: ({ cost: bigint | null; quantity: bigint } | null)[];
  product: ProductBody;
}

const tidy = (text: string | undefined) =>
  (text ?? "").replace(/\s+/g, " ").trim();
const lower = (text: string) => text.toLowerCase();

interface Row {
  cells: Record<Column, string>;
  line: number;
}

/**
 * Reads a products sheet into products ready to create, and says what is
 * wrong with each row that cannot be used. A product with any bad row is
 * left out whole: half a product is worse than none. Nothing here looks at
 * the database; what is already in the business's catalogue is checked by
 * the use case.
 */
export function readImport(text: string): {
  problems: ImportProblem[];
  products: ImportedProduct[];
  rows: number;
} {
  const problems: ImportProblem[] = [];
  const whole = (message: string) => ({
    problems: [{ column: null, line: 0, message }],
    products: [],
    rows: 0,
  });
  const sheet = parseCsv(text);
  const header = (sheet[0] ?? []).map((name) =>
    lower(tidy(name)).replaceAll(" ", "_"),
  );
  if (header.every((name) => name === ""))
    return whole("The file is empty. Start from the template.");
  const unknown = header.filter(
    (name) => name !== "" && !IMPORT_COLUMNS.includes(name as Column),
  );
  if (unknown.length > 0)
    return whole(
      `The first row names a column the template does not have: ${unknown.join(", ")}.`,
    );
  for (const needed of ["name", "price"] as const)
    if (!header.includes(needed))
      return whole(`The first row must name a "${needed}" column.`);

  const rows: Row[] = [];
  sheet.slice(1).forEach((fields, at) => {
    if (fields.every((field) => field.trim() === "")) return;
    const cells = Object.fromEntries(
      IMPORT_COLUMNS.map((column) => [
        column,
        tidy(fields[header.indexOf(column)]),
      ]),
    ) as Record<Column, string>;
    rows.push({ cells, line: at + 2 });
  });
  if (rows.length > MAX_IMPORT_ROWS)
    return whole(
      `The file has ${String(rows.length)} rows. Import at most ${String(MAX_IMPORT_ROWS)} at a time.`,
    );

  // Rows of one product may sit anywhere in the sheet.
  const groups = new Map<string, Row[]>();
  for (const row of rows) {
    if (row.cells.name === "") {
      problems.push({
        column: "name",
        line: row.line,
        message: "Give the product a name.",
      });
      continue;
    }
    const key = lower(row.cells.name);
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }

  const products: ImportedProduct[] = [];
  const barcodes = new Map<string, number>();
  for (const group of groups.values()) {
    const found: ImportProblem[] = [];
    const bad = (row: Row, column: Column | null, message: string) => {
      found.push({ column, line: row.line, message });
    };
    const first = group[0];
    if (!first) continue;
    const amount = <T>(
      row: Row,
      column: Column,
      read: (text: string) => T,
      message: string,
    ): null | T => {
      try {
        const value = read(row.cells[column]);
        if ((value as bigint) < 0n) throw new Error("below zero");
        return value;
      } catch {
        bad(row, column, message);
        return null;
      }
    };

    const categories = [
      ...new Set(group.flatMap((row) => row.cells.category || [])),
    ];
    if (categories.length > 1 && new Set(categories.map(lower)).size > 1)
      bad(first, "category", "Its rows name different categories.");

    const variants = new Map<
      string,
      {
        baseUnit: string;
        name: null | string;
        opening: { cost: bigint | null; quantity: bigint } | null;
        units: ProductBody["variants"][number]["units"];
      }
    >();
    for (const row of group) {
      const { cells } = row;
      const key = lower(cells.variant);
      const baseUnit = cells.counted_in || "piece";
      const held = variants.get(key) ?? {
        baseUnit,
        name: cells.variant || null,
        opening: null,
        units: [],
      };
      variants.set(key, held);
      if (lower(held.baseUnit) !== lower(baseUnit))
        bad(row, "counted_in", "Its rows are counted in different things.");

      const price = amount(
        row,
        "price",
        Money.parse,
        "Enter a price, such as 4.50.",
      );
      const factor =
        cells.holds === ""
          ? Quantity.parse("1")
          : amount(
              row,
              "holds",
              Quantity.parse,
              "Enter how many it holds, such as 1, 24 or 0.5.",
            );
      if (factor === 0n) bad(row, "holds", "It must hold more than nothing.");
      if (cells.barcode !== "") {
        if (!zBarcode.safeParse(cells.barcode).success)
          bad(
            row,
            "barcode",
            "A barcode is 4 to 32 letters and digits, with no spaces.",
          );
        const earlier = barcodes.get(cells.barcode);
        if (earlier !== undefined)
          bad(
            row,
            "barcode",
            `This barcode is also on line ${String(earlier)}.`,
          );
        else barcodes.set(cells.barcode, row.line);
      }
      held.units.push({
        barcode: cells.barcode || null,
        factor: Quantity.toWire(factor ?? Quantity.parse("1")),
        name: cells.sold_as || baseUnit,
        price: Money.toWire(price ?? Money.parse("0")),
      });

      if (cells.opening_stock !== "" || cells.cost !== "") {
        const quantity =
          cells.opening_stock === ""
            ? null
            : amount(
                row,
                "opening_stock",
                Quantity.parse,
                "Enter how many you have, such as 36 or 2.5.",
              );
        const cost =
          cells.cost === ""
            ? null
            : amount(
                row,
                "cost",
                Cost.parse,
                "Enter what one cost you, such as 38.00.",
              );
        if (cells.opening_stock === "")
          bad(row, "opening_stock", "A cost needs the stock it is for.");
        else if (held.opening)
          bad(
            row,
            "opening_stock",
            "Give a variant's opening stock on one of its rows only.",
          );
        // Nothing in stock is no opening stock: there is nothing to move in.
        else if (quantity !== null && quantity > 0n)
          held.opening = { cost, quantity };
      }
    }

    const list = [...variants.values()];
    const product: ProductBody = {
      categoryId: null,
      kind: "STOCKED",
      name: first.cells.name,
      tracksBatches: false,
      variants: list.map(({ baseUnit, name, units }) => ({
        baseUnit,
        name: list.length > 1 ? name : null,
        units,
      })),
    };
    if (list.length > 1 && list.some((variant) => variant.name === null))
      bad(first, "variant", "Name each variant when there is more than one.");
    else if (found.length === 0) {
      // The same rules as a product typed into its form.
      const checked = zProductInput.safeParse(product);
      if (!checked.success)
        bad(
          first,
          null,
          `${checked.error.issues[0]?.message ?? "This product cannot be read"}.`,
        );
    }
    if (found.length > 0) problems.push(...found);
    else
      products.push({
        category: categories[0] ?? null,
        line: first.line,
        opening: list.map((variant) => variant.opening),
        product,
      });
  }
  problems.sort((a, b) => a.line - b.line);
  return { problems, products, rows: rows.length };
}
