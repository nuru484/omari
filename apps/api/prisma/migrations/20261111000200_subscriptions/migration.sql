-- CreateEnum
CREATE TYPE "SubscriptionStatus" AS ENUM ('TRIAL', 'ACTIVE', 'PAST_DUE', 'SUSPENDED', 'CANCELLED');

-- AlterEnum
ALTER TYPE "PlatformChargeKind" ADD VALUE 'SUBSCRIPTION';

-- AlterTable
ALTER TABLE "platform_charge" ADD COLUMN     "plan_id" UUID,
ALTER COLUMN "created_by" DROP NOT NULL;

-- AlterTable
ALTER TABLE "subscription" ADD COLUMN     "paid_through" TIMESTAMPTZ(6),
ADD COLUMN     "status" "SubscriptionStatus" NOT NULL DEFAULT 'TRIAL';

-- AddForeignKey
ALTER TABLE "platform_charge" ADD CONSTRAINT "platform_charge_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "plan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- An invoice names its plan; nothing else does. Compared as text: a value
-- added to an enum cannot be named in the transaction that adds it.
ALTER TABLE "platform_charge" ADD CONSTRAINT platform_charge_plan_for_invoice
  CHECK (("plan_id" IS NOT NULL) = ("kind"::text = 'SUBSCRIPTION'));

-- Where paying stands moves with a payment (the owner's, by the payment
-- page), with closing, and with the hourly cycle and a person at Omari.
GRANT UPDATE ("status", "paid_through", "updated_at") ON "subscription" TO omari_app;
GRANT UPDATE ("status", "paid_through") ON "subscription" TO omari_ops;
-- The cycle raises invoices, and a person at Omari records a payment made
-- some other way.
GRANT INSERT, UPDATE ("status", "paid_at") ON "platform_charge" TO omari_ops;

-- A business closed before now has nothing more to pay. Row-level security
-- binds the tables' owner too, so it is lifted for the copy and put back.
ALTER TABLE "business" NO FORCE ROW LEVEL SECURITY;
ALTER TABLE "subscription" NO FORCE ROW LEVEL SECURITY;
UPDATE "subscription" SET "status" = 'CANCELLED'
FROM "business" WHERE "business"."id" = "subscription"."business_id" AND "business"."status" = 'CLOSED';
ALTER TABLE "business" FORCE ROW LEVEL SECURITY;
ALTER TABLE "subscription" FORCE ROW LEVEL SECURITY;
