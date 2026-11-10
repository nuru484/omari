-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "StockExceptionKind" ADD VALUE 'EXPIRED_STOCK_SOLD';
ALTER TYPE "StockExceptionKind" ADD VALUE 'BATCH_SHORT';

-- DropIndex
DROP INDEX "stock_movement_business_id_source_type_source_line_id_type__key";

-- AlterTable
ALTER TABLE "stock_movement" ADD COLUMN     "batch_id" UUID;

-- AlterTable
ALTER TABLE "stock_receipt_line" ADD COLUMN     "batch_id" UUID;

-- CreateTable
CREATE TABLE "batch" (
    "business_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "variant_id" UUID NOT NULL,
    "number" VARCHAR(60) NOT NULL,
    "expires_on" DATE,
    "unit_cost" BIGINT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "batch_pkey" PRIMARY KEY ("business_id","id")
);

-- CreateTable
CREATE TABLE "stock_batch_position" (
    "business_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "batch_id" UUID NOT NULL,
    "variant_id" UUID NOT NULL,
    "on_hand" BIGINT NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_batch_position_pkey" PRIMARY KEY ("business_id","branch_id","batch_id")
);

-- CreateTable
CREATE TABLE "sale_line_allocation" (
    "business_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "sale_line_id" UUID NOT NULL,
    "batch_id" UUID,
    "quantity" BIGINT NOT NULL,

    CONSTRAINT "sale_line_allocation_pkey" PRIMARY KEY ("business_id","id")
);

-- CreateIndex
CREATE INDEX "batch_business_id_expires_on_idx" ON "batch"("business_id", "expires_on");

-- CreateIndex
CREATE UNIQUE INDEX "batch_business_id_variant_id_number_key" ON "batch"("business_id", "variant_id", "number");

-- CreateIndex
CREATE INDEX "stock_batch_position_business_id_branch_id_variant_id_idx" ON "stock_batch_position"("business_id", "branch_id", "variant_id");

-- CreateIndex
CREATE INDEX "sale_line_allocation_business_id_sale_line_id_idx" ON "sale_line_allocation"("business_id", "sale_line_id");

-- CreateIndex
CREATE INDEX "sale_line_allocation_business_id_batch_id_idx" ON "sale_line_allocation"("business_id", "batch_id");

-- AddForeignKey
ALTER TABLE "stock_movement" ADD CONSTRAINT "stock_movement_business_id_batch_id_fkey" FOREIGN KEY ("business_id", "batch_id") REFERENCES "batch"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_receipt_line" ADD CONSTRAINT "stock_receipt_line_business_id_batch_id_fkey" FOREIGN KEY ("business_id", "batch_id") REFERENCES "batch"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "batch" ADD CONSTRAINT "batch_business_id_variant_id_fkey" FOREIGN KEY ("business_id", "variant_id") REFERENCES "variant"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_batch_position" ADD CONSTRAINT "stock_batch_position_business_id_batch_id_fkey" FOREIGN KEY ("business_id", "batch_id") REFERENCES "batch"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_line_allocation" ADD CONSTRAINT "sale_line_allocation_business_id_sale_line_id_fkey" FOREIGN KEY ("business_id", "sale_line_id") REFERENCES "sale_line"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_line_allocation" ADD CONSTRAINT "sale_line_allocation_business_id_batch_id_fkey" FOREIGN KEY ("business_id", "batch_id") REFERENCES "batch"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- INV-5 with batches: one movement a source line, type, variant and batch.
-- A line sold from two batches is two movements; the same one twice is refused.
CREATE UNIQUE INDEX stock_movement_one_per_source ON "stock_movement" (
  "business_id", "source_type", "source_line_id", "type", "variant_id",
  COALESCE("batch_id", '00000000-0000-0000-0000-000000000000'::uuid)
);
-- And one allocation a sale line and batch.
CREATE UNIQUE INDEX sale_line_allocation_one_per_batch ON "sale_line_allocation" (
  "business_id", "sale_line_id",
  COALESCE("batch_id", '00000000-0000-0000-0000-000000000000'::uuid)
);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['batch', 'stock_batch_position', 'sale_line_allocation'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY %I ON %I USING (business_id = app_business_id())', t || '_tenant', t);
  END LOOP;
END $$;

-- A batch is what it was received as; only a wrong date can be put right.
GRANT SELECT, INSERT ON "batch" TO omari_app;
GRANT UPDATE ("expires_on") ON "batch" TO omari_app;
GRANT SELECT, INSERT, UPDATE ON "stock_batch_position" TO omari_app;
-- Where a sold line's goods came from is history, like the movement itself.
GRANT SELECT, INSERT ON "sale_line_allocation" TO omari_app;
GRANT SELECT ON "batch", "stock_batch_position", "sale_line_allocation" TO omari_ops;

-- A batch never holds less than nothing: what the batches on record do not
-- cover is sold with no batch, and flagged (design 7.6).
ALTER TABLE "stock_batch_position" ADD CONSTRAINT stock_batch_position_on_hand
  CHECK ("on_hand" >= 0);
ALTER TABLE "sale_line_allocation" ADD CONSTRAINT sale_line_allocation_quantity
  CHECK ("quantity" > 0);
ALTER TABLE "batch" ADD CONSTRAINT batch_number CHECK (length(btrim("number")) > 0);
ALTER TABLE "batch" ADD CONSTRAINT batch_unit_cost CHECK ("unit_cost" IS NULL OR "unit_cost" >= 0);
