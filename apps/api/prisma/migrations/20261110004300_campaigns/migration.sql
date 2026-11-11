-- CreateEnum
CREATE TYPE "CampaignStatus" AS ENUM ('SCHEDULED', 'SENDING', 'PAUSED', 'DONE', 'CANCELLED');

-- CreateEnum
CREATE TYPE "CampaignPause" AS ENUM ('OWNER', 'NO_CREDITS');

-- CreateEnum
CREATE TYPE "RecipientStatus" AS ENUM ('QUEUED', 'SENT', 'SKIPPED');

-- CreateEnum
CREATE TYPE "RecipientSkip" AS ENUM ('CONSENT', 'GONE', 'CANCELLED');

-- AlterTable
ALTER TABLE "business_settings" ADD COLUMN     "sms_paused_at" TIMESTAMPTZ(6),
ADD COLUMN     "sms_paused_reason" VARCHAR(300);

-- CreateTable
CREATE TABLE "campaign" (
    "business_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "body" VARCHAR(480) NOT NULL,
    "audience" JSONB NOT NULL,
    "status" "CampaignStatus" NOT NULL,
    "paused_for" "CampaignPause",
    "send_at" TIMESTAMPTZ(6) NOT NULL,
    "sender_id" VARCHAR(11),
    "recipients" INTEGER NOT NULL,
    "held" BIGINT NOT NULL,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "started_at" TIMESTAMPTZ(6),
    "finished_at" TIMESTAMPTZ(6),

    CONSTRAINT "campaign_pkey" PRIMARY KEY ("business_id","id")
);

-- CreateTable
CREATE TABLE "campaign_recipient" (
    "business_id" UUID NOT NULL,
    "campaign_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "body" VARCHAR(1000) NOT NULL,
    "segments" INTEGER NOT NULL,
    "status" "RecipientStatus" NOT NULL DEFAULT 'QUEUED',
    "skipped" "RecipientSkip",
    "done_at" TIMESTAMPTZ(6),

    CONSTRAINT "campaign_recipient_pkey" PRIMARY KEY ("business_id","id")
);

-- CreateTable
CREATE TABLE "sms_complaint" (
    "business_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "note" VARCHAR(500) NOT NULL,
    "recorded_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sms_complaint_pkey" PRIMARY KEY ("business_id","id")
);

-- CreateIndex
CREATE INDEX "campaign_status_send_at_idx" ON "campaign"("status", "send_at");

-- CreateIndex
CREATE INDEX "campaign_business_id_created_at_idx" ON "campaign"("business_id", "created_at");

-- CreateIndex
CREATE INDEX "campaign_recipient_business_id_campaign_id_status_id_idx" ON "campaign_recipient"("business_id", "campaign_id", "status", "id");

-- CreateIndex
CREATE UNIQUE INDEX "campaign_recipient_business_id_campaign_id_customer_id_key" ON "campaign_recipient"("business_id", "campaign_id", "customer_id");

-- CreateIndex
CREATE INDEX "sms_complaint_business_id_created_at_idx" ON "sms_complaint"("business_id", "created_at");

-- AddForeignKey
ALTER TABLE "campaign_recipient" ADD CONSTRAINT "campaign_recipient_business_id_campaign_id_fkey" FOREIGN KEY ("business_id", "campaign_id") REFERENCES "campaign"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "campaign_recipient" ADD CONSTRAINT "campaign_recipient_business_id_customer_id_fkey" FOREIGN KEY ("business_id", "customer_id") REFERENCES "customer"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


ALTER TABLE "campaign" ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
CREATE POLICY campaign_tenant ON "campaign"
  USING (business_id = app_business_id());
ALTER TABLE "campaign_recipient" ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
CREATE POLICY campaign_recipient_tenant ON "campaign_recipient"
  USING (business_id = app_business_id());
ALTER TABLE "sms_complaint" ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
CREATE POLICY sms_complaint_tenant ON "sms_complaint"
  USING (business_id = app_business_id());

-- A campaign's text, audience and recipients never change once written:
-- only where it stands does.
GRANT SELECT, INSERT ON "campaign", "campaign_recipient" TO omari_app;
GRANT UPDATE ("status", "paused_for", "started_at", "finished_at") ON "campaign" TO omari_app;
GRANT UPDATE ("status", "skipped", "done_at") ON "campaign_recipient" TO omari_app;
GRANT SELECT ON "campaign", "campaign_recipient" TO omari_ops;
-- Complaints are Omari's own record about a business.
GRANT SELECT, INSERT ON "sms_complaint" TO omari_ops;

ALTER TABLE "campaign" ADD CONSTRAINT campaign_counts
  CHECK ("recipients" > 0 AND "held" >= 0);
ALTER TABLE "campaign" ADD CONSTRAINT campaign_pause
  CHECK (("status" = 'PAUSED') = ("paused_for" IS NOT NULL));
ALTER TABLE "campaign_recipient" ADD CONSTRAINT campaign_recipient_segments
  CHECK ("segments" BETWEEN 1 AND 6);
ALTER TABLE "campaign_recipient" ADD CONSTRAINT campaign_recipient_skip
  CHECK (("status" = 'SKIPPED') = ("skipped" IS NOT NULL));
ALTER TABLE "business_settings" ADD CONSTRAINT business_settings_sms_pause
  CHECK (("sms_paused_at" IS NULL) = ("sms_paused_reason" IS NULL));
