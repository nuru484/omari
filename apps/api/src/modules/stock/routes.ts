import {
  zAdjustmentInput,
  zId,
  zMovementFilter,
  zReceiptInput,
  zStockFilter,
  zThreshold,
  zBatchCorrection,
  zBatchFilter,
  zWriteOffInput,
  zStocktakeCancel,
  zStocktakeCounts,
  zStocktakeFilter,
  zStocktakeInput,
  zTransferCancel,
  zTransferFilter,
  zTransferInput,
  zTransferReceive,
  zSupplierEdit,
  zSupplierInput,
} from "@omari/core";
import { Router } from "express";
import { z } from "zod";

import { access } from "../../platform/access";
import { personOf, requirePerson } from "../identity";
import {
  cancelStocktake,
  countStocktake,
  getStocktake,
  listStocktakes,
  postStocktake,
  startStocktake,
  submitStocktake,
} from "./stocktakes.usecase";
import {
  cancelTransfer,
  getTransfer,
  listTransfers,
  receiveTransfer,
  sendTransfer,
} from "./transfers.usecase";
import {
  batchBuyers,
  correctBatch,
  listBatches,
  writeOff,
} from "./batches.usecase";
import {
  adjustStock,
  receiveStock,
  setThreshold,
} from "./change-stock.usecase";
import {
  getReceipt,
  listMovements,
  listReceipts,
  listStock,
  stockItem,
} from "./read-stock.usecase";

import {
  addSupplier,
  archiveSupplier,
  editSupplier,
  listSuppliers,
  readSupplier,
  restockable,
} from "./suppliers.usecase";

const zBusiness = z.strictObject({ businessId: zId });
const zVariant = z.strictObject({ businessId: zId, variantId: zId });
const zSupplier = z.strictObject({ businessId: zId, supplierId: zId });
const zSupplierFilter = z.strictObject({
  archived: z.literal("1").optional(),
  search: z.string().trim().min(1).max(120).optional(),
});
const zArchive = z.strictObject({ archived: z.boolean() });
const zRestock = z.strictObject({
  branchId: zId,
  search: z.string().trim().min(1).max(120).optional(),
});
const zReceipt = z.strictObject({ businessId: zId, receiptId: zId });
const zBatch = z.strictObject({ batchId: zId, businessId: zId });
const zTransfer = z.strictObject({ businessId: zId, transferId: zId });
const zStocktake = z.strictObject({ businessId: zId, stocktakeId: zId });
const zAfter = z.strictObject({ after: zId.optional() });
const zReceiptFilter = z.strictObject({
  supplierId: zId.optional(),
  after: zId.optional(),
  branchId: zId.optional(),
});

/** Drops the keys a query left out, so an absent filter is absent. */
const present = <T extends object>(value: T) =>
  Object.fromEntries(
    Object.entries(value).filter(([, entry]) => entry !== undefined),
  ) as { [K in keyof T]?: Exclude<T[K], undefined> };

export function stockRoutes(): Router {
  const router = Router();
  const base = "/businesses/:businessId/stock";
  const VIEW = access("stock.view");
  const ADJUST = access("stock.adjust");

  router.get(base, VIEW, requirePerson, async (req, res) => {
    const { businessId } = zBusiness.parse(req.params);
    const { branchId, ...rest } = zStockFilter.parse(req.query);
    res.json(
      await listStock(personOf(res), businessId, {
        branchId,
        ...present(rest),
      }),
    );
  });

  // Batches (design 7.6). Before the routes that take a variant's id, so
  // these words are never read as one.
  router.get(`${base}/batches`, VIEW, requirePerson, async (req, res) => {
    const { businessId } = zBusiness.parse(req.params);
    const filter = zBatchFilter.parse(req.query);
    res.json(await listBatches(personOf(res), businessId, filter));
  });
  router.put(
    `${base}/batches/:batchId`,
    ADJUST,
    requirePerson,
    async (req, res) => {
      const { batchId, businessId } = zBatch.parse(req.params);
      const { expiresOn } = zBatchCorrection.parse(req.body);
      res.json(
        await correctBatch(personOf(res), businessId, batchId, expiresOn),
      );
    },
  );
  router.get(
    `${base}/batches/:batchId/buyers`,
    VIEW,
    requirePerson,
    async (req, res) => {
      const { batchId, businessId } = zBatch.parse(req.params);
      const { after } = zAfter.parse(req.query);
      res.json(await batchBuyers(personOf(res), businessId, batchId, after));
    },
  );
  router.post(
    `${base}/write-offs`,
    access("stock.write_off"),
    requirePerson,
    async (req, res) => {
      const { businessId } = zBusiness.parse(req.params);
      const input = zWriteOffInput.parse(req.body);
      res.status(201).json(await writeOff(personOf(res), businessId, input));
    },
  );

  // Stock between branches (design 7.7).
  const transfers = `${base}/transfers`;
  router.get(transfers, VIEW, requirePerson, async (req, res) => {
    const { businessId } = zBusiness.parse(req.params);
    const filter = zTransferFilter.parse(req.query);
    res.json(await listTransfers(personOf(res), businessId, filter));
  });
  router.post(
    transfers,
    access("transfer.create"),
    requirePerson,
    async (req, res) => {
      const { businessId } = zBusiness.parse(req.params);
      const input = zTransferInput.parse(req.body);
      res
        .status(201)
        .json(await sendTransfer(personOf(res), businessId, input));
    },
  );
  router.get(
    `${transfers}/:transferId`,
    VIEW,
    requirePerson,
    async (req, res) => {
      const { businessId, transferId } = zTransfer.parse(req.params);
      res.json(await getTransfer(personOf(res), businessId, transferId));
    },
  );
  router.post(
    `${transfers}/:transferId/receive`,
    access("transfer.receive"),
    requirePerson,
    async (req, res) => {
      const { businessId, transferId } = zTransfer.parse(req.params);
      const input = zTransferReceive.parse(req.body ?? {});
      res.json(
        await receiveTransfer(personOf(res), businessId, transferId, input),
      );
    },
  );
  router.post(
    `${transfers}/:transferId/cancel`,
    ADJUST,
    requirePerson,
    async (req, res) => {
      const { businessId, transferId } = zTransfer.parse(req.params);
      const { reason } = zTransferCancel.parse(req.body);
      res.json(
        await cancelTransfer(personOf(res), businessId, transferId, reason),
      );
    },
  );

  const stocktakes = `${base}/stocktakes`;
  const COUNT = access("stock.count");
  router.get(stocktakes, VIEW, requirePerson, async (req, res) => {
    const { businessId } = zBusiness.parse(req.params);
    const filter = zStocktakeFilter.parse(req.query);
    res.json(await listStocktakes(personOf(res), businessId, filter));
  });
  router.post(stocktakes, COUNT, requirePerson, async (req, res) => {
    const { businessId } = zBusiness.parse(req.params);
    const input = zStocktakeInput.parse(req.body);
    res
      .status(201)
      .json(await startStocktake(personOf(res), businessId, input));
  });
  router.get(
    `${stocktakes}/:stocktakeId`,
    VIEW,
    requirePerson,
    async (req, res) => {
      const { businessId, stocktakeId } = zStocktake.parse(req.params);
      res.json(await getStocktake(personOf(res), businessId, stocktakeId));
    },
  );
  router.put(
    `${stocktakes}/:stocktakeId/counts`,
    COUNT,
    requirePerson,
    async (req, res) => {
      const { businessId, stocktakeId } = zStocktake.parse(req.params);
      const input = zStocktakeCounts.parse(req.body);
      res.json(
        await countStocktake(personOf(res), businessId, stocktakeId, input),
      );
    },
  );
  router.post(
    `${stocktakes}/:stocktakeId/submit`,
    COUNT,
    requirePerson,
    async (req, res) => {
      const { businessId, stocktakeId } = zStocktake.parse(req.params);
      res.json(await submitStocktake(personOf(res), businessId, stocktakeId));
    },
  );
  router.post(
    `${stocktakes}/:stocktakeId/post`,
    access("stocktake.post"),
    requirePerson,
    async (req, res) => {
      const { businessId, stocktakeId } = zStocktake.parse(req.params);
      res.json(await postStocktake(personOf(res), businessId, stocktakeId));
    },
  );
  router.post(
    `${stocktakes}/:stocktakeId/cancel`,
    COUNT,
    requirePerson,
    async (req, res) => {
      const { businessId, stocktakeId } = zStocktake.parse(req.params);
      const { reason } = zStocktakeCancel.parse(req.body);
      res.json(
        await cancelStocktake(personOf(res), businessId, stocktakeId, reason),
      );
    },
  );

  // Before the routes that take a variant's id, so these words are never read as one.
  router.get(`${base}/movements`, VIEW, requirePerson, async (req, res) => {
    const { businessId } = zBusiness.parse(req.params);
    const filter = present(zMovementFilter.parse(req.query));
    res.json(await listMovements(personOf(res), businessId, filter));
  });

  const RECEIVE = access("stock.receive");
  router.get(`${base}/restock`, RECEIVE, requirePerson, async (req, res) => {
    const { businessId } = zBusiness.parse(req.params);
    const filter = zRestock.parse(req.query);
    res.json(await restockable(personOf(res), businessId, filter));
  });
  const suppliers = "/businesses/:businessId/suppliers";
  router.get(suppliers, VIEW, requirePerson, async (req, res) => {
    const { businessId } = zBusiness.parse(req.params);
    const filter = zSupplierFilter.parse(req.query);
    res.json(await listSuppliers(personOf(res), businessId, filter));
  });
  router.post(suppliers, RECEIVE, requirePerson, async (req, res) => {
    const { businessId } = zBusiness.parse(req.params);
    const input = zSupplierInput.parse(req.body);
    res.status(201).json(await addSupplier(personOf(res), businessId, input));
  });
  router.get(
    `${suppliers}/:supplierId`,
    VIEW,
    requirePerson,
    async (req, res) => {
      const { businessId, supplierId } = zSupplier.parse(req.params);
      res.json(await readSupplier(personOf(res), businessId, supplierId));
    },
  );
  router.put(
    `${suppliers}/:supplierId`,
    RECEIVE,
    requirePerson,
    async (req, res) => {
      const { businessId, supplierId } = zSupplier.parse(req.params);
      const edit = zSupplierEdit.parse(req.body);
      res.json(await editSupplier(personOf(res), businessId, supplierId, edit));
    },
  );
  router.post(
    `${suppliers}/:supplierId/archive`,
    RECEIVE,
    requirePerson,
    async (req, res) => {
      const { businessId, supplierId } = zSupplier.parse(req.params);
      const { archived } = zArchive.parse(req.body);
      await archiveSupplier(personOf(res), businessId, supplierId, archived);
      res.status(204).end();
    },
  );

  router.get(`${base}/receipts`, VIEW, requirePerson, async (req, res) => {
    const { businessId } = zBusiness.parse(req.params);
    const filter = present(zReceiptFilter.parse(req.query));
    res.json(await listReceipts(personOf(res), businessId, filter));
  });

  router.post(
    `${base}/receipts`,
    access("stock.receive"),
    requirePerson,
    async (req, res) => {
      const { businessId } = zBusiness.parse(req.params);
      const input = zReceiptInput.parse(req.body);
      res
        .status(201)
        .json(await receiveStock(personOf(res), businessId, input));
    },
  );

  router.get(
    `${base}/receipts/:receiptId`,
    VIEW,
    requirePerson,
    async (req, res) => {
      const { businessId, receiptId } = zReceipt.parse(req.params);
      res.json(await getReceipt(personOf(res), businessId, receiptId));
    },
  );

  router.post(
    `${base}/adjustments`,
    ADJUST,
    requirePerson,
    async (req, res) => {
      const { businessId } = zBusiness.parse(req.params);
      const input = zAdjustmentInput.parse(req.body);
      res.status(201).json(await adjustStock(personOf(res), businessId, input));
    },
  );

  router.get(`${base}/:variantId`, VIEW, requirePerson, async (req, res) => {
    const { businessId, variantId } = zVariant.parse(req.params);
    res.json(await stockItem(personOf(res), businessId, variantId));
  });

  router.put(
    `${base}/:variantId/threshold`,
    ADJUST,
    requirePerson,
    async (req, res) => {
      const { businessId, variantId } = zVariant.parse(req.params);
      const input = zThreshold.parse(req.body);
      res.json(await setThreshold(personOf(res), businessId, variantId, input));
    },
  );

  return router;
}
