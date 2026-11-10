-- CreateEnum
CREATE TYPE "AdjustmentReason" AS ENUM ('DAMAGE', 'THEFT', 'CORRECTION', 'EXPIRED', 'OTHER');

-- CreateEnum
CREATE TYPE "StockExceptionKind" AS ENUM ('NEGATIVE_STOCK', 'LEDGER_MISMATCH');

-- AlterTable
ALTER TABLE "stock_position" ADD COLUMN     "reorder_at" BIGINT;

-- CreateTable
CREATE TABLE "stock_receipt" (
    "business_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "supplier" VARCHAR(120),
    "note" VARCHAR(300),
    "received_by" UUID NOT NULL,
    "received_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_receipt_pkey" PRIMARY KEY ("business_id","id")
);

-- CreateTable
CREATE TABLE "stock_receipt_line" (
    "business_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "receipt_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "variant_id" UUID NOT NULL,
    "selling_unit_id" UUID NOT NULL,
    "count" BIGINT NOT NULL,
    "base_quantity" BIGINT NOT NULL,
    "cost" BIGINT,
    "unit_cost" BIGINT,
    "on_hand_after" BIGINT NOT NULL,
    "average_after" BIGINT,

    CONSTRAINT "stock_receipt_line_pkey" PRIMARY KEY ("business_id","id")
);

-- CreateTable
CREATE TABLE "stock_adjustment" (
    "business_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "variant_id" UUID NOT NULL,
    "quantity" BIGINT NOT NULL,
    "reason" "AdjustmentReason" NOT NULL,
    "note" VARCHAR(300),
    "adjusted_by" UUID NOT NULL,
    "adjusted_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_adjustment_pkey" PRIMARY KEY ("business_id","id")
);

-- CreateTable
CREATE TABLE "stock_exception" (
    "business_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "variant_id" UUID NOT NULL,
    "kind" "StockExceptionKind" NOT NULL,
    "detail" JSONB NOT NULL,
    "raised_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolved_at" TIMESTAMPTZ(6),

    CONSTRAINT "stock_exception_pkey" PRIMARY KEY ("business_id","id")
);

-- CreateIndex
CREATE INDEX "stock_receipt_business_id_branch_id_received_at_idx" ON "stock_receipt"("business_id", "branch_id", "received_at");

-- CreateIndex
CREATE INDEX "stock_receipt_line_business_id_receipt_id_idx" ON "stock_receipt_line"("business_id", "receipt_id");

-- CreateIndex
CREATE INDEX "stock_adjustment_business_id_branch_id_adjusted_at_idx" ON "stock_adjustment"("business_id", "branch_id", "adjusted_at");

-- CreateIndex
CREATE INDEX "stock_exception_business_id_resolved_at_raised_at_idx" ON "stock_exception"("business_id", "resolved_at", "raised_at");

-- AddForeignKey
ALTER TABLE "stock_receipt" ADD CONSTRAINT "stock_receipt_business_id_branch_id_fkey" FOREIGN KEY ("business_id", "branch_id") REFERENCES "branch"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_receipt_line" ADD CONSTRAINT "stock_receipt_line_business_id_receipt_id_fkey" FOREIGN KEY ("business_id", "receipt_id") REFERENCES "stock_receipt"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_receipt_line" ADD CONSTRAINT "stock_receipt_line_business_id_variant_id_fkey" FOREIGN KEY ("business_id", "variant_id") REFERENCES "variant"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_receipt_line" ADD CONSTRAINT "stock_receipt_line_business_id_selling_unit_id_fkey" FOREIGN KEY ("business_id", "selling_unit_id") REFERENCES "selling_unit"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_adjustment" ADD CONSTRAINT "stock_adjustment_business_id_branch_id_fkey" FOREIGN KEY ("business_id", "branch_id") REFERENCES "branch"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_adjustment" ADD CONSTRAINT "stock_adjustment_business_id_variant_id_fkey" FOREIGN KEY ("business_id", "variant_id") REFERENCES "variant"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_exception" ADD CONSTRAINT "stock_exception_business_id_branch_id_fkey" FOREIGN KEY ("business_id", "branch_id") REFERENCES "branch"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_exception" ADD CONSTRAINT "stock_exception_business_id_variant_id_fkey" FOREIGN KEY ("business_id", "variant_id") REFERENCES "variant"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


ALTER TABLE "stock_position" ADD CONSTRAINT "stock_position_reorder_at_check" CHECK ("reorder_at" >= 0);
ALTER TABLE "stock_receipt_line" ADD CONSTRAINT "stock_receipt_line_count_check" CHECK ("count" > 0 AND "base_quantity" > 0);
ALTER TABLE "stock_receipt_line" ADD CONSTRAINT "stock_receipt_line_cost_check" CHECK ("cost" >= 0 AND "unit_cost" >= 0);
ALTER TABLE "stock_adjustment" ADD CONSTRAINT "stock_adjustment_quantity_check" CHECK ("quantity" <> 0);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['stock_receipt', 'stock_receipt_line', 'stock_adjustment', 'stock_exception'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY %I ON %I USING (business_id = app_business_id())', t || '_tenant', t);
  END LOOP;
END $$;

-- Grants, deny by default. What came in and what was changed by hand is
-- written once and never altered, like the movements they cause. An
-- exception is raised by the API and by the nightly check, and only ever
-- marked resolved.
GRANT SELECT, INSERT ON "stock_receipt", "stock_receipt_line", "stock_adjustment", "stock_exception" TO omari_app;
GRANT UPDATE (resolved_at) ON "stock_exception" TO omari_app;

GRANT SELECT ON "stock_receipt", "stock_receipt_line", "stock_adjustment" TO omari_ops;
GRANT SELECT, INSERT ON "stock_exception" TO omari_ops;
GRANT UPDATE (resolved_at) ON "stock_exception" TO omari_ops;
