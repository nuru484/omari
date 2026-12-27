-- Who a business buys from, in place of a name typed on each delivery.
CREATE TABLE "supplier" (
    "business_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "phone" VARCHAR(16),
    "location" VARCHAR(160),
    "contact" VARCHAR(80),
    "note" VARCHAR(300),
    "archived_at" TIMESTAMPTZ(6),
    "created_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "supplier_pkey" PRIMARY KEY ("business_id", "id")
);
ALTER TABLE "supplier" ADD CONSTRAINT "supplier_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- One supplier a name, however it is capitalised.
CREATE UNIQUE INDEX supplier_name ON "supplier" ("business_id", lower("name"));

ALTER TABLE "stock_receipt"
  ADD COLUMN "supplier_id" UUID,
  -- The number on the supplier's own invoice or waybill.
  ADD COLUMN "reference" VARCHAR(60),
  ADD COLUMN "received_on" DATE,
  -- What was paid for it on the day, and how. Null when nobody said.
  ADD COLUMN "paid" BIGINT,
  ADD COLUMN "paid_by" VARCHAR(12);
ALTER TABLE "stock_receipt" ADD CONSTRAINT "stock_receipt_business_id_supplier_id_fkey" FOREIGN KEY ("business_id", "supplier_id") REFERENCES "supplier"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "stock_receipt" ADD CONSTRAINT stock_receipt_paid_check
  CHECK (("paid" IS NULL OR "paid" >= 0) AND ("paid_by" IS NULL OR "paid_by" IN ('CASH', 'MOMO', 'BANK', 'OTHER')));
CREATE INDEX "stock_receipt_business_id_supplier_id_id_idx" ON "stock_receipt" ("business_id", "supplier_id", "id");
CREATE INDEX "stock_receipt_line_business_id_variant_id_idx" ON "stock_receipt_line" ("business_id", "variant_id");

-- The names typed so far become suppliers. Row-level security binds the
-- tables' owner too, so it is lifted for the copy and put back. The ids are
-- time-ordered (version 7), as the app makes them.
ALTER TABLE "stock_receipt" NO FORCE ROW LEVEL SECURITY;
ALTER TABLE "stock_receipt" DISABLE TRIGGER USER;
INSERT INTO "supplier" ("business_id", "id", "name", "created_at")
SELECT "business_id",
  encode(set_bit(set_bit(overlay(uuid_send(gen_random_uuid()) placing
    substring(int8send((extract(epoch FROM min("received_at")) * 1000)::bigint) FROM 3)
    FROM 1 FOR 6), 52, 1), 53, 1), 'hex')::uuid,
  min("supplier"), min("received_at")
FROM "stock_receipt" WHERE btrim(coalesce("supplier", '')) <> ''
GROUP BY "business_id", lower("supplier");
UPDATE "stock_receipt" SET "supplier_id" = "supplier"."id"
FROM "supplier"
WHERE "supplier"."business_id" = "stock_receipt"."business_id"
  AND lower("supplier"."name") = lower("stock_receipt"."supplier");
ALTER TABLE "stock_receipt" ENABLE TRIGGER USER;
ALTER TABLE "stock_receipt" FORCE ROW LEVEL SECURITY;

ALTER TABLE "supplier" ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
CREATE POLICY supplier_tenant ON "supplier" USING (business_id = app_business_id());
GRANT SELECT, INSERT ON "supplier" TO omari_app;
GRANT UPDATE ("name", "phone", "location", "contact", "note", "archived_at", "updated_at") ON "supplier" TO omari_app;
GRANT SELECT, INSERT ON "supplier" TO omari_ops;
