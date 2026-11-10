import { describe, expect, it } from "vitest";

import type { ProductView } from "./catalogue";

import { newId } from "./codes";

import {
  draftOf,
  emptyDraft,
  newUnit,
  newVariant,
  readDraft,
} from "./product-form";

const filled = () => {
  const draft = emptyDraft();
  draft.name = "Milo 400g";
  const unit = draft.variants[0]?.units[0];
  if (unit) unit.price = "4.50";
  return draft;
};

describe("readDraft", () => {
  it("turns what was typed into pesewas and thousandths", () => {
    const draft = filled();
    draft.variants[0]?.units.push({
      ...newUnit(),
      barcode: " 6001068627301 ",
      holds: "24",
      name: "carton",
      price: "1,000",
    });
    const read = readDraft(draft);
    expect(read.ok && read.body).toEqual({
      categoryId: null,
      kind: "STOCKED",
      name: "Milo 400g",
      tracksBatches: false,
      variants: [
        {
          baseUnit: "piece",
          name: null,
          units: [
            { barcode: null, factor: "1000", name: "piece", price: "450" },
            {
              barcode: "6001068627301",
              factor: "24000",
              name: "carton",
              price: "100000",
            },
          ],
        },
      ],
    });
  });

  it("says where each thing is missing or wrong", () => {
    const draft = emptyDraft();
    draft.variants.push(newVariant());
    const first = draft.variants[0]?.units[0];
    if (first)
      Object.assign(first, { barcode: "has space", holds: "0", price: "x" });
    const read = readDraft(draft);
    expect(!read.ok && Object.keys(read.problems).sort()).toEqual([
      "name",
      "v0.name",
      "v0.u0.barcode",
      "v0.u0.holds",
      "v0.u0.price",
      "v1.name",
      "v1.u0.price",
    ]);
  });

  it("applies the API's own rules to a form that reads", () => {
    const draft = filled();
    draft.variants[0]?.units.push({ ...newUnit(), name: "Piece", price: "5" });
    const read = readDraft(draft);
    expect(!read.ok && read.problems).toEqual({
      form: "Two units have the same name",
    });
  });

  it("never asks for batches on what is not counted", () => {
    const draft = filled();
    draft.kind = "UNTRACKED";
    draft.tracksBatches = true;
    const read = readDraft(draft);
    expect(read.ok && read.body.tracksBatches).toBe(false);
  });
});

describe("draftOf", () => {
  it("starts a form from a saved product and reads back the same", () => {
    const [v, u1] = [newId(), newId()];
    const product: ProductView = {
      categoryId: null,
      id: "p",
      imageUrl: null,
      kind: "STOCKED",
      name: "Rice",
      status: "ACTIVE",
      tracksBatches: false,
      updatedAt: "2026-11-10T00:00:00Z",
      variants: [
        {
          baseUnit: "kg",
          id: v,
          name: null,
          status: "ACTIVE",
          units: [
            {
              barcode: null,
              branchPrices: [],
              factor: "500",
              id: u1,
              name: "half kilo",
              price: "125050",
              status: "ACTIVE",
            },
          ],
        },
      ],
      version: 3,
    };
    const draft = draftOf(product);
    expect(draft.variants[0]?.units[0]).toMatchObject({
      holds: "0.5",
      price: "1250.50",
    });
    const read = readDraft(draft);
    expect(read.ok && read.body.variants[0]).toEqual({
      baseUnit: "kg",
      id: v,
      name: null,
      units: [
        {
          barcode: null,
          factor: "500",
          id: u1,
          name: "half kilo",
          price: "125050",
        },
      ],
    });
  });
});
