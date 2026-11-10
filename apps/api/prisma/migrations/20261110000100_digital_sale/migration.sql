-- CreateEnum
CREATE TYPE "PaymentAttemptStatus" AS ENUM ('CREATED', 'PENDING', 'SUCCEEDED', 'FAILED', 'UNKNOWN', 'REVERSED');

-- CreateEnum
CREATE TYPE "PaymentChannel" AS ENUM ('QR_DYNAMIC', 'QR_STATIC', 'USSD', 'LINK');

-- CreateEnum
CREATE TYPE "PayerNetwork" AS ENUM ('MTN', 'TELECEL', 'AT');

-- CreateEnum
CREATE TYPE "ConfirmedVia" AS ENUM ('EVENT', 'STATUS_QUERY', 'RECONCILIATION');

-- AlterTable
ALTER TABLE "sale" ADD COLUMN     "pay_token" VARCHAR(22);

-- CreateTable
CREATE TABLE "payment_attempt" (
    "business_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "tender_id" UUID NOT NULL,
    "provider" VARCHAR(20) NOT NULL,
    "request_reference" VARCHAR(60) NOT NULL,
    "channel" "PaymentChannel" NOT NULL,
    "payer_msisdn" VARCHAR(16) NOT NULL,
    "payer_network" "PayerNetwork" NOT NULL,
    "amount" BIGINT NOT NULL,
    "status" "PaymentAttemptStatus" NOT NULL DEFAULT 'CREATED',
    "failure_code" VARCHAR(60),
    "initiated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "confirmed_at" TIMESTAMPTZ(6),
    "confirmed_via" "ConfirmedVia",
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "payment_attempt_pkey" PRIMARY KEY ("business_id","id")
);

-- CreateTable
CREATE TABLE "provider_event" (
    "id" UUID NOT NULL,
    "provider" VARCHAR(20) NOT NULL,
    "event_id" VARCHAR(120),
    "kind" VARCHAR(40),
    "reference" VARCHAR(60),
    "signature_valid" BOOLEAN NOT NULL,
    "raw_body" TEXT NOT NULL,
    "received_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processed_at" TIMESTAMPTZ(6),
    "processing_error" VARCHAR(200),

    CONSTRAINT "provider_event_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "payment_attempt_request_reference_key" ON "payment_attempt"("request_reference");

-- CreateIndex
CREATE INDEX "payment_attempt_business_id_tender_id_idx" ON "payment_attempt"("business_id", "tender_id");

-- CreateIndex
CREATE INDEX "provider_event_reference_idx" ON "provider_event"("reference");

-- CreateIndex
CREATE UNIQUE INDEX "provider_event_provider_event_id_key" ON "provider_event"("provider", "event_id");

-- CreateIndex
CREATE UNIQUE INDEX "sale_pay_token_key" ON "sale"("pay_token");

-- AddForeignKey
ALTER TABLE "payment_attempt" ADD CONSTRAINT "payment_attempt_business_id_tender_id_fkey" FOREIGN KEY ("business_id", "tender_id") REFERENCES "sale_tender"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Written by hand from here: Prisma cannot express these.

ALTER TABLE "payment_attempt" ADD CONSTRAINT payment_attempt_amount_check CHECK (amount > 0);

-- INV-6: one live attempt per tender. A customer retries only after the
-- last attempt is final, so two charges are never out for one intent.
CREATE UNIQUE INDEX payment_attempt_one_live ON "payment_attempt" (business_id, tender_id)
  WHERE status IN ('CREATED', 'PENDING', 'UNKNOWN');

-- Design 4.6: money that arrived stays arrived. A succeeded attempt may only
-- be reversed, and a reversed one never changes.
CREATE FUNCTION payment_attempt_status_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (OLD.status = 'SUCCEEDED' AND NEW.status NOT IN ('SUCCEEDED', 'REVERSED'))
     OR (OLD.status = 'REVERSED' AND NEW.status <> 'REVERSED') THEN
    RAISE EXCEPTION 'payment attempt % is % and cannot become %', OLD.id, OLD.status, NEW.status
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER payment_attempt_status_guard BEFORE UPDATE ON "payment_attempt"
  FOR EACH ROW EXECUTE FUNCTION payment_attempt_status_guard();

ALTER TABLE "payment_attempt" ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
CREATE POLICY payment_attempt_tenant ON "payment_attempt" USING (business_id = app_business_id());

-- Grants, deny by default. What was asked of the provider (amount, payer,
-- reference) is never rewritten; an attempt changes only in its outcome.
GRANT SELECT, INSERT ON "payment_attempt" TO omari_app;
GRANT UPDATE (status, failure_code, confirmed_at, confirmed_via, version) ON "payment_attempt" TO omari_app;
-- provider_event carries no business_id and no row-level security: the
-- webhook route stores it before the business is known.
GRANT SELECT, INSERT ON "provider_event" TO omari_app;
GRANT UPDATE (processed_at, processing_error) ON "provider_event" TO omari_app;
-- The narrow lookups that find a business from a reference or a pay token.
GRANT SELECT ON "payment_attempt", "provider_event" TO omari_ops;
