-- CreateEnum
CREATE TYPE "UssdState" AS ENUM ('SHOP', 'MENU', 'BRANCH', 'SALE_CODE', 'AMOUNT', 'CONFIRM', 'OPT_IN', 'CONFIRMED', 'DISPATCHED', 'ENDED');

-- CreateTable
CREATE TABLE "ussd_session" (
    "id" UUID NOT NULL,
    "gateway" VARCHAR(20) NOT NULL,
    "gateway_session_id" VARCHAR(120) NOT NULL,
    "msisdn" VARCHAR(15) NOT NULL,
    "network" "PayerNetwork" NOT NULL,
    "state" "UssdState" NOT NULL DEFAULT 'SHOP',
    "business_id" UUID,
    "branch_id" UUID,
    "sale_id" UUID,
    "amount" BIGINT,
    "opt_in" BOOLEAN NOT NULL DEFAULT false,
    "wrong_codes" INTEGER NOT NULL DEFAULT 0,
    "end_reason" VARCHAR(60),
    "dispatch_at" TIMESTAMPTZ(6),
    "dispatched_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "ussd_session_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ussd_session_msisdn_created_at_idx" ON "ussd_session"("msisdn", "created_at");

-- CreateIndex
CREATE INDEX "ussd_session_state_dispatch_at_idx" ON "ussd_session"("state", "dispatch_at");

-- CreateIndex
CREATE UNIQUE INDEX "ussd_session_gateway_gateway_session_id_key" ON "ussd_session"("gateway", "gateway_session_id");


-- ussd_session carries no row-level security: a session begins before any
-- business is known, and is read by the gateway's session id alone.
GRANT SELECT, INSERT, UPDATE ON "ussd_session" TO omari_app;
GRANT SELECT ON "ussd_session" TO omari_ops;

-- A tender waiting for mobile money is paid by QR or by USSD, whichever
-- the customer uses: its method may follow the channel until it is paid,
-- and nothing else about a tender's method ever changes (INV-9).
GRANT UPDATE ("method") ON "sale_tender" TO omari_app;
CREATE FUNCTION sale_tender_method_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."method" IS DISTINCT FROM OLD."method" AND NOT (
    OLD."status" = 'PENDING'
    AND OLD."method" IN ('QR', 'USSD')
    AND NEW."method" IN ('QR', 'USSD')
  ) THEN
    RAISE EXCEPTION 'a tender''s method cannot change from % to %', OLD."method", NEW."method"
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER sale_tender_method_guard BEFORE UPDATE ON "sale_tender"
  FOR EACH ROW EXECUTE FUNCTION sale_tender_method_guard();
