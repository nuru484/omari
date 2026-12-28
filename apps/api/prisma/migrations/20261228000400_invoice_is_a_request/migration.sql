-- An invoice asks for payment and nothing more: no stock leaves and nobody
-- owes until it is paid, when it becomes a sale. Ones issued before this
-- were credit sales from the start, and stay as they are.
ALTER TABLE "invoice" DROP CONSTRAINT invoice_sale_check;

-- The sale its customer is paying for online just now. It is the invoice's
-- own (sale_id) only once that payment is confirmed.
ALTER TABLE "invoice" ADD COLUMN "pay_sale_id" UUID;
ALTER TABLE "invoice" ADD CONSTRAINT "invoice_business_id_pay_sale_id_fkey" FOREIGN KEY ("business_id", "pay_sale_id") REFERENCES "sale"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "invoice_business_id_pay_sale_id_idx" ON "invoice" ("business_id", "pay_sale_id");

-- What a customer was sent keeps its words and its figures. The sale it
-- became is written once.
CREATE OR REPLACE FUNCTION invoice_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE moves text[] := ARRAY['status', 'voided_at', 'void_reason', 'updated_at', 'pay_sale_id', 'sale_id'];
BEGIN
  IF OLD.status = 'DRAFT' THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'an invoice that was sent is not deleted';
  END IF;
  IF (to_jsonb(NEW) - moves) IS DISTINCT FROM (to_jsonb(OLD) - moves)
     OR OLD.status = 'VOID'
     OR (OLD.sale_id IS NOT NULL AND NEW.sale_id IS DISTINCT FROM OLD.sale_id) THEN
    RAISE EXCEPTION 'an invoice that was sent does not change';
  END IF;
  RETURN NEW;
END $$;
