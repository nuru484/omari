-- AlterTable
ALTER TABLE "business_settings" ADD COLUMN     "tax_enabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "tax_inclusive" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "product" ADD COLUMN     "tax_category_id" UUID;

-- CreateTable
CREATE TABLE "tax_category" (
    "business_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "name" VARCHAR(60) NOT NULL,
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tax_category_pkey" PRIMARY KEY ("business_id","id")
);

-- CreateTable
CREATE TABLE "tax_rule" (
    "business_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "category_id" UUID NOT NULL,
    "name" VARCHAR(40) NOT NULL,
    "rate_bp" INTEGER NOT NULL,
    "effective_from" DATE NOT NULL,
    "effective_to" DATE,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tax_rule_pkey" PRIMARY KEY ("business_id","id")
);

-- CreateIndex
CREATE INDEX "tax_rule_business_id_category_id_effective_from_idx" ON "tax_rule"("business_id", "category_id", "effective_from");

-- AddForeignKey
ALTER TABLE "product" ADD CONSTRAINT "product_business_id_tax_category_id_fkey" FOREIGN KEY ("business_id", "tax_category_id") REFERENCES "tax_category"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tax_rule" ADD CONSTRAINT "tax_rule_business_id_category_id_fkey" FOREIGN KEY ("business_id", "category_id") REFERENCES "tax_category"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


ALTER TABLE "tax_category" ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
CREATE POLICY tax_category_tenant ON "tax_category"
  USING (business_id = app_business_id());
ALTER TABLE "tax_rule" ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
CREATE POLICY tax_rule_tenant ON "tax_rule"
  USING (business_id = app_business_id());

GRANT SELECT, INSERT ON "tax_category", "tax_rule" TO omari_app;
GRANT UPDATE ("name") ON "tax_category" TO omari_app;
-- A rule's name, rate and first day never change: it can only be ended,
-- or taken away before its first day.
GRANT UPDATE ("effective_to") ON "tax_rule" TO omari_app;
GRANT DELETE ON "tax_rule" TO omari_app;
GRANT SELECT ON "tax_category", "tax_rule" TO omari_ops;

ALTER TABLE "tax_rule" ADD CONSTRAINT tax_rule_rate
  CHECK ("rate_bp" BETWEEN 1 AND 10000);
ALTER TABLE "tax_rule" ADD CONSTRAINT tax_rule_days
  CHECK ("effective_to" IS NULL OR "effective_to" >= "effective_from");
-- One default category a business, and one category of a name.
CREATE UNIQUE INDEX tax_category_one_default ON "tax_category" ("business_id")
  WHERE "is_default";
CREATE UNIQUE INDEX tax_category_name ON "tax_category" ("business_id", lower("name"));
