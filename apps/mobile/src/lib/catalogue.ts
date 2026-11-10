import {
  type CatalogueStatus,
  type CategoryView,
  Money,
  type ProductBody,
  type ProductRow,
  type ProductView,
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

/** What a product sells for, in one line: one price, or its lowest and highest. */
export function priceLine(
  row: Pick<ProductRow, "priceFrom" | "priceTo">,
): string {
  if (row.priceFrom === null || row.priceTo === null) return "No price";
  return row.priceFrom === row.priceTo
    ? cedis(row.priceFrom)
    : `${cedis(row.priceFrom)} to ${cedis(row.priceTo)}`;
}
