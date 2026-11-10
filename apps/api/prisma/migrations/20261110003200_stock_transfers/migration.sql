-- CreateEnum
CREATE TYPE "StockTransferStatus" AS ENUM ('SENT', 'RECEIVED', 'CANCELLED');

-- CreateTable
CREATE TABLE "stock_transfer" (
    "business_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "number" VARCHAR(12) NOT NULL,
    "from_branch_id" UUID NOT NULL,
    "to_branch_id" UUID NOT NULL,
    "status" "StockTransferStatus" NOT NULL DEFAULT 'SENT',
    "note" VARCHAR(300),
    "sent_by" UUID NOT NULL,
    "sent_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closed_by" UUID,
    "closed_at" TIMESTAMPTZ(6),
    "cancel_reason" VARCHAR(300),

    CONSTRAINT "stock_transfer_pkey" PRIMARY KEY ("business_id","id")
);

-- CreateTable
CREATE TABLE "stock_transfer_line" (
    "business_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "transfer_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "variant_id" UUID NOT NULL,
    "selling_unit_id" UUID NOT NULL,
    "batch_id" UUID,
    "count" BIGINT NOT NULL,
    "factor" BIGINT NOT NULL,
    "base_quantity" BIGINT NOT NULL,
    "unit_cost" BIGINT,
    "received_quantity" BIGINT,
    "variance_reason" "AdjustmentReason",

    CONSTRAINT "stock_transfer_line_pkey" PRIMARY KEY ("business_id","id")
);

-- CreateIndex
CREATE INDEX "stock_transfer_business_id_from_branch_id_sent_at_idx" ON "stock_transfer"("business_id", "from_branch_id", "sent_at");

-- CreateIndex
CREATE INDEX "stock_transfer_business_id_to_branch_id_sent_at_idx" ON "stock_transfer"("business_id", "to_branch_id", "sent_at");

-- CreateIndex
CREATE UNIQUE INDEX "stock_transfer_business_id_number_key" ON "stock_transfer"("business_id", "number");

-- CreateIndex
CREATE INDEX "stock_transfer_line_business_id_transfer_id_idx" ON "stock_transfer_line"("business_id", "transfer_id");

-- AddForeignKey
ALTER TABLE "stock_transfer" ADD CONSTRAINT "stock_transfer_business_id_from_branch_id_fkey" FOREIGN KEY ("business_id", "from_branch_id") REFERENCES "branch"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_transfer" ADD CONSTRAINT "stock_transfer_business_id_to_branch_id_fkey" FOREIGN KEY ("business_id", "to_branch_id") REFERENCES "branch"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_transfer_line" ADD CONSTRAINT "stock_transfer_line_business_id_transfer_id_fkey" FOREIGN KEY ("business_id", "transfer_id") REFERENCES "stock_transfer"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_transfer_line" ADD CONSTRAINT "stock_transfer_line_business_id_variant_id_fkey" FOREIGN KEY ("business_id", "variant_id") REFERENCES "variant"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_transfer_line" ADD CONSTRAINT "stock_transfer_line_business_id_selling_unit_id_fkey" FOREIGN KEY ("business_id", "selling_unit_id") REFERENCES "selling_unit"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_transfer_line" ADD CONSTRAINT "stock_transfer_line_business_id_batch_id_fkey" FOREIGN KEY ("business_id", "batch_id") REFERENCES "batch"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


ALTER TABLE "stock_transfer" ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
CREATE POLICY stock_transfer_tenant ON "stock_transfer"
  USING (business_id = app_business_id());
ALTER TABLE "stock_transfer_line" ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
CREATE POLICY stock_transfer_line_tenant ON "stock_transfer_line"
  USING (business_id = app_business_id());

-- What was sent is fixed. A transfer changes only in how it ended, and a
-- line only in what the destination found.
GRANT SELECT, INSERT ON "stock_transfer", "stock_transfer_line" TO omari_app;
GRANT UPDATE ("status", "closed_by", "closed_at", "cancel_reason") ON "stock_transfer" TO omari_app;
GRANT UPDATE ("received_quantity", "variance_reason") ON "stock_transfer_line" TO omari_app;
GRANT SELECT ON "stock_transfer", "stock_transfer_line" TO omari_ops;

ALTER TABLE "stock_transfer" ADD CONSTRAINT stock_transfer_branches
  CHECK ("from_branch_id" <> "to_branch_id");
ALTER TABLE "stock_transfer" ADD CONSTRAINT stock_transfer_closed
  CHECK (("status" = 'SENT') = ("closed_at" IS NULL));
ALTER TABLE "stock_transfer_line" ADD CONSTRAINT stock_transfer_line_quantities
  CHECK ("count" > 0 AND "factor" > 0 AND "base_quantity" > 0
    AND ("received_quantity" IS NULL OR "received_quantity" >= 0)
    AND ("unit_cost" IS NULL OR "unit_cost" >= 0));
-- Received or called back are ends: a transfer is never reopened.
CREATE FUNCTION stock_transfer_status_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."status" <> 'SENT' AND NEW."status" IS DISTINCT FROM OLD."status" THEN
    RAISE EXCEPTION 'transfer % is % and cannot change', OLD."id", OLD."status"
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER stock_transfer_status_guard BEFORE UPDATE ON "stock_transfer"
  FOR EACH ROW EXECUTE FUNCTION stock_transfer_status_guard();
