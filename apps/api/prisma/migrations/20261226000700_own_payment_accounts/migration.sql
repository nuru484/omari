-- A business may take mobile money through its own account at Paystack or
-- Hubtel, where Omari has chosen that for it.
CREATE TYPE "CollectionMode" AS ENUM ('OMARI', 'ASKED', 'OWN');
ALTER TABLE "business" ADD COLUMN "collection_mode" "CollectionMode" NOT NULL DEFAULT 'OMARI';

CREATE TABLE "own_payment_account" (
    "business_id" UUID NOT NULL,
    "provider" VARCHAR(12) NOT NULL,
    "credentials_enc" VARCHAR(1200) NOT NULL,
    "key_hint" VARCHAR(8) NOT NULL,
    "live" BOOLEAN NOT NULL,
    "in_use" BOOLEAN NOT NULL DEFAULT false,
    "webhook_token" VARCHAR(22) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "own_payment_account_pkey" PRIMARY KEY ("business_id","provider")
);
CREATE UNIQUE INDEX "own_payment_account_webhook_token_key" ON "own_payment_account"("webhook_token");
ALTER TABLE "own_payment_account" ADD CONSTRAINT "own_payment_account_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "own_payment_account" ADD CONSTRAINT own_payment_account_provider
  CHECK ("provider" IN ('paystack', 'hubtel'));
CREATE UNIQUE INDEX own_payment_account_one_in_use ON "own_payment_account" ("business_id") WHERE "in_use";

ALTER TABLE "own_payment_account" ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
CREATE POLICY own_payment_account_tenant ON "own_payment_account"
  USING (business_id = app_business_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON "own_payment_account" TO omari_app;
-- The console sees which accounts there are, and never the sealed keys.
GRANT SELECT ("business_id", "provider", "key_hint", "live", "in_use", "webhook_token", "created_at")
  ON "own_payment_account" TO omari_ops;
GRANT UPDATE ("in_use") ON "own_payment_account" TO omari_ops;

-- Which account took a payment is fixed with it, like where it goes.
ALTER TABLE "payment_attempt" ADD COLUMN "own_account" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "payment_attempt" ADD COLUMN "awaiting_code" BOOLEAN NOT NULL DEFAULT false;
GRANT UPDATE ("awaiting_code") ON "payment_attempt" TO omari_app;
ALTER TABLE "payment_attempt" DROP CONSTRAINT payment_attempt_destination_check;
ALTER TABLE "payment_attempt" ADD CONSTRAINT payment_attempt_destination_check
  CHECK (
    "provider_payee_code" IS NOT NULL
    AND (("purpose"::text = 'PLATFORM' OR "own_account") = ("settlement_account_id" IS NULL))
    AND NOT ("purpose"::text = 'PLATFORM' AND "own_account")
  ) NOT VALID;
