-- Each answers a query that read a whole table, or a whole shop's rows, on a
-- database with two years of trade in it (scripts/worst-case.sh).

-- A branch's sales, newest first. Replaces the index on its first two columns.
CREATE INDEX "sale_business_id_branch_id_id_idx" ON "sale" ("business_id", "branch_id", "id");
DROP INDEX "sale_business_id_branch_id_idx";

-- Customers by name, a page at a time.
CREATE INDEX "customer_business_id_name_id_idx" ON "customer" ("business_id", "name", "id");

-- What moved in a period, for the stock report.
CREATE INDEX "stock_movement_business_id_occurred_at_idx" ON "stock_movement" ("business_id", "occurred_at");

-- The phone behind every request it makes. device_installation_live names its
-- status, which the query sends as a parameter, so it could not be used.
CREATE INDEX "device_installation_hash_idx" ON "device" ("installation_hash");

-- Read every few seconds while Omari is in use, and nearly always empty.
CREATE INDEX sale_awaiting_payment ON "sale" ("expires_at") WHERE "status" = 'AWAITING_PAYMENT';
CREATE INDEX provider_event_unprocessed ON "provider_event" ("received_at") WHERE "processed_at" IS NULL;
