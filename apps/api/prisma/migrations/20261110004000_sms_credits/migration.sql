-- CreateEnum
CREATE TYPE "SmsCreditEntryType" AS ENUM ('PURCHASE', 'GRANT', 'HOLD', 'RELEASE', 'CONSUME', 'REFUND');

-- CreateEnum
CREATE TYPE "PlatformChargeKind" AS ENUM ('SMS_CREDITS');

-- CreateEnum
CREATE TYPE "PlatformChargeStatus" AS ENUM ('OPEN', 'PAID', 'CANCELLED');

-- AlterEnum
ALTER TYPE "PaymentPurpose" ADD VALUE 'PLATFORM';

-- AlterTable
ALTER TABLE "payment_attempt" ADD COLUMN     "platform_charge_id" UUID;

-- CreateTable
CREATE TABLE "sms_credit_account" (
    "business_id" UUID NOT NULL,
    "balance" BIGINT NOT NULL DEFAULT 0,
    "held" BIGINT NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sms_credit_account_pkey" PRIMARY KEY ("business_id")
);

-- CreateTable
CREATE TABLE "sms_credit_entry" (
    "business_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "type" "SmsCreditEntryType" NOT NULL,
    "credits" BIGINT NOT NULL,
    "reference" VARCHAR(80),
    "note" VARCHAR(300),
    "actor_id" UUID,
    "balance_after" BIGINT NOT NULL,
    "held_after" BIGINT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sms_credit_entry_pkey" PRIMARY KEY ("business_id","id")
);

-- CreateTable
CREATE TABLE "sms_credit_pack" (
    "id" UUID NOT NULL,
    "name" VARCHAR(60) NOT NULL,
    "credits" INTEGER NOT NULL,
    "price" BIGINT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "position" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sms_credit_pack_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "platform_charge" (
    "business_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "kind" "PlatformChargeKind" NOT NULL,
    "number" VARCHAR(12) NOT NULL,
    "amount" BIGINT NOT NULL,
    "status" "PlatformChargeStatus" NOT NULL DEFAULT 'OPEN',
    "pay_token" VARCHAR(22) NOT NULL,
    "pack_id" UUID,
    "credits" INTEGER,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "paid_at" TIMESTAMPTZ(6),

    CONSTRAINT "platform_charge_pkey" PRIMARY KEY ("business_id","id")
);

-- CreateIndex
CREATE INDEX "sms_credit_entry_business_id_created_at_idx" ON "sms_credit_entry"("business_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "platform_charge_pay_token_key" ON "platform_charge"("pay_token");

-- CreateIndex
CREATE INDEX "platform_charge_business_id_created_at_idx" ON "platform_charge"("business_id", "created_at");

-- AddForeignKey
ALTER TABLE "payment_attempt" ADD CONSTRAINT "payment_attempt_business_id_platform_charge_id_fkey" FOREIGN KEY ("business_id", "platform_charge_id") REFERENCES "platform_charge"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;



ALTER TABLE "sms_credit_account" ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
CREATE POLICY sms_credit_account_tenant ON "sms_credit_account"
  USING (business_id = app_business_id());
ALTER TABLE "sms_credit_entry" ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
CREATE POLICY sms_credit_entry_tenant ON "sms_credit_entry"
  USING (business_id = app_business_id());
ALTER TABLE "platform_charge" ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
CREATE POLICY platform_charge_tenant ON "platform_charge"
  USING (business_id = app_business_id());

-- The ledger is only ever added to; the account moves with each entry.
-- The worker, which sends for every business, and a person at Omari who
-- grants credits both write it too.
GRANT SELECT, INSERT ON "sms_credit_account", "sms_credit_entry" TO omari_app, omari_ops;
GRANT UPDATE ("balance", "held", "updated_at") ON "sms_credit_account" TO omari_app, omari_ops;
-- Packs are the platform's: read by everyone, set in the console.
GRANT SELECT ON "sms_credit_pack" TO omari_app;
GRANT SELECT, INSERT, UPDATE ON "sms_credit_pack" TO omari_ops;
GRANT SELECT, INSERT ON "platform_charge" TO omari_app;
GRANT UPDATE ("status", "paid_at") ON "platform_charge" TO omari_app;
GRANT SELECT ON "platform_charge" TO omari_ops;

-- INV-14: credits are never below nothing, and no more are set aside than owned.
ALTER TABLE "sms_credit_account" ADD CONSTRAINT sms_credit_account_never_negative
  CHECK ("balance" >= 0 AND "held" >= 0 AND "held" <= "balance");
ALTER TABLE "sms_credit_entry" ADD CONSTRAINT sms_credit_entry_credits CHECK ("credits" > 0);
-- One entry of a type for what caused it: a charge is credited once, a
-- message charged once.
CREATE UNIQUE INDEX sms_credit_entry_once ON "sms_credit_entry" ("business_id", "type", "reference")
  WHERE "reference" IS NOT NULL;
ALTER TABLE "sms_credit_pack" ADD CONSTRAINT sms_credit_pack_amounts
  CHECK ("credits" > 0 AND "price" > 0);
ALTER TABLE "platform_charge" ADD CONSTRAINT platform_charge_amount CHECK ("amount" > 0);

-- Paid and cancelled are ends.
CREATE FUNCTION platform_charge_status_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."status" <> 'OPEN' AND NEW."status" IS DISTINCT FROM OLD."status" THEN
    RAISE EXCEPTION 'platform charge % is % and cannot change', OLD."id", OLD."status"
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER platform_charge_status_guard BEFORE UPDATE ON "platform_charge"
  FOR EACH ROW EXECUTE FUNCTION platform_charge_status_guard();

-- A payment is for one thing: a sale's tender, a repayment link, or a
-- charge of Omari's own. The purpose is read as text here because the new
-- value cannot be named as itself in the migration that adds it.
ALTER TABLE "payment_attempt" DROP CONSTRAINT payment_attempt_purpose;
ALTER TABLE "payment_attempt" ADD CONSTRAINT payment_attempt_purpose CHECK (
  ("purpose"::text = 'SALE' AND "tender_id" IS NOT NULL
    AND "repayment_id" IS NULL AND "platform_charge_id" IS NULL)
  OR ("purpose"::text = 'CREDIT_REPAYMENT' AND "repayment_id" IS NOT NULL
    AND "tender_id" IS NULL AND "platform_charge_id" IS NULL)
  OR ("purpose"::text = 'PLATFORM' AND "platform_charge_id" IS NOT NULL
    AND "tender_id" IS NULL AND "repayment_id" IS NULL)
);
-- INV-6 for these too: one payment in progress a charge.
CREATE UNIQUE INDEX payment_attempt_one_live_platform ON "payment_attempt" ("business_id", "platform_charge_id")
  WHERE "platform_charge_id" IS NOT NULL AND "status" IN ('CREATED', 'PENDING', 'UNKNOWN');
