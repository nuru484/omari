-- CreateTable
CREATE TABLE "platform_payout" (
    "id" UUID NOT NULL,
    "provider" VARCHAR(20) NOT NULL,
    "provider_batch_id" VARCHAR(120) NOT NULL,
    "amount" BIGINT NOT NULL,
    "expected" BIGINT NOT NULL,
    "payments" INTEGER NOT NULL,
    "paid_at" TIMESTAMPTZ(6) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "platform_payout_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "platform_payout_paid_at_idx" ON "platform_payout"("paid_at");

-- CreateIndex
CREATE UNIQUE INDEX "platform_payout_provider_provider_batch_id_key" ON "platform_payout"("provider", "provider_batch_id");


-- Read and written by reconciliation, which runs as the platform; read by
-- the console.
GRANT SELECT, INSERT ON "platform_payout" TO omari_ops;
ALTER TABLE "platform_payout" ADD CONSTRAINT platform_payout_amounts
  CHECK ("amount" >= 0 AND "expected" >= 0 AND "payments" >= 0);
