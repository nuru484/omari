-- CreateEnum
CREATE TYPE "ConsentState" AS ENUM ('NONE', 'GRANTED', 'WITHDRAWN');

-- CreateEnum
CREATE TYPE "ConsentSource" AS ENUM ('PAYMENT_PAGE', 'USSD', 'STAFF', 'IMPORT', 'STOP_LINK');

-- AlterTable
ALTER TABLE "customer" ADD COLUMN     "consent" "ConsentState" NOT NULL DEFAULT 'NONE',
ADD COLUMN     "consent_at" TIMESTAMPTZ(6),
ADD COLUMN     "stop_token" VARCHAR(22);

-- CreateTable
CREATE TABLE "consent_event" (
    "business_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "granted" BOOLEAN NOT NULL,
    "source" "ConsentSource" NOT NULL,
    "wording_version" INTEGER,
    "actor_id" UUID,
    "occurred_at" TIMESTAMPTZ(6) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "consent_event_pkey" PRIMARY KEY ("business_id","id")
);

-- CreateIndex
CREATE INDEX "consent_event_business_id_customer_id_occurred_at_idx" ON "consent_event"("business_id", "customer_id", "occurred_at");

-- CreateIndex
CREATE UNIQUE INDEX "customer_stop_token_key" ON "customer"("stop_token");

-- AddForeignKey
ALTER TABLE "consent_event" ADD CONSTRAINT "consent_event_business_id_customer_id_fkey" FOREIGN KEY ("business_id", "customer_id") REFERENCES "customer"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;



ALTER TABLE "consent_event" ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
CREATE POLICY consent_event_tenant ON "consent_event"
  USING (business_id = app_business_id());

-- An act of consent is written once and never changed: the events are the
-- evidence of who agreed to what, and when.
GRANT SELECT, INSERT ON "consent_event" TO omari_app;
GRANT SELECT ON "consent_event" TO omari_ops;
-- Agreeing names the wording agreed to.
ALTER TABLE "consent_event" ADD CONSTRAINT consent_event_wording
  CHECK (NOT "granted" OR "wording_version" IS NOT NULL);

GRANT UPDATE ("consent", "consent_at", "stop_token") ON "customer" TO omari_app;
