-- The month a plan's invoice is for, so it can be printed on the invoice
-- and its receipt. The day an open one is due is the day its month starts.
-- Null on ones from before now, and on charges that are for no month.
ALTER TABLE "platform_charge" ADD COLUMN "covers_from" TIMESTAMPTZ(6);
ALTER TABLE "platform_charge" ADD COLUMN "covers_to" TIMESTAMPTZ(6);

-- A payment says which month it bought: one paid late starts on the day paid.
GRANT UPDATE ("covers_from", "covers_to") ON "platform_charge" TO omari_app;
GRANT UPDATE ("covers_from", "covers_to") ON "platform_charge" TO omari_ops;
