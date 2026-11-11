-- A payment says where its money goes: a business's wallet, named by its
-- settlement account and that account's payee, or, for what a business
-- pays Omari itself, Omari's own account and no wallet at all. Attempts
-- from before settlement accounts existed are left as they are.
ALTER TABLE "payment_attempt" DROP CONSTRAINT payment_attempt_destination_check;
ALTER TABLE "payment_attempt" ADD CONSTRAINT payment_attempt_destination_check
  CHECK (
    "provider_payee_code" IS NOT NULL
    AND (("purpose"::text = 'PLATFORM') = ("settlement_account_id" IS NULL))
  ) NOT VALID;
