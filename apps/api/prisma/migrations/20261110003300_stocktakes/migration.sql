-- CreateEnum
CREATE TYPE "StocktakeStatus" AS ENUM ('COUNTING', 'IN_REVIEW', 'POSTED', 'CANCELLED');

-- CreateTable
CREATE TABLE "stocktake" (
    "business_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "number" VARCHAR(12) NOT NULL,
    "branch_id" UUID NOT NULL,
    "status" "StocktakeStatus" NOT NULL DEFAULT 'COUNTING',
    "category_ids" UUID[],
    "note" VARCHAR(300),
    "started_by" UUID NOT NULL,
    "started_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "submitted_at" TIMESTAMPTZ(6),
    "closed_by" UUID,
    "closed_at" TIMESTAMPTZ(6),
    "cancel_reason" VARCHAR(300),

    CONSTRAINT "stocktake_pkey" PRIMARY KEY ("business_id","id")
);

-- CreateTable
CREATE TABLE "stocktake_line" (
    "business_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "stocktake_id" UUID NOT NULL,
    "variant_id" UUID NOT NULL,
    "batch_id" UUID,
    "counted" BIGINT NOT NULL,
    "book" BIGINT NOT NULL,
    "counted_at" TIMESTAMPTZ(6) NOT NULL,
    "counted_by" UUID NOT NULL,
    "unit_cost" BIGINT,

    CONSTRAINT "stocktake_line_pkey" PRIMARY KEY ("business_id","id")
);

-- CreateIndex
CREATE INDEX "stocktake_business_id_branch_id_started_at_idx" ON "stocktake"("business_id", "branch_id", "started_at");

-- CreateIndex
CREATE UNIQUE INDEX "stocktake_business_id_number_key" ON "stocktake"("business_id", "number");

-- CreateIndex
CREATE INDEX "stocktake_line_business_id_stocktake_id_idx" ON "stocktake_line"("business_id", "stocktake_id");

-- CreateIndex
CREATE INDEX "stocktake_line_business_id_variant_id_counted_at_idx" ON "stocktake_line"("business_id", "variant_id", "counted_at");

-- AddForeignKey
ALTER TABLE "stocktake" ADD CONSTRAINT "stocktake_business_id_branch_id_fkey" FOREIGN KEY ("business_id", "branch_id") REFERENCES "branch"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stocktake_line" ADD CONSTRAINT "stocktake_line_business_id_stocktake_id_fkey" FOREIGN KEY ("business_id", "stocktake_id") REFERENCES "stocktake"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stocktake_line" ADD CONSTRAINT "stocktake_line_business_id_variant_id_fkey" FOREIGN KEY ("business_id", "variant_id") REFERENCES "variant"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stocktake_line" ADD CONSTRAINT "stocktake_line_business_id_batch_id_fkey" FOREIGN KEY ("business_id", "batch_id") REFERENCES "batch"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;



ALTER TABLE "stocktake" ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
CREATE POLICY stocktake_tenant ON "stocktake"
  USING (business_id = app_business_id());
ALTER TABLE "stocktake_line" ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
CREATE POLICY stocktake_line_tenant ON "stocktake_line"
  USING (business_id = app_business_id());

-- What a stocktake covers is fixed when it starts. It changes only in where
-- it stands, and a count only in what was found and what the book said.
GRANT SELECT, INSERT ON "stocktake", "stocktake_line" TO omari_app;
GRANT UPDATE ("status", "submitted_at", "closed_by", "closed_at", "cancel_reason") ON "stocktake" TO omari_app;
GRANT UPDATE ("counted", "book", "counted_at", "counted_by", "unit_cost") ON "stocktake_line" TO omari_app;
GRANT SELECT ON "stocktake", "stocktake_line" TO omari_ops;

ALTER TABLE "stocktake" ADD CONSTRAINT stocktake_closed
  CHECK (("status" IN ('POSTED', 'CANCELLED')) = ("closed_at" IS NOT NULL));
ALTER TABLE "stocktake_line" ADD CONSTRAINT stocktake_line_quantities
  CHECK ("counted" >= 0 AND ("unit_cost" IS NULL OR "unit_cost" >= 0));

-- One count an item, or one a batch, in a stocktake.
CREATE UNIQUE INDEX stocktake_line_one_per_item ON "stocktake_line" (
  "business_id", "stocktake_id", "variant_id",
  COALESCE("batch_id", '00000000-0000-0000-0000-000000000000'::uuid)
);
-- One stocktake open at a branch at a time.
CREATE UNIQUE INDEX stocktake_one_open ON "stocktake" ("business_id", "branch_id")
  WHERE "status" IN ('COUNTING', 'IN_REVIEW');

-- Posted and cancelled are ends, and a count in review does not go back to
-- counting.
CREATE FUNCTION stocktake_status_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."status" IS DISTINCT FROM OLD."status" AND (
    OLD."status" IN ('POSTED', 'CANCELLED')
    OR (OLD."status" = 'IN_REVIEW' AND NEW."status" = 'COUNTING')
  ) THEN
    RAISE EXCEPTION 'stocktake % is % and cannot become %', OLD."id", OLD."status", NEW."status"
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER stocktake_status_guard BEFORE UPDATE ON "stocktake"
  FOR EACH ROW EXECUTE FUNCTION stocktake_status_guard();

-- The counts of a stocktake that has ended never change: they are what the
-- ledger's STOCKTAKE movements were written from.
CREATE FUNCTION stocktake_line_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  standing "StocktakeStatus";
BEGIN
  SELECT "status" INTO standing FROM "stocktake"
  WHERE "business_id" = NEW."business_id" AND "id" = NEW."stocktake_id";
  IF standing IN ('POSTED', 'CANCELLED') THEN
    RAISE EXCEPTION 'stocktake % is % and its counts cannot change', NEW."stocktake_id", standing
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER stocktake_line_guard BEFORE INSERT OR UPDATE ON "stocktake_line"
  FOR EACH ROW EXECUTE FUNCTION stocktake_line_guard();
