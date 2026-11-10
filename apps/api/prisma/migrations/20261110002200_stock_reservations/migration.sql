-- Stock held for a digital sale while the customer pays (design 7.5, 7.9),
-- the six-digit code a customer can pay a sale by, and the latest a sale
-- waits however long a payment is live.

-- CreateEnum
CREATE TYPE "ReservationStatus" AS ENUM ('HELD', 'CONVERTED', 'RELEASED');

-- AlterTable
ALTER TABLE "business_settings" ADD COLUMN     "oversell_digital" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "sale" ADD COLUMN     "hard_expires_at" TIMESTAMPTZ(6),
ADD COLUMN     "sale_code" VARCHAR(6);

-- AlterTable
ALTER TABLE "stock_position" ADD COLUMN     "reserved" BIGINT NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "stock_reservation" (
    "business_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "sale_id" UUID NOT NULL,
    "sale_line_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "variant_id" UUID NOT NULL,
    "quantity" BIGINT NOT NULL,
    "status" "ReservationStatus" NOT NULL DEFAULT 'HELD',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ended_at" TIMESTAMPTZ(6),

    CONSTRAINT "stock_reservation_pkey" PRIMARY KEY ("business_id","id")
);

-- CreateIndex
CREATE INDEX "stock_reservation_business_id_sale_id_idx" ON "stock_reservation"("business_id", "sale_id");

-- CreateIndex
CREATE INDEX "stock_reservation_business_id_branch_id_variant_id_status_idx" ON "stock_reservation"("business_id", "branch_id", "variant_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "stock_reservation_business_id_sale_line_id_key" ON "stock_reservation"("business_id", "sale_line_id");

-- AddForeignKey
ALTER TABLE "stock_reservation" ADD CONSTRAINT "stock_reservation_business_id_sale_id_fkey" FOREIGN KEY ("business_id", "sale_id") REFERENCES "sale"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


ALTER TABLE "stock_position" ADD CONSTRAINT stock_position_reserved_check CHECK ("reserved" >= 0);
ALTER TABLE "stock_reservation" ADD CONSTRAINT stock_reservation_quantity_check CHECK ("quantity" > 0);
ALTER TABLE "sale" ADD CONSTRAINT sale_code_check CHECK ("sale_code" IS NULL OR "sale_code" ~ '^[0-9]{6}$');
-- A code names one sale among those a customer could still pay.
CREATE UNIQUE INDEX sale_code_live ON "sale" ("business_id", "sale_code")
  WHERE "status" = 'AWAITING_PAYMENT' AND "sale_code" IS NOT NULL;

-- A reservation ends once: it becomes the sale's movement, or is let go.
CREATE FUNCTION stock_reservation_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status <> 'HELD' THEN
    RAISE EXCEPTION 'reservation % has already ended', OLD.id
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.quantity <> OLD.quantity OR NEW.variant_id <> OLD.variant_id
     OR NEW.branch_id <> OLD.branch_id OR NEW.sale_id <> OLD.sale_id THEN
    RAISE EXCEPTION 'what reservation % holds cannot change', OLD.id
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER stock_reservation_guard BEFORE UPDATE ON "stock_reservation"
  FOR EACH ROW EXECUTE FUNCTION stock_reservation_guard();

ALTER TABLE "stock_reservation" ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
CREATE POLICY stock_reservation_tenant ON "stock_reservation"
  USING (business_id = app_business_id());

GRANT SELECT, INSERT ON "stock_reservation" TO omari_app;
GRANT UPDATE ("status", "ended_at") ON "stock_reservation" TO omari_app;
GRANT SELECT ON "stock_reservation" TO omari_ops;
GRANT UPDATE ("oversell_digital") ON "business_settings" TO omari_app;
