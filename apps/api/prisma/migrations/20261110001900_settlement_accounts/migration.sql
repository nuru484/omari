-- Settlement accounts (design 7.12): where a business is paid out. A wallet
-- and its payee at the provider are never edited once set (INV-8), and an
-- attempt's destination is fixed when the attempt is made.

-- CreateEnum
CREATE TYPE "SettlementStatus" AS ENUM ('PENDING_CODE', 'PENDING_REVIEW', 'COOLING', 'ACTIVE', 'RETIRING', 'RETIRED', 'REJECTED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "SettlementCheckKind" AS ENUM ('OTP', 'NAME_CHECK', 'OPERATOR_REVIEW');

-- AlterTable
ALTER TABLE "payment_attempt" ADD COLUMN     "provider_payee_code" VARCHAR(80),
ADD COLUMN     "settlement_account_id" UUID;

-- CreateTable
CREATE TABLE "settlement_account" (
    "business_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "network" "PayerNetwork" NOT NULL,
    "msisdn" VARCHAR(16) NOT NULL,
    "account_name" VARCHAR(120),
    "status" "SettlementStatus" NOT NULL,
    "provider" VARCHAR(20) NOT NULL,
    "provider_payee_code" VARCHAR(80),
    "requested_by" UUID,
    "reviewed_by" UUID,
    "review_note" VARCHAR(300),
    "code_confirmed_at" TIMESTAMPTZ(6),
    "activates_at" TIMESTAMPTZ(6),
    "activated_at" TIMESTAMPTZ(6),
    "retired_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "settlement_account_pkey" PRIMARY KEY ("business_id","id")
);

-- CreateTable
CREATE TABLE "settlement_account_check" (
    "business_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "account_id" UUID NOT NULL,
    "kind" "SettlementCheckKind" NOT NULL,
    "passed" BOOLEAN NOT NULL,
    "detail" VARCHAR(300) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "settlement_account_check_pkey" PRIMARY KEY ("business_id","id")
);

-- CreateIndex
CREATE INDEX "settlement_account_business_id_status_idx" ON "settlement_account"("business_id", "status");

-- CreateIndex
CREATE INDEX "settlement_account_status_activates_at_idx" ON "settlement_account"("status", "activates_at");

-- CreateIndex
CREATE INDEX "settlement_account_check_business_id_account_id_idx" ON "settlement_account_check"("business_id", "account_id");

-- CreateIndex
CREATE INDEX "payment_attempt_business_id_settlement_account_id_idx" ON "payment_attempt"("business_id", "settlement_account_id");

-- AddForeignKey
ALTER TABLE "settlement_account" ADD CONSTRAINT "settlement_account_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "settlement_account_check" ADD CONSTRAINT "settlement_account_check_business_id_account_id_fkey" FOREIGN KEY ("business_id", "account_id") REFERENCES "settlement_account"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_attempt" ADD CONSTRAINT "payment_attempt_business_id_settlement_account_id_fkey" FOREIGN KEY ("business_id", "settlement_account_id") REFERENCES "settlement_account"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- One wallet takes payments at a time, and one change is on its way at a time.
CREATE UNIQUE INDEX settlement_account_one_active ON "settlement_account" ("business_id")
  WHERE "status" = 'ACTIVE';
CREATE UNIQUE INDEX settlement_account_one_in_flight ON "settlement_account" ("business_id")
  WHERE "status" IN ('PENDING_CODE', 'PENDING_REVIEW', 'COOLING');

-- A wallet that takes or took payments has its payee.
ALTER TABLE "settlement_account" ADD CONSTRAINT settlement_account_payee_check
  CHECK ("status" NOT IN ('ACTIVE', 'RETIRING', 'RETIRED') OR "provider_payee_code" IS NOT NULL);
-- Every attempt made from now on says where its money goes. Attempts from
-- before settlement accounts existed are left as they are.
ALTER TABLE "payment_attempt" ADD CONSTRAINT payment_attempt_destination_check
  CHECK ("settlement_account_id" IS NOT NULL AND "provider_payee_code" IS NOT NULL) NOT VALID;

-- INV-8: the wallet behind a row never changes, its payee is set once, and
-- it moves only the way the design allows (4.6).
CREATE FUNCTION settlement_account_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.business_id <> OLD.business_id OR NEW.network <> OLD.network
     OR NEW.msisdn <> OLD.msisdn OR NEW.provider <> OLD.provider THEN
    RAISE EXCEPTION 'the wallet of settlement account % cannot change', OLD.id
      USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.provider_payee_code IS NOT NULL
     AND NEW.provider_payee_code IS DISTINCT FROM OLD.provider_payee_code THEN
    RAISE EXCEPTION 'the payee of settlement account % cannot change', OLD.id
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.status <> OLD.status AND NOT (
       (OLD.status = 'PENDING_CODE' AND NEW.status IN ('PENDING_REVIEW', 'CANCELLED'))
    OR (OLD.status = 'PENDING_REVIEW' AND NEW.status IN ('COOLING', 'REJECTED', 'CANCELLED'))
    OR (OLD.status = 'COOLING' AND NEW.status IN ('ACTIVE', 'CANCELLED'))
    OR (OLD.status = 'ACTIVE' AND NEW.status = 'RETIRING')
    OR (OLD.status = 'RETIRING' AND NEW.status = 'RETIRED')
  ) THEN
    RAISE EXCEPTION 'settlement account % cannot go from % to %', OLD.id, OLD.status, NEW.status
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER settlement_account_guard BEFORE UPDATE ON "settlement_account"
  FOR EACH ROW EXECUTE FUNCTION settlement_account_guard();

-- INV-8: where an attempt's money goes is fixed when the attempt is made.
CREATE FUNCTION payment_attempt_destination_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.settlement_account_id IS DISTINCT FROM OLD.settlement_account_id
     OR NEW.provider_payee_code IS DISTINCT FROM OLD.provider_payee_code THEN
    RAISE EXCEPTION 'the destination of attempt % cannot change', OLD.id
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER payment_attempt_destination_guard BEFORE UPDATE ON "payment_attempt"
  FOR EACH ROW EXECUTE FUNCTION payment_attempt_destination_guard();

-- A business approved before settlement accounts existed gets one for the
-- wallet it applied with: cooling for no time at all, so the worker makes
-- its payee and starts it. Done before row security binds this role too.
INSERT INTO "settlement_account"
  ("business_id", "id", "network", "msisdn", "status", "provider", "code_confirmed_at", "activates_at")
SELECT c.business_id, gen_random_uuid(), c.wallet_network, c.wallet_msisdn, 'COOLING', 'memory',
       c.wallet_verified_at, now()
FROM "verification_case" c JOIN "business" b ON b.id = c.business_id
WHERE b.status IN ('APPROVED', 'SUSPENDED')
  AND c.wallet_msisdn IS NOT NULL AND c.wallet_network IS NOT NULL
  AND c.wallet_verified_at IS NOT NULL;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['settlement_account', 'settlement_account_check'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY %I ON %I USING (business_id = app_business_id())', t || '_tenant', t);
  END LOOP;
END $$;

-- Grants, deny by default. Nobody may rewrite a wallet or delete a row:
-- the columns that can change are named, and the trigger above holds the
-- rest even for those.
GRANT SELECT, INSERT ON "settlement_account", "settlement_account_check" TO omari_app, omari_ops;
GRANT UPDATE ("status", "account_name", "provider_payee_code", "code_confirmed_at",
              "activates_at", "activated_at", "retired_at", "reviewed_by", "review_note")
  ON "settlement_account" TO omari_app, omari_ops;
