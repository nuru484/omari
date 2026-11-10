-- What each payment costs (design 7.11, D16): Omari's fee is fixed on the
-- attempt when it is made; the provider's fee and the net are set once,
-- when the provider confirms.

-- AlterTable
ALTER TABLE "payment_attempt" ADD COLUMN     "net_amount" BIGINT,
ADD COLUMN     "platform_fee" BIGINT NOT NULL DEFAULT 0,
ADD COLUMN     "provider_fee" BIGINT,
ADD COLUMN     "provider_reference" VARCHAR(80);

-- CreateIndex
CREATE UNIQUE INDEX "payment_attempt_provider_provider_reference_key" ON "payment_attempt"("provider", "provider_reference");


ALTER TABLE "payment_attempt" ADD CONSTRAINT payment_attempt_fees_check
  CHECK ("platform_fee" >= 0 AND "platform_fee" <= "amount"
     AND ("provider_fee" IS NULL OR "provider_fee" >= 0));

-- The fee agreed when the attempt was made never moves; what the provider
-- reports is written once.
CREATE OR REPLACE FUNCTION payment_attempt_destination_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.settlement_account_id IS DISTINCT FROM OLD.settlement_account_id
     OR NEW.provider_payee_code IS DISTINCT FROM OLD.provider_payee_code THEN
    RAISE EXCEPTION 'the destination of attempt % cannot change', OLD.id
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.platform_fee <> OLD.platform_fee OR NEW.amount <> OLD.amount THEN
    RAISE EXCEPTION 'the amount and fee of attempt % cannot change', OLD.id
      USING ERRCODE = 'check_violation';
  END IF;
  IF (OLD.provider_fee IS NOT NULL AND NEW.provider_fee IS DISTINCT FROM OLD.provider_fee)
     OR (OLD.net_amount IS NOT NULL AND NEW.net_amount IS DISTINCT FROM OLD.net_amount)
     OR (OLD.provider_reference IS NOT NULL
         AND NEW.provider_reference IS DISTINCT FROM OLD.provider_reference) THEN
    RAISE EXCEPTION 'what the provider reported for attempt % is written once', OLD.id
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

GRANT UPDATE ("provider_reference", "provider_fee", "net_amount") ON "payment_attempt" TO omari_app;
