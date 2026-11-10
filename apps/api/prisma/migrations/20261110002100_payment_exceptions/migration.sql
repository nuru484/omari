-- Payments that did not end the way a payment should, kept for a person
-- (design 7.15, INV-12, INV-13), and what the sweep needs to ask a provider
-- about an attempt again, less often each time (design 7.11).

-- CreateEnum
CREATE TYPE "PaymentExceptionKind" AS ENUM ('AMOUNT_MISMATCH', 'LATE_SUCCESS', 'DUPLICATE_PAYMENT', 'ORPHAN_PROVIDER_TXN', 'UNRESOLVED_PENDING', 'SETTLEMENT_MISMATCH', 'PROVIDER_REVERSAL');

-- CreateEnum
CREATE TYPE "PaymentExceptionStatus" AS ENUM ('OPEN', 'RESOLVED');

-- AlterTable
ALTER TABLE "payment_attempt" ADD COLUMN     "checks" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "next_check_at" TIMESTAMPTZ(6);

-- AlterTable
ALTER TABLE "provider_event" ADD COLUMN     "attempts" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "payment_exception" (
    "business_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "kind" "PaymentExceptionKind" NOT NULL,
    "status" "PaymentExceptionStatus" NOT NULL DEFAULT 'OPEN',
    "attempt_id" UUID,
    "sale_id" UUID,
    "detail" JSONB NOT NULL,
    "resolution" VARCHAR(40),
    "resolved_by" UUID,
    "resolved_at" TIMESTAMPTZ(6),
    "note" VARCHAR(300),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payment_exception_pkey" PRIMARY KEY ("business_id","id")
);

-- CreateIndex
CREATE INDEX "payment_exception_business_id_status_created_at_idx" ON "payment_exception"("business_id", "status", "created_at");

-- CreateIndex
CREATE INDEX "payment_exception_status_created_at_idx" ON "payment_exception"("status", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "payment_exception_business_id_attempt_id_kind_key" ON "payment_exception"("business_id", "attempt_id", "kind");

-- AddForeignKey
ALTER TABLE "payment_exception" ADD CONSTRAINT "payment_exception_business_id_attempt_id_fkey" FOREIGN KEY ("business_id", "attempt_id") REFERENCES "payment_attempt"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


ALTER TABLE "payment_exception" ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
CREATE POLICY payment_exception_tenant ON "payment_exception"
  USING (business_id = app_business_id());

-- What was found is written once; only its resolution is added, once.
CREATE FUNCTION payment_exception_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status = 'RESOLVED' THEN
    RAISE EXCEPTION 'payment exception % is already resolved', OLD.id
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.kind <> OLD.kind OR NEW.detail <> OLD.detail
     OR NEW.attempt_id IS DISTINCT FROM OLD.attempt_id
     OR NEW.sale_id IS DISTINCT FROM OLD.sale_id THEN
    RAISE EXCEPTION 'what payment exception % found cannot change', OLD.id
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER payment_exception_guard BEFORE UPDATE ON "payment_exception"
  FOR EACH ROW EXECUTE FUNCTION payment_exception_guard();

GRANT SELECT, INSERT ON "payment_exception" TO omari_app, omari_ops;
GRANT UPDATE ("status", "resolution", "resolved_by", "resolved_at", "note")
  ON "payment_exception" TO omari_app, omari_ops;
GRANT UPDATE ("next_check_at", "checks") ON "payment_attempt" TO omari_app;
GRANT UPDATE ("attempts") ON "provider_event" TO omari_app;

-- The sweep reads what is due across every business.
CREATE INDEX payment_attempt_due ON "payment_attempt" ("next_check_at")
  WHERE "status" IN ('CREATED', 'PENDING', 'UNKNOWN');
