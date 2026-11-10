-- CreateEnum
CREATE TYPE "CreditEntryType" AS ENUM ('CHARGE', 'PAYMENT', 'RETURN', 'WRITE_OFF');

-- AlterTable
ALTER TABLE "business_settings" ADD COLUMN     "discount_limit_bp" INTEGER NOT NULL DEFAULT 500;

-- AlterTable
ALTER TABLE "customer" ADD COLUMN     "balance" BIGINT NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "sale" ADD COLUMN     "customer_id" UUID,
ADD COLUMN     "note" VARCHAR(200),
ADD COLUMN     "override_id" UUID;

-- AlterTable
ALTER TABLE "sale_line" ADD COLUMN     "cost_snapshot" BIGINT,
ADD COLUMN     "count" BIGINT NOT NULL DEFAULT 0,
ADD COLUMN     "discount" BIGINT NOT NULL DEFAULT 0,
ADD COLUMN     "factor" BIGINT NOT NULL DEFAULT 1000,
ADD COLUMN     "selling_unit_id" UUID;

-- AlterTable
ALTER TABLE "sale_tender" ADD COLUMN     "reference" VARCHAR(80);

-- CreateTable
CREATE TABLE "credit_entry" (
    "business_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "type" "CreditEntryType" NOT NULL,
    "amount" BIGINT NOT NULL,
    "sale_id" UUID,
    "occurred_at" TIMESTAMPTZ(6) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "credit_entry_pkey" PRIMARY KEY ("business_id","id")
);

-- CreateTable
CREATE TABLE "receipt" (
    "business_id" UUID NOT NULL,
    "sale_id" UUID NOT NULL,
    "token" VARCHAR(22) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "receipt_pkey" PRIMARY KEY ("business_id","sale_id")
);

-- CreateTable
CREATE TABLE "sale_override" (
    "business_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "approved_by" UUID NOT NULL,
    "given_to" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "used_by" UUID,
    "used_at" TIMESTAMPTZ(6),

    CONSTRAINT "sale_override_pkey" PRIMARY KEY ("business_id","id")
);

-- CreateIndex
CREATE INDEX "credit_entry_business_id_customer_id_occurred_at_idx" ON "credit_entry"("business_id", "customer_id", "occurred_at");

-- CreateIndex
CREATE UNIQUE INDEX "receipt_token_key" ON "receipt"("token");

-- CreateIndex
CREATE INDEX "sale_business_id_customer_id_idx" ON "sale"("business_id", "customer_id");

-- AddForeignKey
ALTER TABLE "sale" ADD CONSTRAINT "sale_business_id_customer_id_fkey" FOREIGN KEY ("business_id", "customer_id") REFERENCES "customer"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "credit_entry" ADD CONSTRAINT "credit_entry_business_id_customer_id_fkey" FOREIGN KEY ("business_id", "customer_id") REFERENCES "customer"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "credit_entry" ADD CONSTRAINT "credit_entry_business_id_sale_id_fkey" FOREIGN KEY ("business_id", "sale_id") REFERENCES "sale"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "receipt" ADD CONSTRAINT "receipt_business_id_sale_id_fkey" FOREIGN KEY ("business_id", "sale_id") REFERENCES "sale"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Lines recorded before sales named selling units were sold by the base
-- unit: what they counted is what left stock. Row-level security binds the
-- table's owner too, so it is lifted for the copy and put back.
ALTER TABLE "sale_line" NO FORCE ROW LEVEL SECURITY;
UPDATE "sale_line" SET "count" = "quantity";
ALTER TABLE "sale_line" FORCE ROW LEVEL SECURITY;

-- Rules the schema itself holds. A line is price times count less its
-- discount, to the pesewa, half up (design 6.6): the same sum the phone
-- and the server make, checked once more where it is kept.
ALTER TABLE "sale_line" ADD CONSTRAINT sale_line_units_check
  CHECK ("count" > 0 AND "factor" > 0 AND "discount" >= 0 AND "cost_snapshot" >= 0);
ALTER TABLE "sale_line" ADD CONSTRAINT sale_line_total_check
  CHECK ("line_total" = ("unit_price" * "count" + 500) / 1000 - "discount");
ALTER TABLE "credit_entry" ADD CONSTRAINT credit_entry_amount_check CHECK ("amount" <> 0);
ALTER TABLE "business_settings" ADD CONSTRAINT business_settings_discount_check
  CHECK ("discount_limit_bp" BETWEEN 0 AND 10000);
-- A credit tender names who owes it.
CREATE FUNCTION sale_tender_credit_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.method = 'CREDIT' AND NOT EXISTS (
    SELECT 1 FROM "sale" s
    WHERE s.business_id = NEW.business_id AND s.id = NEW.sale_id AND s.customer_id IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'a credit tender needs a customer on sale %', NEW.sale_id
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER sale_tender_credit_guard BEFORE INSERT ON "sale_tender"
  FOR EACH ROW EXECUTE FUNCTION sale_tender_credit_guard();

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['credit_entry', 'receipt', 'sale_override'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY %I ON %I USING (business_id = app_business_id())', t || '_tenant', t);
  END LOOP;
END $$;

-- Grants, deny by default. The credit book and receipts are written once.
-- A customer's balance moves only with an entry; an override is only ever
-- marked used. A sale's money still has no UPDATE grant at all (INV-3).
GRANT SELECT, INSERT ON "credit_entry", "receipt", "sale_override" TO omari_app;
GRANT UPDATE (used_by, used_at) ON "sale_override" TO omari_app;
GRANT UPDATE (balance) ON "customer" TO omari_app;
GRANT UPDATE (discount_limit_bp, updated_at) ON "business_settings" TO omari_app;
-- A receipt is opened by its token, with no business known yet.
GRANT SELECT ON "receipt", "credit_entry", "sale_override" TO omari_ops;
