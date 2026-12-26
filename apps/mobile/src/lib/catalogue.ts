import {
  type CatalogueStatus,
  type CategoryView,
  type ProductDraft,
  Money,
  type ProductBody,
  type ProductRow,
  type ProductView,
  Quantity,
  type RecipeRow,
  type RecipeView,
  type StarterChoice,
  type StarterResult,
  type StarterView,
  toBaseQuantity,
  zBarcode,
} from "@omari/core";

import type { Session } from "./session";

/**
 * The server's side of a business's catalogue, as the signed-in member
 * (design 7.4). Managing products needs the network; what the phone sells
 * from offline arrives with sync (build plan 2.4).
 */
export function createCatalogue(session: Pick<Session, "request">) {
  const at = (businessId: string, rest: string) =>
    `/businesses/${businessId}${rest}`;
  return {
    categories: async (businessId: string) =>
      (
        (await session.request("GET", at(businessId, "/categories"))) as {
          categories: CategoryView[];
        }
      ).categories,
    product: async (businessId: string, productId: string) =>
      (await session.request(
        "GET",
        at(businessId, `/products/${productId}`),
      )) as ProductView,
    /** One page of products by name; `next` is passed back as `after` for more. */
    products: async (
      businessId: string,
      filter: { after?: string; search?: string; status?: CatalogueStatus },
    ) => {
      const query = Object.entries(filter)
        .filter(([, value]) => value)
        .map(([key, value]) => `${key}=${encodeURIComponent(value)}`)
        .join("&");
      return (await session.request(
        "GET",
        at(businessId, `/products${query ? `?${query}` : ""}`),
      )) as { next: null | string; products: ProductRow[] };
    },
    /** Omari's own list: the shop's trade, and what it already has of it. */
    starter: async (businessId: string) =>
      (await session.request(
        "GET",
        at(businessId, "/products/starter"),
      )) as StarterView,
    addStarter: async (businessId: string, items: StarterChoice["items"]) =>
      (await session.request("POST", at(businessId, "/products/starter"), {
        items,
      })) as StarterResult,
    /** Writes a recipe as a new version; the same one again writes nothing. */
    saveRecipe: async (
      businessId: string,
      variantId: string,
      components: readonly { quantity: string; variantId: string }[],
    ) =>
      (await session.request("PUT", at(businessId, `/recipes/${variantId}`), {
        components,
      })) as RecipeView,
    /** One made-to-order item's recipe, with its versions. */
    recipe: async (businessId: string, variantId: string) =>
      (await session.request(
        "GET",
        at(businessId, `/recipes/${variantId}`),
      )) as RecipeView,
    /** What the business makes to order, each with the recipe in force. */
    recipes: async (businessId: string) =>
      (await session.request("GET", at(businessId, "/recipes"))) as {
        next: null | string;
        recipes: RecipeRow[];
      },
    removeImage: async (businessId: string, productId: string) =>
      (await session.request(
        "POST",
        at(businessId, `/products/${productId}/image/remove`),
      )) as ProductView,
    /** Adds a product, or with the saved one's id and version replaces it. */
    save: async (
      businessId: string,
      product: ProductBody,
      saved?: { id: string; version: number },
    ) =>
      (saved
        ? await session.request(
            "PUT",
            at(businessId, `/products/${saved.id}`),
            { product, version: saved.version },
          )
        : await session.request(
            "POST",
            at(businessId, "/products"),
            product,
          )) as ProductView,
    setArchived: async (
      businessId: string,
      productId: string,
      archived: boolean,
    ) =>
      (await session.request(
        "POST",
        at(
          businessId,
          `/products/${productId}/${archived ? "archive" : "restore"}`,
        ),
      )) as ProductView,
    setImage: async (businessId: string, productId: string, photo: Blob) =>
      (await session.request(
        "PUT",
        at(businessId, `/products/${productId}/image`),
        photo,
      )) as ProductView,
  };
}

export type Catalogue = ReturnType<typeof createCatalogue>;

const cedis = (wire: string) => Money.format(Money.fromWire(wire));

/** What a product sells for, in one line: one price, or where its prices start. */
export function priceLine(
  row: Pick<ProductRow, "priceFrom" | "priceTo">,
): string {
  if (row.priceFrom === null || row.priceTo === null) return "No price";
  return row.priceFrom === row.priceTo
    ? cedis(row.priceFrom)
    : `From ${cedis(row.priceFrom)}`;
}

/**
 * What a scan or a typed code is worth as a barcode: tidied, or null when
 * it is not one a product can carry (a web address in a QR code, a blank).
 */
export function scannedBarcode(raw: string): null | string {
  const read = zBarcode.safeParse(raw);
  return read.success ? read.data : null;
}

/**
 * Puts a scanned barcode into a product's form: on the first way it is
 * sold that has none. False when every unit already has one, so the person
 * chooses which to replace.
 */
export function placeBarcode(draft: ProductDraft, barcode: string): boolean {
  for (const variant of draft.variants)
    for (const unit of variant.units)
      if (unit.barcode.trim() === "") {
        unit.barcode = barcode;
        return true;
      }
  return false;
}

/** An ingredient as the recipe form holds it: how much, typed in a way it is packed. */
export interface IngredientDraft {
  name: string;
  /** How many of the unit, as typed. */
  typed: string;
  unit: { factor: string; name: string };
  variantId: string;
}

/**
 * The recipe as it is sent, from what was typed: each ingredient once, in
 * thousandths of its base unit. An ingredient added twice, a carton and
 * three pieces, is added up. Null when a line does not read as more than
 * nothing.
 */
export function recipeComponents(
  lines: readonly IngredientDraft[],
): { quantity: string; variantId: string }[] | null {
  const totals = new Map<string, bigint>();
  for (const line of lines) {
    let count: Quantity;
    try {
      count = Quantity.parse(line.typed.trim());
    } catch {
      return null;
    }
    const quantity = toBaseQuantity(
      count,
      Quantity.of(BigInt(line.unit.factor)),
    );
    if (quantity <= 0n) return null;
    totals.set(line.variantId, (totals.get(line.variantId) ?? 0n) + quantity);
  }
  return [...totals].map(([variantId, quantity]) => ({
    quantity: quantity.toString(),
    variantId,
  }));
}
