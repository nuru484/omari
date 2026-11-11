-- CreateTable
CREATE TABLE "rollup_dirty" (
    "business_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "business_date" DATE NOT NULL,
    "marked_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "rollup_dirty_pkey" PRIMARY KEY ("business_id","branch_id","business_date")
);

-- CreateTable
CREATE TABLE "daily_branch_rollup" (
    "business_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "business_date" DATE NOT NULL,
    "sales" INTEGER NOT NULL,
    "total" BIGINT NOT NULL,
    "discount" BIGINT NOT NULL,
    "tax" BIGINT NOT NULL,
    "verified" BIGINT NOT NULL,
    "reported" BIGINT NOT NULL,
    "credit" BIGINT NOT NULL,
    "detailed" BIGINT NOT NULL,
    "cost" BIGINT NOT NULL,
    "costed" BIGINT NOT NULL,
    "flagged" INTEGER NOT NULL,
    "returns" INTEGER NOT NULL,
    "returned" BIGINT NOT NULL,
    "returned_tax" BIGINT NOT NULL,
    "expenses" BIGINT NOT NULL,
    "expense_count" INTEGER NOT NULL,
    "computed_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "daily_branch_rollup_pkey" PRIMARY KEY ("business_id","branch_id","business_date")
);

-- CreateTable
CREATE TABLE "daily_product_rollup" (
    "business_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "business_date" DATE NOT NULL,
    "variant_id" UUID NOT NULL,
    "quantity" BIGINT NOT NULL,
    "revenue" BIGINT NOT NULL,
    "discount" BIGINT NOT NULL,
    "cost" BIGINT NOT NULL,
    "costed" BIGINT NOT NULL,
    "returned_quantity" BIGINT NOT NULL,
    "returned_amount" BIGINT NOT NULL,

    CONSTRAINT "daily_product_rollup_pkey" PRIMARY KEY ("business_id","branch_id","business_date","variant_id")
);

-- CreateTable
CREATE TABLE "daily_staff_rollup" (
    "business_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "business_date" DATE NOT NULL,
    "membership_id" UUID NOT NULL,
    "sales" INTEGER NOT NULL,
    "total" BIGINT NOT NULL,
    "discount" BIGINT NOT NULL,
    "returns" INTEGER NOT NULL,
    "returned" BIGINT NOT NULL,

    CONSTRAINT "daily_staff_rollup_pkey" PRIMARY KEY ("business_id","branch_id","business_date","membership_id")
);

-- CreateTable
CREATE TABLE "daily_tender_rollup" (
    "business_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "business_date" DATE NOT NULL,
    "method" "TenderMethod" NOT NULL,
    "evidence_class" "EvidenceClass" NOT NULL,
    "count" INTEGER NOT NULL,
    "amount" BIGINT NOT NULL,

    CONSTRAINT "daily_tender_rollup_pkey" PRIMARY KEY ("business_id","branch_id","business_date","method","evidence_class")
);

-- CreateIndex
CREATE INDEX "rollup_dirty_marked_at_idx" ON "rollup_dirty"("marked_at");

-- CreateIndex
CREATE INDEX "daily_branch_rollup_business_id_business_date_idx" ON "daily_branch_rollup"("business_id", "business_date");

-- CreateIndex
CREATE INDEX "daily_product_rollup_business_id_business_date_variant_id_idx" ON "daily_product_rollup"("business_id", "business_date", "variant_id");


ALTER TABLE "rollup_dirty" ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
CREATE POLICY rollup_dirty_tenant ON "rollup_dirty"
  USING (business_id = app_business_id());
ALTER TABLE "daily_branch_rollup" ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
CREATE POLICY daily_branch_rollup_tenant ON "daily_branch_rollup"
  USING (business_id = app_business_id());
ALTER TABLE "daily_product_rollup" ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
CREATE POLICY daily_product_rollup_tenant ON "daily_product_rollup"
  USING (business_id = app_business_id());
ALTER TABLE "daily_staff_rollup" ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
CREATE POLICY daily_staff_rollup_tenant ON "daily_staff_rollup"
  USING (business_id = app_business_id());
ALTER TABLE "daily_tender_rollup" ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
CREATE POLICY daily_tender_rollup_tenant ON "daily_tender_rollup"
  USING (business_id = app_business_id());

-- A business reads its rollups; only the worker, across businesses, writes them.
GRANT SELECT ON "rollup_dirty", "daily_branch_rollup", "daily_product_rollup",
  "daily_staff_rollup", "daily_tender_rollup" TO omari_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON "rollup_dirty", "daily_branch_rollup",
  "daily_product_rollup", "daily_staff_rollup", "daily_tender_rollup" TO omari_ops;
