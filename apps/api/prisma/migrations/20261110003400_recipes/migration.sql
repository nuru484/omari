-- AlterEnum
ALTER TYPE "ProductKind" ADD VALUE 'RECIPE';

-- AlterTable
ALTER TABLE "sale_line" ADD COLUMN     "recipe_version_id" UUID;

-- CreateTable
CREATE TABLE "recipe_version" (
    "business_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "variant_id" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "recipe_version_pkey" PRIMARY KEY ("business_id","id")
);

-- CreateTable
CREATE TABLE "recipe_component" (
    "business_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "recipe_version_id" UUID NOT NULL,
    "variant_id" UUID NOT NULL,
    "quantity" BIGINT NOT NULL,

    CONSTRAINT "recipe_component_pkey" PRIMARY KEY ("business_id","id")
);

-- CreateIndex
CREATE UNIQUE INDEX "recipe_version_business_id_variant_id_number_key" ON "recipe_version"("business_id", "variant_id", "number");

-- CreateIndex
CREATE INDEX "recipe_component_business_id_variant_id_idx" ON "recipe_component"("business_id", "variant_id");

-- CreateIndex
CREATE UNIQUE INDEX "recipe_component_business_id_recipe_version_id_variant_id_key" ON "recipe_component"("business_id", "recipe_version_id", "variant_id");

-- AddForeignKey
ALTER TABLE "sale_line" ADD CONSTRAINT "sale_line_business_id_recipe_version_id_fkey" FOREIGN KEY ("business_id", "recipe_version_id") REFERENCES "recipe_version"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recipe_version" ADD CONSTRAINT "recipe_version_business_id_variant_id_fkey" FOREIGN KEY ("business_id", "variant_id") REFERENCES "variant"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recipe_component" ADD CONSTRAINT "recipe_component_business_id_recipe_version_id_fkey" FOREIGN KEY ("business_id", "recipe_version_id") REFERENCES "recipe_version"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recipe_component" ADD CONSTRAINT "recipe_component_business_id_variant_id_fkey" FOREIGN KEY ("business_id", "variant_id") REFERENCES "variant"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;



ALTER TABLE "recipe_version" ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
CREATE POLICY recipe_version_tenant ON "recipe_version"
  USING (business_id = app_business_id());
ALTER TABLE "recipe_component" ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
CREATE POLICY recipe_component_tenant ON "recipe_component"
  USING (business_id = app_business_id());

-- A version of a recipe is written once and never changes: a change is a
-- new version, so a sale keeps the one it was sold under.
GRANT SELECT, INSERT ON "recipe_version", "recipe_component" TO omari_app;
GRANT SELECT ON "recipe_version", "recipe_component" TO omari_ops;

ALTER TABLE "recipe_version" ADD CONSTRAINT recipe_version_number
  CHECK ("number" > 0);
ALTER TABLE "recipe_component" ADD CONSTRAINT recipe_component_quantity
  CHECK ("quantity" > 0);
