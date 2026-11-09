-- An event or audit entry written inside a business's transaction carries
-- that business without the caller naming it.
ALTER TABLE "outbox_event" ALTER COLUMN "business_id" SET DEFAULT app_business_id();
ALTER TABLE "audit_event" ALTER COLUMN "business_id" SET DEFAULT app_business_id();
