-- Who a person is to their colleagues: a photo in each business they work
-- in, and an email address to reach them on beside their phone.
ALTER TABLE "person" ADD COLUMN "email" VARCHAR(254);
GRANT UPDATE ("email") ON "person" TO omari_app;
ALTER TABLE "membership" ADD COLUMN "photo_key" VARCHAR(80);
GRANT UPDATE ("photo_key") ON "membership" TO omari_app;
ALTER TABLE "operator" ADD COLUMN "photo_key" VARCHAR(80);

-- Two more things a business pays Omari for: a sender name of its own, and
-- sending through its own account at an SMS provider.
ALTER TYPE "PlatformChargeKind" ADD VALUE 'SENDER_NAME';
ALTER TYPE "PlatformChargeKind" ADD VALUE 'OWN_SMS';
ALTER TABLE "platform_charge" ADD COLUMN "sender_name" VARCHAR(11);
-- Compared as text: a value added to an enum cannot be named in the
-- transaction that adds it.
ALTER TABLE "platform_charge" ADD CONSTRAINT platform_charge_sender_name
  CHECK (("sender_name" IS NOT NULL) = ("kind"::text = 'SENDER_NAME'));

-- The payment a sender name was asked for with; none when it cost nothing.
ALTER TABLE "sender_id" ADD COLUMN "charge_id" UUID;
ALTER TABLE "sender_id" ADD CONSTRAINT "sender_id_business_id_charge_id_fkey"
  FOREIGN KEY ("business_id", "charge_id") REFERENCES "platform_charge"("business_id", "id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
-- A payment may be confirmed by the worker, and the request is made then.
GRANT INSERT ON "sender_id" TO omari_ops;

-- CreateTable
CREATE TABLE "own_sms_account" (
    "business_id" UUID NOT NULL,
    "provider" VARCHAR(12) NOT NULL,
    "sender_name" VARCHAR(11) NOT NULL,
    "credentials_enc" VARCHAR(1200) NOT NULL,
    "key_hint" VARCHAR(8) NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "own_sms_account_pkey" PRIMARY KEY ("business_id")
);

-- AddForeignKey
ALTER TABLE "own_sms_account" ADD CONSTRAINT "own_sms_account_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "own_sms_account" ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
CREATE POLICY own_sms_account_tenant ON "own_sms_account"
  USING (business_id = app_business_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON "own_sms_account" TO omari_app;
-- The worker opens the sealed keys to send; the console never shows them.
GRANT SELECT ON "own_sms_account" TO omari_ops;
ALTER TABLE "own_sms_account" ADD CONSTRAINT own_sms_account_provider
  CHECK ("provider" IN ('arkesel', 'frog', 'hubtel'));
ALTER TABLE "own_sms_account" ADD CONSTRAINT own_sms_account_sender
  CHECK ("sender_name" ~ '^[A-Za-z0-9 ]{3,11}$');

-- Whether a message goes through the business's own account: it is then the
-- provider's to charge for, and uses no credits of Omari's.
ALTER TABLE "sms_message" ADD COLUMN "own_account" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "campaign" ADD COLUMN "own_account" BOOLEAN NOT NULL DEFAULT false;
-- What each business used in a month, across businesses, for the console.
CREATE INDEX "sms_message_created_at_idx" ON "sms_message"("created_at");
