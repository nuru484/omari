-- CreateEnum
CREATE TYPE "PaymentPurpose" AS ENUM ('SALE', 'CREDIT_REPAYMENT');

-- CreateEnum
CREATE TYPE "RepaymentStatus" AS ENUM ('OPEN', 'PAID', 'CANCELLED');

-- AlterTable
ALTER TABLE "credit_entry" ADD COLUMN     "evidence_class" "EvidenceClass" NOT NULL DEFAULT 'MERCHANT_REPORTED',
ADD COLUMN     "repayment_id" UUID;

-- AlterTable
ALTER TABLE "payment_attempt" ADD COLUMN     "purpose" "PaymentPurpose" NOT NULL DEFAULT 'SALE',
ADD COLUMN     "repayment_id" UUID,
ALTER COLUMN "tender_id" DROP NOT NULL;

-- CreateTable
CREATE TABLE "credit_repayment" (
    "business_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "number" VARCHAR(12) NOT NULL,
    "amount" BIGINT NOT NULL,
    "pay_token" VARCHAR(22) NOT NULL,
    "status" "RepaymentStatus" NOT NULL DEFAULT 'OPEN',
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "paid_at" TIMESTAMPTZ(6),

    CONSTRAINT "credit_repayment_pkey" PRIMARY KEY ("business_id","id")
);

-- CreateIndex
CREATE UNIQUE INDEX "credit_repayment_pay_token_key" ON "credit_repayment"("pay_token");

-- CreateIndex
CREATE INDEX "credit_repayment_business_id_customer_id_idx" ON "credit_repayment"("business_id", "customer_id");

-- AddForeignKey
ALTER TABLE "payment_attempt" ADD CONSTRAINT "payment_attempt_business_id_repayment_id_fkey" FOREIGN KEY ("business_id", "repayment_id") REFERENCES "credit_repayment"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "credit_repayment" ADD CONSTRAINT "credit_repayment_business_id_customer_id_fkey" FOREIGN KEY ("business_id", "customer_id") REFERENCES "customer"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


ALTER TABLE "credit_repayment" ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
CREATE POLICY credit_repayment_tenant ON "credit_repayment"
  USING (business_id = app_business_id());
-- What a link asks for is fixed when it is made; only whether it stands changes.
GRANT SELECT, INSERT ON "credit_repayment" TO omari_app;
GRANT UPDATE ("status", "paid_at") ON "credit_repayment" TO omari_app;
-- A link is opened by its token, with no business known yet.
GRANT SELECT ON "credit_repayment" TO omari_ops;

ALTER TABLE "credit_repayment" ADD CONSTRAINT credit_repayment_amount CHECK ("amount" > 0);
ALTER TABLE "credit_repayment" ADD CONSTRAINT credit_repayment_paid
  CHECK (("status" = 'PAID') = ("paid_at" IS NOT NULL));
-- One link in use a customer: a new one replaces it.
CREATE UNIQUE INDEX credit_repayment_one_open ON "credit_repayment" ("business_id", "customer_id")
  WHERE "status" = 'OPEN';
-- Paid and cancelled are ends: a link is never reopened.
CREATE FUNCTION credit_repayment_status_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."status" <> 'OPEN' AND NEW."status" IS DISTINCT FROM OLD."status" THEN
    RAISE EXCEPTION 'repayment link % is % and cannot change', OLD."id", OLD."status"
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER credit_repayment_status_guard BEFORE UPDATE ON "credit_repayment"
  FOR EACH ROW EXECUTE FUNCTION credit_repayment_status_guard();

-- A payment is for a sale's tender or for a repayment link, never both or neither.
ALTER TABLE "payment_attempt" ADD CONSTRAINT payment_attempt_purpose CHECK (
  ("purpose" = 'SALE' AND "tender_id" IS NOT NULL AND "repayment_id" IS NULL)
  OR ("purpose" = 'CREDIT_REPAYMENT' AND "repayment_id" IS NOT NULL AND "tender_id" IS NULL)
);
-- INV-6 for links too: one payment in progress a link.
CREATE UNIQUE INDEX payment_attempt_one_live_repayment ON "payment_attempt" ("business_id", "repayment_id")
  WHERE "repayment_id" IS NOT NULL AND "status" IN ('CREATED', 'PENDING', 'UNKNOWN');

-- Only a payment that came through a link is the provider's word (INV-9),
-- and a link's payment is written to the credit book once.
ALTER TABLE "credit_entry" ADD CONSTRAINT credit_entry_evidence CHECK (
  "evidence_class" = 'MERCHANT_REPORTED'
  OR ("type" = 'PAYMENT' AND "repayment_id" IS NOT NULL)
);
CREATE UNIQUE INDEX credit_entry_one_per_repayment ON "credit_entry" ("business_id", "repayment_id")
  WHERE "repayment_id" IS NOT NULL;
