-- CreateEnum
CREATE TYPE "AttemptSettlement" AS ENUM ('UNSETTLED', 'SETTLED', 'MISMATCH');

-- CreateEnum
CREATE TYPE "ReconciliationTrigger" AS ENUM ('SCHEDULED', 'ON_DEMAND');

-- CreateEnum
CREATE TYPE "ReconciliationStatus" AS ENUM ('RUNNING', 'COMPLETED', 'FAILED');

-- AlterTable
ALTER TABLE "payment_attempt" ADD COLUMN     "settled_at" TIMESTAMPTZ(6),
ADD COLUMN     "settlement_status" "AttemptSettlement" NOT NULL DEFAULT 'UNSETTLED';

-- CreateTable
CREATE TABLE "settlement_batch" (
    "business_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "provider" VARCHAR(20) NOT NULL,
    "provider_batch_id" VARCHAR(120) NOT NULL,
    "settlement_account_id" UUID NOT NULL,
    "amount" BIGINT NOT NULL,
    "expected" BIGINT NOT NULL,
    "paid_at" TIMESTAMPTZ(6) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "settlement_batch_pkey" PRIMARY KEY ("business_id","id")
);

-- CreateTable
CREATE TABLE "settlement_item" (
    "business_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "batch_id" UUID NOT NULL,
    "attempt_id" UUID NOT NULL,
    "amount" BIGINT NOT NULL,

    CONSTRAINT "settlement_item_pkey" PRIMARY KEY ("business_id","id")
);

-- CreateTable
CREATE TABLE "reconciliation_run" (
    "id" UUID NOT NULL,
    "provider" VARCHAR(20) NOT NULL,
    "trigger" "ReconciliationTrigger" NOT NULL,
    "started_by" UUID,
    "window_from" TIMESTAMPTZ(6) NOT NULL,
    "window_to" TIMESTAMPTZ(6) NOT NULL,
    "status" "ReconciliationStatus" NOT NULL DEFAULT 'RUNNING',
    "counts" JSONB NOT NULL DEFAULT '{}',
    "error" VARCHAR(300),
    "started_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" TIMESTAMPTZ(6),

    CONSTRAINT "reconciliation_run_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reconciliation_item" (
    "id" UUID NOT NULL,
    "run_id" UUID NOT NULL,
    "finding" VARCHAR(40) NOT NULL,
    "reference" VARCHAR(120) NOT NULL,
    "shop" UUID,
    "attempt_id" UUID,
    "detail" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "reconciliation_item_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "settlement_batch_business_id_paid_at_idx" ON "settlement_batch"("business_id", "paid_at");

-- CreateIndex
CREATE UNIQUE INDEX "settlement_batch_provider_provider_batch_id_key" ON "settlement_batch"("provider", "provider_batch_id");

-- CreateIndex
CREATE INDEX "settlement_item_business_id_batch_id_idx" ON "settlement_item"("business_id", "batch_id");

-- CreateIndex
CREATE UNIQUE INDEX "settlement_item_business_id_attempt_id_key" ON "settlement_item"("business_id", "attempt_id");

-- CreateIndex
CREATE INDEX "reconciliation_run_started_at_idx" ON "reconciliation_run"("started_at");

-- CreateIndex
CREATE INDEX "reconciliation_item_run_id_id_idx" ON "reconciliation_item"("run_id", "id");

-- AddForeignKey
ALTER TABLE "settlement_batch" ADD CONSTRAINT "settlement_batch_business_id_settlement_account_id_fkey" FOREIGN KEY ("business_id", "settlement_account_id") REFERENCES "settlement_account"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "settlement_item" ADD CONSTRAINT "settlement_item_business_id_batch_id_fkey" FOREIGN KEY ("business_id", "batch_id") REFERENCES "settlement_batch"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "settlement_item" ADD CONSTRAINT "settlement_item_business_id_attempt_id_fkey" FOREIGN KEY ("business_id", "attempt_id") REFERENCES "payment_attempt"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reconciliation_item" ADD CONSTRAINT "reconciliation_item_run_id_fkey" FOREIGN KEY ("run_id") REFERENCES "reconciliation_run"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- A payout and what it covered belong to a business (design 3.6).
ALTER TABLE "settlement_batch" ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
CREATE POLICY settlement_batch_tenant ON "settlement_batch"
  USING (business_id = app_business_id());
ALTER TABLE "settlement_item" ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
CREATE POLICY settlement_item_tenant ON "settlement_item"
  USING (business_id = app_business_id());
-- Written once, never changed: a payout is a fact.
GRANT SELECT, INSERT ON "settlement_batch", "settlement_item" TO omari_app;
GRANT SELECT ON "settlement_batch", "settlement_item" TO omari_ops;
GRANT UPDATE ("settlement_status", "settled_at") ON "payment_attempt" TO omari_app;

-- A payout cannot be for less than nothing, and counts a payment's whole net.
ALTER TABLE "settlement_batch" ADD CONSTRAINT settlement_batch_amounts
  CHECK ("amount" >= 0 AND "expected" >= 0);
ALTER TABLE "settlement_item" ADD CONSTRAINT settlement_item_amount
  CHECK ("amount" >= 0);
-- Settled means there is a time it was settled, and only then.
ALTER TABLE "payment_attempt" ADD CONSTRAINT payment_attempt_settled
  CHECK (("settlement_status" = 'SETTLED') = ("settled_at" IS NOT NULL));

-- Runs and what they found are the platform's own, read across every
-- business by operators: nothing working inside a business reaches them.
GRANT SELECT, INSERT, UPDATE ON "reconciliation_run" TO omari_ops;
GRANT SELECT, INSERT ON "reconciliation_item" TO omari_ops;
