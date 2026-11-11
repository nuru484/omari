-- CreateEnum
CREATE TYPE "ReceiptSms" AS ENUM ('QUEUED', 'NO_CREDITS');

-- AlterTable
ALTER TABLE "business_settings" ADD COLUMN     "receipt_footer" VARCHAR(160),
ADD COLUMN     "receipt_sms" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "receipt" ADD COLUMN     "sms" "ReceiptSms";

