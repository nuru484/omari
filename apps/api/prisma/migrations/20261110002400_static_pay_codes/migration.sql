-- A branch's own QR for the counter (design 7.13), and sales a customer
-- starts themselves, which no phone made.

-- CreateEnum
CREATE TYPE "PayCodeStatus" AS ENUM ('ACTIVE', 'ROTATED');

-- DropIndex
DROP INDEX "payment_attempt_payer_recent";

-- AlterTable
ALTER TABLE "sale" ALTER COLUMN "device_id" DROP NOT NULL;

-- CreateTable
CREATE TABLE "static_pay_code" (
    "business_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "token" VARCHAR(22) NOT NULL,
    "serial" VARCHAR(12) NOT NULL,
    "status" "PayCodeStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "rotated_at" TIMESTAMPTZ(6),

    CONSTRAINT "static_pay_code_pkey" PRIMARY KEY ("business_id","id")
);

-- CreateIndex
CREATE UNIQUE INDEX "static_pay_code_token_key" ON "static_pay_code"("token");

-- CreateIndex
CREATE INDEX "static_pay_code_business_id_branch_id_idx" ON "static_pay_code"("business_id", "branch_id");

-- AddForeignKey
ALTER TABLE "static_pay_code" ADD CONSTRAINT "static_pay_code_business_id_branch_id_fkey" FOREIGN KEY ("business_id", "branch_id") REFERENCES "branch"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- One code in use a branch: rotating makes another, and the old sticker stops.
CREATE UNIQUE INDEX static_pay_code_one_active ON "static_pay_code" ("business_id", "branch_id")
  WHERE "status" = 'ACTIVE';
-- A sale staff made has its phone; only one the customer started has none.
ALTER TABLE "sale" ADD CONSTRAINT sale_device_check
  CHECK ("device_id" IS NOT NULL OR "source" = 'CUSTOMER_INITIATED');

ALTER TABLE "static_pay_code" ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
CREATE POLICY static_pay_code_tenant ON "static_pay_code"
  USING (business_id = app_business_id());

GRANT SELECT, INSERT ON "static_pay_code" TO omari_app;
GRANT UPDATE ("status", "rotated_at") ON "static_pay_code" TO omari_app;
-- A code is opened by its token, with no business known yet.
GRANT SELECT ON "static_pay_code" TO omari_ops;
