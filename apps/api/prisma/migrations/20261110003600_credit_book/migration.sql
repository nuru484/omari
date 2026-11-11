-- AlterEnum
ALTER TYPE "CreditEntryType" ADD VALUE 'OPENING';

-- AlterTable
ALTER TABLE "credit_entry" ADD COLUMN     "created_by" UUID,
ADD COLUMN     "note" VARCHAR(300);

-- AlterTable
ALTER TABLE "customer" ADD COLUMN     "credit_due_on" DATE,
ADD COLUMN     "credit_limit" BIGINT;



-- A limit is an amount, never below nothing.
ALTER TABLE "customer" ADD CONSTRAINT customer_credit_limit
  CHECK ("credit_limit" IS NULL OR "credit_limit" >= 0);
GRANT UPDATE ("credit_limit", "credit_due_on") ON "customer" TO omari_app;
