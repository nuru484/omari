-- A plan's texts are for the month: what is left at its end lapses, a
-- change in the console counts at once, and one business can have a number
-- of its own (design 7.21, as changed on 26 Dec 2026).
ALTER TYPE "SmsCreditEntryType" ADD VALUE 'EXPIRE';

ALTER TABLE "subscription" ADD COLUMN "sms_allowance" INTEGER;
ALTER TABLE "subscription" ADD CONSTRAINT "subscription_sms_allowance"
  CHECK ("sms_allowance" IS NULL OR "sms_allowance" BETWEEN 0 AND 1000000);
GRANT UPDATE ("sms_allowance") ON "subscription" TO omari_ops;

ALTER TABLE "sms_credit_account"
  ADD COLUMN "allowance_month" CHAR(7),
  ADD COLUMN "allowance_given" BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN "allowance_left" BIGINT NOT NULL DEFAULT 0;
ALTER TABLE "sms_credit_account" ADD CONSTRAINT "sms_credit_account_allowance"
  CHECK ("allowance_left" >= 0 AND "allowance_left" <= "allowance_given");
GRANT UPDATE ("allowance_month", "allowance_given", "allowance_left")
  ON "sms_credit_account" TO omari_app, omari_ops;

-- A business already given this month's is not given it again.
UPDATE "sms_credit_account" a
SET "allowance_month" = right(e."reference", 7),
    "allowance_given" = e."credits",
    "allowance_left" = LEAST(e."credits", a."balance")
FROM "sms_credit_entry" e
WHERE e."business_id" = a."business_id" AND e."type" = 'GRANT'
  AND e."reference" = 'allowance:' || to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM');
