-- CreateEnum
CREATE TYPE "ProductKind" AS ENUM ('STOCKED', 'UNTRACKED');

-- CreateEnum
CREATE TYPE "CatalogueStatus" AS ENUM ('ACTIVE', 'ARCHIVED');

-- AlterTable
ALTER TABLE "product" ADD COLUMN     "category_id" UUID,
ADD COLUMN     "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "image_key" VARCHAR(120),
ADD COLUMN     "kind" "ProductKind" NOT NULL DEFAULT 'STOCKED',
ADD COLUMN     "status" "CatalogueStatus" NOT NULL DEFAULT 'ACTIVE',
ADD COLUMN     "tracks_batches" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "variant" ADD COLUMN     "base_unit" VARCHAR(20) NOT NULL DEFAULT 'piece',
ADD COLUMN     "status" "CatalogueStatus" NOT NULL DEFAULT 'ACTIVE';

-- CreateTable
CREATE TABLE "category" (
    "business_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "name" VARCHAR(60) NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "category_pkey" PRIMARY KEY ("business_id","id")
);

-- CreateTable
CREATE TABLE "selling_unit" (
    "business_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "variant_id" UUID NOT NULL,
    "name" VARCHAR(30) NOT NULL,
    "factor" BIGINT NOT NULL,
    "price" BIGINT NOT NULL,
    "barcode" VARCHAR(32),
    "status" "CatalogueStatus" NOT NULL DEFAULT 'ACTIVE',
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "selling_unit_pkey" PRIMARY KEY ("business_id","id")
);

-- CreateTable
CREATE TABLE "branch_price_override" (
    "business_id" UUID NOT NULL,
    "selling_unit_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "price" BIGINT NOT NULL,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "branch_price_override_pkey" PRIMARY KEY ("business_id","selling_unit_id","branch_id")
);

-- CreateTable
CREATE TABLE "selling_unit_price" (
    "business_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "selling_unit_id" UUID NOT NULL,
    "branch_id" UUID,
    "price" BIGINT,
    "set_by" UUID,
    "set_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "selling_unit_price_pkey" PRIMARY KEY ("business_id","id")
);

-- CreateIndex
CREATE INDEX "selling_unit_business_id_variant_id_idx" ON "selling_unit"("business_id", "variant_id");

-- CreateIndex
CREATE INDEX "selling_unit_price_business_id_selling_unit_id_set_at_idx" ON "selling_unit_price"("business_id", "selling_unit_id", "set_at");

-- CreateIndex
CREATE INDEX "product_business_id_status_name_idx" ON "product"("business_id", "status", "name");

-- CreateIndex
CREATE INDEX "product_business_id_category_id_idx" ON "product"("business_id", "category_id");

-- AddForeignKey
ALTER TABLE "product" ADD CONSTRAINT "product_business_id_category_id_fkey" FOREIGN KEY ("business_id", "category_id") REFERENCES "category"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "selling_unit" ADD CONSTRAINT "selling_unit_business_id_variant_id_fkey" FOREIGN KEY ("business_id", "variant_id") REFERENCES "variant"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "branch_price_override" ADD CONSTRAINT "branch_price_override_business_id_selling_unit_id_fkey" FOREIGN KEY ("business_id", "selling_unit_id") REFERENCES "selling_unit"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "branch_price_override" ADD CONSTRAINT "branch_price_override_business_id_branch_id_fkey" FOREIGN KEY ("business_id", "branch_id") REFERENCES "branch"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "selling_unit_price" ADD CONSTRAINT "selling_unit_price_business_id_selling_unit_id_fkey" FOREIGN KEY ("business_id", "selling_unit_id") REFERENCES "selling_unit"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Each variant sold so far had one price. It becomes the price of a selling
-- unit of one piece, which takes the variant's own id. Row-level security
-- binds the table's owner too, so it is lifted for the copy and put back.
ALTER TABLE "variant" NO FORCE ROW LEVEL SECURITY;
INSERT INTO "selling_unit" ("business_id", "id", "variant_id", "name", "factor", "price")
  SELECT "business_id", "id", "id", 'piece', 1000, "price" FROM "variant";
ALTER TABLE "variant" FORCE ROW LEVEL SECURITY;
ALTER TABLE "variant" DROP COLUMN "price";

-- A barcode, and a unit's name within its variant, are unique among what is
-- in use: an archived unit gives both up.
CREATE UNIQUE INDEX "selling_unit_barcode_live_key" ON "selling_unit"("business_id", "barcode")
  WHERE "status" = 'ACTIVE' AND "barcode" IS NOT NULL;
CREATE UNIQUE INDEX "selling_unit_name_live_key" ON "selling_unit"("business_id", "variant_id", lower("name"))
  WHERE "status" = 'ACTIVE';
-- Two categories never differ only by capitals.
CREATE UNIQUE INDEX "category_name_key" ON "category"("business_id", lower("name"));

ALTER TABLE "selling_unit" ADD CONSTRAINT "selling_unit_factor_check" CHECK ("factor" > 0);
ALTER TABLE "selling_unit" ADD CONSTRAINT "selling_unit_price_check" CHECK ("price" >= 0);
ALTER TABLE "branch_price_override" ADD CONSTRAINT "branch_price_override_price_check" CHECK ("price" >= 0);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['category', 'selling_unit', 'branch_price_override', 'selling_unit_price'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY %I ON %I USING (business_id = app_business_id())', t || '_tenant', t);
  END LOOP;
END $$;

-- Grants, deny by default. The catalogue is the business's to change; the
-- history of prices is append-only for every role.
GRANT INSERT, UPDATE ON "product", "variant" TO omari_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON "category", "branch_price_override" TO omari_app;
GRANT SELECT, INSERT, UPDATE ON "selling_unit" TO omari_app;
GRANT SELECT, INSERT ON "selling_unit_price" TO omari_app;

GRANT SELECT, INSERT, UPDATE ON "category", "selling_unit", "branch_price_override" TO omari_ops;
GRANT SELECT, INSERT ON "selling_unit_price" TO omari_ops;
