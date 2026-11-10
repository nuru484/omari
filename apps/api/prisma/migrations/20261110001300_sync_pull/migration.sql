-- AlterTable
ALTER TABLE "category" ADD COLUMN     "deleted_at" TIMESTAMPTZ(6),
ADD COLUMN     "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- AlterTable
ALTER TABLE "device" ADD COLUMN     "app_version" VARCHAR(20),
ADD COLUMN     "oldest_queued_at" TIMESTAMPTZ(6),
ADD COLUMN     "queue_length" INTEGER;

-- CreateIndex
CREATE INDEX "category_business_id_updated_at_id_idx" ON "category"("business_id", "updated_at", "id");

-- CreateIndex
CREATE INDEX "product_business_id_updated_at_id_idx" ON "product"("business_id", "updated_at", "id");

-- CreateIndex
CREATE INDEX "selling_unit_business_id_updated_at_id_idx" ON "selling_unit"("business_id", "updated_at", "id");

-- CreateIndex
CREATE INDEX "stock_position_business_id_branch_id_updated_at_variant_id_idx" ON "stock_position"("business_id", "branch_id", "updated_at", "variant_id");

-- CreateIndex
CREATE INDEX "variant_business_id_updated_at_id_idx" ON "variant"("business_id", "updated_at", "id");


-- A removed category keeps its row as a tombstone for phones to pull, so
-- its name is free again for a new one.
DROP INDEX "category_name_key";
CREATE UNIQUE INDEX "category_name_key" ON "category"("business_id", lower("name"))
  WHERE "deleted_at" IS NULL;

-- A phone reports itself at each contact.
GRANT UPDATE (queue_length, oldest_queued_at, app_version) ON "device" TO omari_app;
