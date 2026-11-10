-- CreateEnum
CREATE TYPE "PaymentRefundMethod" AS ENUM ('CASH', 'MOMO', 'PROVIDER');

-- CreateTable
CREATE TABLE "payment_refund" (
    "business_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "attempt_id" UUID NOT NULL,
    "exception_id" UUID,
    "method" "PaymentRefundMethod" NOT NULL,
    "amount" BIGINT NOT NULL,
    "evidence_class" "EvidenceClass" NOT NULL,
    "provider_reference" VARCHAR(80),
    "recorded_by" UUID NOT NULL,
    "note" VARCHAR(300),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payment_refund_pkey" PRIMARY KEY ("business_id","id")
);

-- CreateIndex
CREATE INDEX "payment_refund_business_id_attempt_id_idx" ON "payment_refund"("business_id", "attempt_id");

-- AddForeignKey
ALTER TABLE "payment_refund" ADD CONSTRAINT "payment_refund_business_id_attempt_id_fkey" FOREIGN KEY ("business_id", "attempt_id") REFERENCES "payment_attempt"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


ALTER TABLE "payment_refund" ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
CREATE POLICY payment_refund_tenant ON "payment_refund"
  USING (business_id = app_business_id());
-- Written once: a refund is a fact, and is never rewritten.
GRANT SELECT, INSERT ON "payment_refund" TO omari_app, omari_ops;
ALTER TABLE "payment_refund" ADD CONSTRAINT payment_refund_amount CHECK ("amount" > 0);
-- Only the provider's own refund is the provider's word (INV-9).
ALTER TABLE "payment_refund" ADD CONSTRAINT payment_refund_evidence
  CHECK (("method" = 'PROVIDER') = ("evidence_class" = 'PROVIDER_VERIFIED'));

-- A person at Omari closes an exception from the console.
GRANT UPDATE ("status", "resolution", "resolved_by", "resolved_at", "note") ON "payment_exception" TO omari_ops;
-- A payout a person confirmed with the provider marks its payment paid out.
GRANT UPDATE ("settlement_status", "settled_at") ON "payment_attempt" TO omari_ops;
