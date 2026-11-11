-- CreateEnum
CREATE TYPE "SmsKind" AS ENUM ('RECEIPT', 'REMINDER', 'CAMPAIGN', 'NOTICE');

-- CreateEnum
CREATE TYPE "SmsStatus" AS ENUM ('QUEUED', 'SENDING', 'SENT', 'DELIVERED', 'FAILED');

-- CreateTable
CREATE TABLE "sms_message" (
    "business_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "customer_id" UUID,
    "to" VARCHAR(16) NOT NULL,
    "body" VARCHAR(1000) NOT NULL,
    "kind" "SmsKind" NOT NULL,
    "segments" INTEGER NOT NULL,
    "sender_id" VARCHAR(11),
    "status" "SmsStatus" NOT NULL DEFAULT 'QUEUED',
    "provider" VARCHAR(20),
    "provider_message_id" VARCHAR(80),
    "error" VARCHAR(300),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "claimed_at" TIMESTAMPTZ(6),
    "sent_at" TIMESTAMPTZ(6),
    "delivered_at" TIMESTAMPTZ(6),

    CONSTRAINT "sms_message_pkey" PRIMARY KEY ("business_id","id")
);

-- CreateIndex
CREATE INDEX "sms_message_status_created_at_idx" ON "sms_message"("status", "created_at");

-- CreateIndex
CREATE INDEX "sms_message_business_id_created_at_idx" ON "sms_message"("business_id", "created_at");

-- CreateIndex
CREATE INDEX "sms_message_provider_provider_message_id_idx" ON "sms_message"("provider", "provider_message_id");

-- AddForeignKey
ALTER TABLE "sms_message" ADD CONSTRAINT "sms_message_business_id_customer_id_fkey" FOREIGN KEY ("business_id", "customer_id") REFERENCES "customer"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;



ALTER TABLE "sms_message" ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
CREATE POLICY sms_message_tenant ON "sms_message"
  USING (business_id = app_business_id());

-- A business writes a message and reads what became of it. Only the
-- worker, which sends for every business, moves it on.
GRANT SELECT, INSERT ON "sms_message" TO omari_app;
GRANT SELECT ON "sms_message" TO omari_ops;
GRANT UPDATE ("status", "provider", "provider_message_id", "error", "claimed_at", "sent_at", "delivered_at")
  ON "sms_message" TO omari_ops;
ALTER TABLE "sms_message" ADD CONSTRAINT sms_message_segments
  CHECK ("segments" BETWEEN 1 AND 6);
