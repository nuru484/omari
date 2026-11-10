-- CreateEnum
CREATE TYPE "BusinessStatus" AS ENUM ('DRAFT', 'SUBMITTED', 'IN_REVIEW', 'NEEDS_INFO', 'REJECTED', 'APPROVED', 'SUSPENDED', 'CLOSED');

-- CreateEnum
CREATE TYPE "DeviceStatus" AS ENUM ('PENDING', 'ACTIVE', 'REVOKED');

-- CreateEnum
CREATE TYPE "SaleKind" AS ENUM ('BASKET', 'AMOUNT_ONLY');

-- CreateEnum
CREATE TYPE "SaleSource" AS ENUM ('STAFF', 'CUSTOMER_INITIATED');

-- CreateEnum
CREATE TYPE "SaleStatus" AS ENUM ('AWAITING_PAYMENT', 'COMPLETED', 'EXPIRED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "TenderMethod" AS ENUM ('CASH', 'CREDIT', 'QR', 'USSD', 'EXTERNAL');

-- CreateEnum
CREATE TYPE "TenderStatus" AS ENUM ('PENDING', 'CONFIRMED', 'ABANDONED');

-- CreateEnum
CREATE TYPE "EvidenceClass" AS ENUM ('PROVIDER_VERIFIED', 'MERCHANT_REPORTED');

-- CreateEnum
CREATE TYPE "MovementType" AS ENUM ('OPENING', 'RECEIPT', 'SALE', 'RECIPE_CONSUMPTION', 'RETURN', 'ADJUSTMENT', 'STOCKTAKE', 'TRANSFER_OUT', 'TRANSFER_IN', 'EXPIRY_WRITE_OFF');

-- CreateEnum
CREATE TYPE "SyncOpStatus" AS ENUM ('APPLIED', 'DUPLICATE', 'HELD', 'REJECTED');

-- CreateTable
CREATE TABLE "business" (
    "id" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "merchant_code" CHAR(7) NOT NULL,
    "status" "BusinessStatus" NOT NULL DEFAULT 'DRAFT',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "business_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "branch" (
    "business_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,

    CONSTRAINT "branch_pkey" PRIMARY KEY ("business_id","id")
);

-- CreateTable
CREATE TABLE "device" (
    "business_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "code" VARCHAR(4) NOT NULL,
    "status" "DeviceStatus" NOT NULL DEFAULT 'PENDING',
    "token_hash" CHAR(64),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "device_pkey" PRIMARY KEY ("business_id","id")
);

-- CreateTable
CREATE TABLE "product" (
    "business_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "product_pkey" PRIMARY KEY ("business_id","id")
);

-- CreateTable
CREATE TABLE "variant" (
    "business_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "name" VARCHAR(120),
    "price" BIGINT NOT NULL,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "variant_pkey" PRIMARY KEY ("business_id","id")
);

-- CreateTable
CREATE TABLE "stock_position" (
    "business_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "variant_id" UUID NOT NULL,
    "on_hand" BIGINT NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_position_pkey" PRIMARY KEY ("business_id","branch_id","variant_id")
);

-- CreateTable
CREATE TABLE "stock_movement" (
    "business_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "variant_id" UUID NOT NULL,
    "type" "MovementType" NOT NULL,
    "quantity" BIGINT NOT NULL,
    "source_type" VARCHAR(40) NOT NULL,
    "source_id" UUID NOT NULL,
    "source_line_id" UUID NOT NULL,
    "device_id" UUID,
    "occurred_at" TIMESTAMPTZ(6) NOT NULL,
    "recorded_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_movement_pkey" PRIMARY KEY ("business_id","id")
);

-- CreateTable
CREATE TABLE "sale" (
    "business_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "number" VARCHAR(20) NOT NULL,
    "kind" "SaleKind" NOT NULL,
    "source" "SaleSource" NOT NULL DEFAULT 'STAFF',
    "status" "SaleStatus" NOT NULL,
    "total" BIGINT NOT NULL,
    "device_id" UUID NOT NULL,
    "occurred_at" TIMESTAMPTZ(6) NOT NULL,
    "received_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "business_date" DATE NOT NULL,
    "expires_at" TIMESTAMPTZ(6),
    "completed_at" TIMESTAMPTZ(6),
    "flags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "sale_pkey" PRIMARY KEY ("business_id","id")
);

-- CreateTable
CREATE TABLE "sale_line" (
    "business_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "sale_id" UUID NOT NULL,
    "variant_id" UUID NOT NULL,
    "name_snapshot" VARCHAR(250) NOT NULL,
    "quantity" BIGINT NOT NULL,
    "unit_price" BIGINT NOT NULL,
    "line_total" BIGINT NOT NULL,

    CONSTRAINT "sale_line_pkey" PRIMARY KEY ("business_id","id")
);

-- CreateTable
CREATE TABLE "sale_tender" (
    "business_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "sale_id" UUID NOT NULL,
    "method" "TenderMethod" NOT NULL,
    "amount" BIGINT NOT NULL,
    "evidence_class" "EvidenceClass" NOT NULL,
    "status" "TenderStatus" NOT NULL,

    CONSTRAINT "sale_tender_pkey" PRIMARY KEY ("business_id","id")
);

-- CreateTable
CREATE TABLE "sync_op" (
    "business_id" UUID NOT NULL,
    "op_id" UUID NOT NULL,
    "device_id" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "type" VARCHAR(40) NOT NULL,
    "status" "SyncOpStatus" NOT NULL,
    "code" VARCHAR(60),
    "received_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sync_op_pkey" PRIMARY KEY ("business_id","op_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "business_merchant_code_key" ON "business"("merchant_code");

-- CreateIndex
CREATE UNIQUE INDEX "device_token_hash_key" ON "device"("token_hash");

-- CreateIndex
CREATE INDEX "device_business_id_branch_id_idx" ON "device"("business_id", "branch_id");

-- CreateIndex
CREATE UNIQUE INDEX "device_business_id_code_key" ON "device"("business_id", "code");

-- CreateIndex
CREATE INDEX "variant_business_id_product_id_idx" ON "variant"("business_id", "product_id");

-- CreateIndex
CREATE INDEX "stock_position_business_id_variant_id_idx" ON "stock_position"("business_id", "variant_id");

-- CreateIndex
CREATE INDEX "stock_movement_business_id_branch_id_variant_id_occurred_at_idx" ON "stock_movement"("business_id", "branch_id", "variant_id", "occurred_at");

-- CreateIndex
CREATE INDEX "stock_movement_business_id_variant_id_idx" ON "stock_movement"("business_id", "variant_id");

-- CreateIndex
CREATE UNIQUE INDEX "stock_movement_business_id_source_type_source_line_id_type__key" ON "stock_movement"("business_id", "source_type", "source_line_id", "type", "variant_id");

-- CreateIndex
CREATE INDEX "sale_business_id_business_date_idx" ON "sale"("business_id", "business_date");

-- CreateIndex
CREATE INDEX "sale_business_id_branch_id_idx" ON "sale"("business_id", "branch_id");

-- CreateIndex
CREATE INDEX "sale_business_id_device_id_idx" ON "sale"("business_id", "device_id");

-- CreateIndex
CREATE UNIQUE INDEX "sale_business_id_number_key" ON "sale"("business_id", "number");

-- CreateIndex
CREATE INDEX "sale_line_business_id_sale_id_idx" ON "sale_line"("business_id", "sale_id");

-- CreateIndex
CREATE INDEX "sale_line_business_id_variant_id_idx" ON "sale_line"("business_id", "variant_id");

-- CreateIndex
CREATE INDEX "sale_tender_business_id_sale_id_idx" ON "sale_tender"("business_id", "sale_id");

-- CreateIndex
CREATE INDEX "sync_op_business_id_device_id_seq_idx" ON "sync_op"("business_id", "device_id", "seq");

-- AddForeignKey
ALTER TABLE "branch" ADD CONSTRAINT "branch_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "device" ADD CONSTRAINT "device_business_id_branch_id_fkey" FOREIGN KEY ("business_id", "branch_id") REFERENCES "branch"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "variant" ADD CONSTRAINT "variant_business_id_product_id_fkey" FOREIGN KEY ("business_id", "product_id") REFERENCES "product"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_position" ADD CONSTRAINT "stock_position_business_id_branch_id_fkey" FOREIGN KEY ("business_id", "branch_id") REFERENCES "branch"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_position" ADD CONSTRAINT "stock_position_business_id_variant_id_fkey" FOREIGN KEY ("business_id", "variant_id") REFERENCES "variant"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movement" ADD CONSTRAINT "stock_movement_business_id_branch_id_fkey" FOREIGN KEY ("business_id", "branch_id") REFERENCES "branch"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movement" ADD CONSTRAINT "stock_movement_business_id_variant_id_fkey" FOREIGN KEY ("business_id", "variant_id") REFERENCES "variant"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale" ADD CONSTRAINT "sale_business_id_branch_id_fkey" FOREIGN KEY ("business_id", "branch_id") REFERENCES "branch"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale" ADD CONSTRAINT "sale_business_id_device_id_fkey" FOREIGN KEY ("business_id", "device_id") REFERENCES "device"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_line" ADD CONSTRAINT "sale_line_business_id_sale_id_fkey" FOREIGN KEY ("business_id", "sale_id") REFERENCES "sale"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_line" ADD CONSTRAINT "sale_line_business_id_variant_id_fkey" FOREIGN KEY ("business_id", "variant_id") REFERENCES "variant"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_tender" ADD CONSTRAINT "sale_tender_business_id_sale_id_fkey" FOREIGN KEY ("business_id", "sale_id") REFERENCES "sale"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sync_op" ADD CONSTRAINT "sync_op_business_id_device_id_fkey" FOREIGN KEY ("business_id", "device_id") REFERENCES "device"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Rules the schema itself holds.

-- INV-9: only a provider can verify, so cash, credit and external transfers
-- are always merchant-reported.
ALTER TABLE "sale_tender" ADD CONSTRAINT sale_tender_evidence_check
  CHECK (evidence_class = 'MERCHANT_REPORTED' OR method IN ('QR', 'USSD'));
ALTER TABLE "sale_tender" ADD CONSTRAINT sale_tender_amount_check CHECK (amount > 0);
ALTER TABLE "sale" ADD CONSTRAINT sale_total_check CHECK (total >= 0);
ALTER TABLE "sale_line" ADD CONSTRAINT sale_line_amounts_check
  CHECK (quantity > 0 AND unit_price >= 0 AND line_total >= 0);
ALTER TABLE "variant" ADD CONSTRAINT variant_price_check CHECK (price >= 0);
ALTER TABLE "stock_movement" ADD CONSTRAINT stock_movement_quantity_check CHECK (quantity <> 0);

-- INV-3: a completed or cancelled sale never changes. An expired one may
-- only be completed, when a late success is resolved (design 4.6).
CREATE FUNCTION sale_status_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status IN ('COMPLETED', 'CANCELLED')
     OR (OLD.status = 'EXPIRED' AND NEW.status <> 'COMPLETED') THEN
    RAISE EXCEPTION 'sale % is % and cannot change', OLD.id, OLD.status
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER sale_status_guard BEFORE UPDATE ON "sale"
  FOR EACH ROW EXECUTE FUNCTION sale_status_guard();

-- Row-level security (design 3.6). The business table is the tenant itself,
-- so its policy is on id.
ALTER TABLE "business" ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
CREATE POLICY business_tenant ON "business" USING (id = app_business_id());

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['branch', 'device', 'product', 'variant', 'stock_position',
    'stock_movement', 'sale', 'sale_line', 'sale_tender', 'sync_op'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY %I ON %I USING (business_id = app_business_id())', t || '_tenant', t);
  END LOOP;
END $$;

-- Grants, deny by default. omari_app gets no UPDATE on the columns that hold
-- money or stock history: movements, lines and tender amounts are
-- append-only, and a sale changes only in status.
GRANT SELECT ON "business", "branch", "device", "product", "variant" TO omari_app;
GRANT SELECT, INSERT, UPDATE ON "stock_position" TO omari_app;
GRANT SELECT, INSERT ON "stock_movement", "sale_line", "sync_op" TO omari_app;
GRANT SELECT, INSERT ON "sale", "sale_tender" TO omari_app;
GRANT UPDATE (status, completed_at, expires_at, flags, version) ON "sale" TO omari_app;
GRANT UPDATE (status) ON "sale_tender" TO omari_app;

-- Operator paths and the local seed. History stays append-only here too.
GRANT SELECT, INSERT, UPDATE ON "business", "branch", "device", "product", "variant",
  "stock_position" TO omari_ops;
GRANT SELECT, INSERT ON "stock_movement" TO omari_ops;
GRANT SELECT ON "sale", "sale_line", "sale_tender", "sync_op" TO omari_ops;
