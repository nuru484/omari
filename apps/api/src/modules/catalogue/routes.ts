import {
  AppError,
  zBranchPrice,
  zCategoryInput,
  zCategoryOrder,
  zId,
  zProductChange,
  zProductFilter,
  zProductInput,
} from "@omari/core";
import express, { Router } from "express";
import { z } from "zod";

import { access } from "../../platform/access";
import { getPublic } from "../../platform/storage";
import { personOf, requirePerson } from "../identity";
import {
  createCategory,
  listCategories,
  orderCategories,
  removeCategory,
  renameCategory,
} from "./categories.usecase";
import {
  MAX_IMAGE_BYTES,
  removeProductImage,
  setProductImage,
} from "./image.usecase";
import { priceHistory, setBranchPrice } from "./prices.usecase";
import {
  changeProduct,
  createProduct,
  getProduct,
  listProducts,
  setProductArchived,
} from "./products.usecase";

const zBusiness = z.strictObject({ businessId: zId });
const zCategory = z.strictObject({ businessId: zId, categoryId: zId });
const zProduct = z.strictObject({ businessId: zId, productId: zId });
const zImage = z.strictObject({
  businessId: zId,
  file: z.string().regex(/^[0-9A-Za-z]{22}\.webp$/),
});
const zBranchPricePath = z.strictObject({
  branchId: zId,
  businessId: zId,
  unitId: zId,
});

/** Drops the keys a query left out, so an absent filter is absent. */
const present = <T extends object>(value: T) =>
  Object.fromEntries(
    Object.entries(value).filter(([, entry]) => entry !== undefined),
  ) as { [K in keyof T]?: Exclude<T[K], undefined> };

export function catalogueRoutes(): Router {
  const router = Router();
  const base = "/businesses/:businessId";
  const VIEW = access("business.view");
  const MANAGE = access("catalogue.manage");
  const PRICE = access("price.manage");

  router.get(`${base}/categories`, VIEW, requirePerson, async (req, res) => {
    const { businessId } = zBusiness.parse(req.params);
    res.json({ categories: await listCategories(personOf(res), businessId) });
  });

  router.post(`${base}/categories`, MANAGE, requirePerson, async (req, res) => {
    const { businessId } = zBusiness.parse(req.params);
    const { name } = zCategoryInput.parse(req.body);
    res.status(201).json(await createCategory(personOf(res), businessId, name));
  });

  // Before the route that takes an id, so "order" is never read as one.
  router.put(
    `${base}/categories/order`,
    MANAGE,
    requirePerson,
    async (req, res) => {
      const { businessId } = zBusiness.parse(req.params);
      const { ids } = zCategoryOrder.parse(req.body);
      res.json({
        categories: await orderCategories(personOf(res), businessId, ids),
      });
    },
  );

  router.put(
    `${base}/categories/:categoryId`,
    MANAGE,
    requirePerson,
    async (req, res) => {
      const { businessId, categoryId } = zCategory.parse(req.params);
      const { name } = zCategoryInput.parse(req.body);
      await renameCategory(personOf(res), businessId, categoryId, name);
      res.status(204).end();
    },
  );

  router.post(
    `${base}/categories/:categoryId/remove`,
    MANAGE,
    requirePerson,
    async (req, res) => {
      const { businessId, categoryId } = zCategory.parse(req.params);
      await removeCategory(personOf(res), businessId, categoryId);
      res.status(204).end();
    },
  );

  router.get(`${base}/products`, VIEW, requirePerson, async (req, res) => {
    const { businessId } = zBusiness.parse(req.params);
    const filter = present(zProductFilter.parse(req.query));
    res.json(await listProducts(personOf(res), businessId, filter));
  });

  router.post(`${base}/products`, MANAGE, requirePerson, async (req, res) => {
    const { businessId } = zBusiness.parse(req.params);
    const input = zProductInput.parse(req.body);
    res.status(201).json(await createProduct(personOf(res), businessId, input));
  });

  router.get(
    `${base}/products/:productId`,
    VIEW,
    requirePerson,
    async (req, res) => {
      const { businessId, productId } = zProduct.parse(req.params);
      res.json(await getProduct(personOf(res), businessId, productId));
    },
  );

  router.put(
    `${base}/products/:productId`,
    MANAGE,
    requirePerson,
    async (req, res) => {
      const { businessId, productId } = zProduct.parse(req.params);
      const change = zProductChange.parse(req.body);
      res.json(
        await changeProduct(personOf(res), businessId, productId, change),
      );
    },
  );

  for (const [word, archived] of [
    ["archive", true],
    ["restore", false],
  ] as const)
    router.post(
      `${base}/products/:productId/${word}`,
      MANAGE,
      requirePerson,
      async (req, res) => {
        const { businessId, productId } = zProduct.parse(req.params);
        res.json(
          await setProductArchived(
            personOf(res),
            businessId,
            productId,
            archived,
          ),
        );
      },
    );

  // The body is the picture itself. Its declared type is ignored: the use
  // case reads what it is from its bytes.
  router.put(
    `${base}/products/:productId/image`,
    MANAGE,
    requirePerson,
    express.raw({ limit: MAX_IMAGE_BYTES, type: () => true }),
    async (req, res) => {
      const { businessId, productId } = zProduct.parse(req.params);
      const bytes = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      res.json(
        await setProductImage(personOf(res), businessId, productId, bytes),
      );
    },
  );

  router.post(
    `${base}/products/:productId/image/remove`,
    MANAGE,
    requirePerson,
    async (req, res) => {
      const { businessId, productId } = zProduct.parse(req.params);
      res.json(await removeProductImage(personOf(res), businessId, productId));
    },
  );

  // Product pictures are public by their random address (design 6.12): a
  // receipt page and a phone with no session both show them. A name is
  // written once, so a copy never goes stale.
  router.get(
    "/images/:businessId/:file",
    access("public"),
    async (req, res) => {
      const { businessId, file } = zImage.parse(req.params);
      const bytes = await getPublic(`${businessId}/${file}`);
      if (!bytes) throw new AppError("NOT_FOUND", "no such picture");
      res
        .set("Cache-Control", "public, max-age=31536000, immutable")
        .type("image/webp")
        .send(bytes);
    },
  );

  router.get(
    `${base}/products/:productId/prices`,
    PRICE,
    requirePerson,
    async (req, res) => {
      const { businessId, productId } = zProduct.parse(req.params);
      res.json({
        changes: await priceHistory(personOf(res), businessId, productId),
      });
    },
  );

  router.put(
    `${base}/selling-units/:unitId/branch-prices/:branchId`,
    PRICE,
    requirePerson,
    async (req, res) => {
      const { businessId, ...place } = zBranchPricePath.parse(req.params);
      const { price } = zBranchPrice.parse(req.body);
      res.json(await setBranchPrice(personOf(res), businessId, place, price));
    },
  );

  return router;
}
