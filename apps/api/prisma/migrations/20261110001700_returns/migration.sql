-- Returns and refunds (design 7.16): what came back and what was given
-- back are rows of their own. The sale they point at never changes (INV-3).

-- CreateEnum
CREATE TYPE "ReturnReason" AS ENUM ('DAMAGED', 'WRONG_ITEM', 'CHANGED_MIND', 'MISTAKE', 'OTHER');

-- CreateEnum
CREATE TYPE "RefundMethod" AS ENUM ('CASH', 'MOMO_SENT', 'CREDIT_REDUCTION');

-- AlterTable
ALTER TABLE "business_settings" ADD COLUMN     "return_limit" BIGINT NOT NULL DEFAULT 20000,
ADD COLUMN     "return_window_days" INTEGER NOT NULL DEFAULT 7;

-- CreateTable
CREATE TABLE "sale_return" (
    "business_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "sale_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "reason" "ReturnReason" NOT NULL,
    "note" VARCHAR(300),
    "total" BIGINT NOT NULL,
    "created_by" UUID NOT NULL,
    "approved_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sale_return_pkey" PRIMARY KEY ("business_id","id")
);

-- CreateTable
CREATE TABLE "sale_return_line" (
    "business_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "return_id" UUID NOT NULL,
    "sale_line_id" UUID NOT NULL,
    "count" BIGINT NOT NULL,
    "base_quantity" BIGINT NOT NULL,
    "amount" BIGINT NOT NULL,
    "restocked" BOOLEAN NOT NULL,

    CONSTRAINT "sale_return_line_pkey" PRIMARY KEY ("business_id","id")
);

-- CreateTable
CREATE TABLE "refund" (
    "business_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "return_id" UUID NOT NULL,
    "method" "RefundMethod" NOT NULL,
    "amount" BIGINT NOT NULL,
    "evidence_class" "EvidenceClass" NOT NULL DEFAULT 'MERCHANT_REPORTED',

    CONSTRAINT "refund_pkey" PRIMARY KEY ("business_id","id")
);

-- CreateIndex
CREATE INDEX "sale_return_business_id_sale_id_idx" ON "sale_return"("business_id", "sale_id");

-- CreateIndex
CREATE INDEX "sale_return_business_id_created_at_idx" ON "sale_return"("business_id", "created_at");

-- CreateIndex
CREATE INDEX "sale_return_line_business_id_return_id_idx" ON "sale_return_line"("business_id", "return_id");

-- CreateIndex
CREATE INDEX "sale_return_line_business_id_sale_line_id_idx" ON "sale_return_line"("business_id", "sale_line_id");

-- CreateIndex
CREATE INDEX "refund_business_id_return_id_idx" ON "refund"("business_id", "return_id");

-- AddForeignKey
ALTER TABLE "sale_return" ADD CONSTRAINT "sale_return_business_id_sale_id_fkey" FOREIGN KEY ("business_id", "sale_id") REFERENCES "sale"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_return" ADD CONSTRAINT "sale_return_business_id_created_by_fkey" FOREIGN KEY ("business_id", "created_by") REFERENCES "membership"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_return_line" ADD CONSTRAINT "sale_return_line_business_id_return_id_fkey" FOREIGN KEY ("business_id", "return_id") REFERENCES "sale_return"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_return_line" ADD CONSTRAINT "sale_return_line_business_id_sale_line_id_fkey" FOREIGN KEY ("business_id", "sale_line_id") REFERENCES "sale_line"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refund" ADD CONSTRAINT "refund_business_id_return_id_fkey" FOREIGN KEY ("business_id", "return_id") REFERENCES "sale_return"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Rules the schema itself holds.
ALTER TABLE "sale_return" ADD CONSTRAINT sale_return_total_check CHECK ("total" >= 0);
ALTER TABLE "sale_return_line" ADD CONSTRAINT sale_return_line_amounts_check
  CHECK ("count" > 0 AND "base_quantity" > 0 AND "amount" >= 0);
-- A refund the merchant gives is the merchant's word, whatever the sale
-- was paid with: it can never be recorded as verified by the provider.
ALTER TABLE "refund" ADD CONSTRAINT refund_amount_check CHECK ("amount" > 0);
ALTER TABLE "refund" ADD CONSTRAINT refund_evidence_check
  CHECK ("evidence_class" = 'MERCHANT_REPORTED');
ALTER TABLE "business_settings" ADD CONSTRAINT business_settings_return_check
  CHECK ("return_window_days" >= 0 AND "return_limit" >= 0);

-- No more of a line ever comes back than was sold, whoever writes it and
-- however many returns arrive at once: each takes the line's lock first.
CREATE FUNCTION sale_return_line_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE sold bigint; back bigint;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.sale_line_id::text, 0));
  SELECT l."count" INTO sold FROM "sale_line" l
    WHERE l.business_id = NEW.business_id AND l.id = NEW.sale_line_id;
  SELECT COALESCE(SUM(r."count"), 0) INTO back FROM "sale_return_line" r
    WHERE r.business_id = NEW.business_id AND r.sale_line_id = NEW.sale_line_id;
  IF back + NEW."count" > sold THEN
    RAISE EXCEPTION 'more returned than sold on line %', NEW.sale_line_id
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER sale_return_line_guard BEFORE INSERT ON "sale_return_line"
  FOR EACH ROW EXECUTE FUNCTION sale_return_line_guard();

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['sale_return', 'sale_return_line', 'refund'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY %I ON %I USING (business_id = app_business_id())', t || '_tenant', t);
  END LOOP;
END $$;

-- Grants, deny by default. A return is written once and never changed.
GRANT SELECT, INSERT ON "sale_return", "sale_return_line", "refund" TO omari_app;
GRANT SELECT ON "sale_return", "sale_return_line", "refund" TO omari_ops;
GRANT UPDATE (return_window_days, return_limit) ON "business_settings" TO omari_app;
