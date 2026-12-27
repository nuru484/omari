-- Quotes and invoices to customers. An invoice that is issued is also a
-- credit sale, which holds its stock and its debt; this is the document.
CREATE TABLE "invoice" (
    "business_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "kind" VARCHAR(8) NOT NULL,
    "status" VARCHAR(10) NOT NULL DEFAULT 'DRAFT',
    "number" VARCHAR(16),
    "branch_id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "customer_address" VARCHAR(300),
    "customer_tin" VARCHAR(20),
    "reference" VARCHAR(60),
    "issued_on" DATE,
    "due_on" DATE NOT NULL,
    "note" VARCHAR(1000),
    "terms" VARCHAR(1000),
    "discount" BIGINT NOT NULL DEFAULT 0,
    "tax" BIGINT NOT NULL DEFAULT 0,
    "tax_inclusive" BOOLEAN NOT NULL DEFAULT true,
    "tax_parts" JSONB,
    "total" BIGINT NOT NULL,
    "token" VARCHAR(22) NOT NULL,
    "sale_id" UUID,
    "quote_id" UUID,
    "voided_at" TIMESTAMPTZ(6),
    "void_reason" VARCHAR(300),
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "invoice_pkey" PRIMARY KEY ("business_id", "id"),
    CONSTRAINT invoice_kind_check CHECK ("kind" IN ('QUOTE', 'INVOICE')),
    CONSTRAINT invoice_status_check CHECK ("status" IN ('DRAFT', 'SENT', 'ACCEPTED', 'DECLINED', 'VOID')),
    -- A number once it leaves the shop, and never before.
    CONSTRAINT invoice_number_check CHECK (("status" = 'DRAFT') = ("number" IS NULL)),
    -- An invoice in force stands on its sale.
    CONSTRAINT invoice_sale_check CHECK ("kind" = 'QUOTE' OR "status" = 'DRAFT' OR "sale_id" IS NOT NULL),
    CONSTRAINT invoice_total_check CHECK ("total" >= 0 AND "discount" >= 0 AND "tax" >= 0)
);
CREATE UNIQUE INDEX "invoice_token_key" ON "invoice" ("token");
CREATE UNIQUE INDEX "invoice_business_id_number_key" ON "invoice" ("business_id", "number");
CREATE UNIQUE INDEX "invoice_business_id_sale_id_key" ON "invoice" ("business_id", "sale_id");
CREATE INDEX "invoice_business_id_customer_id_idx" ON "invoice" ("business_id", "customer_id");
CREATE INDEX "invoice_business_id_branch_id_idx" ON "invoice" ("business_id", "branch_id");
CREATE INDEX "invoice_business_id_quote_id_idx" ON "invoice" ("business_id", "quote_id");
ALTER TABLE "invoice" ADD CONSTRAINT "invoice_business_id_branch_id_fkey" FOREIGN KEY ("business_id", "branch_id") REFERENCES "branch"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "invoice" ADD CONSTRAINT "invoice_business_id_customer_id_fkey" FOREIGN KEY ("business_id", "customer_id") REFERENCES "customer"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "invoice" ADD CONSTRAINT "invoice_business_id_sale_id_fkey" FOREIGN KEY ("business_id", "sale_id") REFERENCES "sale"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "invoice" ADD CONSTRAINT "invoice_business_id_quote_id_fkey" FOREIGN KEY ("business_id", "quote_id") REFERENCES "invoice"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "invoice" ADD CONSTRAINT "invoice_business_id_created_by_fkey" FOREIGN KEY ("business_id", "created_by") REFERENCES "membership"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "invoice_line" (
    "business_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "invoice_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    -- Null for something that is not in the catalogue, such as delivery.
    "selling_unit_id" UUID,
    "name" VARCHAR(250) NOT NULL,
    "unit" VARCHAR(40) NOT NULL,
    "count" BIGINT NOT NULL,
    "unit_price" BIGINT NOT NULL,
    "discount" BIGINT NOT NULL DEFAULT 0,
    "line_total" BIGINT NOT NULL,

    CONSTRAINT "invoice_line_pkey" PRIMARY KEY ("business_id", "id"),
    CONSTRAINT invoice_line_amounts_check CHECK ("count" > 0 AND "unit_price" >= 0 AND "discount" >= 0 AND "line_total" >= 0)
);
CREATE INDEX "invoice_line_business_id_invoice_id_idx" ON "invoice_line" ("business_id", "invoice_id");
CREATE INDEX "invoice_line_business_id_selling_unit_id_idx" ON "invoice_line" ("business_id", "selling_unit_id");
ALTER TABLE "invoice_line" ADD CONSTRAINT "invoice_line_business_id_invoice_id_fkey" FOREIGN KEY ("business_id", "invoice_id") REFERENCES "invoice"("business_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "invoice_line" ADD CONSTRAINT "invoice_line_business_id_selling_unit_id_fkey" FOREIGN KEY ("business_id", "selling_unit_id") REFERENCES "selling_unit"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Which part of a payment in the credit book went to which invoice.
CREATE TABLE "invoice_payment" (
    "business_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "invoice_id" UUID NOT NULL,
    "credit_entry_id" UUID NOT NULL,
    "amount" BIGINT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "invoice_payment_pkey" PRIMARY KEY ("business_id", "id"),
    CONSTRAINT invoice_payment_amount_check CHECK ("amount" > 0)
);
CREATE UNIQUE INDEX "invoice_payment_business_id_invoice_id_credit_entry_id_key" ON "invoice_payment" ("business_id", "invoice_id", "credit_entry_id");
CREATE INDEX "invoice_payment_business_id_credit_entry_id_idx" ON "invoice_payment" ("business_id", "credit_entry_id");
ALTER TABLE "invoice_payment" ADD CONSTRAINT "invoice_payment_business_id_invoice_id_fkey" FOREIGN KEY ("business_id", "invoice_id") REFERENCES "invoice"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "invoice_payment" ADD CONSTRAINT "invoice_payment_business_id_credit_entry_id_fkey" FOREIGN KEY ("business_id", "credit_entry_id") REFERENCES "credit_entry"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- A payment link made for one invoice pays that one.
ALTER TABLE "credit_repayment" ADD COLUMN "invoice_id" UUID;
ALTER TABLE "credit_repayment" ADD CONSTRAINT "credit_repayment_business_id_invoice_id_fkey" FOREIGN KEY ("business_id", "invoice_id") REFERENCES "invoice"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "credit_repayment_business_id_invoice_id_idx" ON "credit_repayment" ("business_id", "invoice_id");
CREATE INDEX "credit_entry_business_id_sale_id_idx" ON "credit_entry" ("business_id", "sale_id");

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['invoice', 'invoice_line', 'invoice_payment'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY %I ON %I USING (business_id = app_business_id())', t || '_tenant', t);
  END LOOP;
END $$;
GRANT SELECT, INSERT, UPDATE, DELETE ON "invoice" TO omari_app;
GRANT SELECT, INSERT, DELETE ON "invoice_line" TO omari_app;
GRANT SELECT, INSERT ON "invoice_payment" TO omari_app;
GRANT SELECT, INSERT ON "invoice", "invoice_line", "invoice_payment" TO omari_ops;

-- Only a draft is rewritten or thrown away. What a customer was sent keeps
-- its words and its figures; only where it stands moves on.
CREATE FUNCTION invoice_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status = 'DRAFT' THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'an invoice that was sent is not deleted';
  END IF;
  IF (to_jsonb(NEW) - ARRAY['status', 'voided_at', 'void_reason', 'updated_at'])
     IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['status', 'voided_at', 'void_reason', 'updated_at'])
     OR OLD.status = 'VOID' THEN
    RAISE EXCEPTION 'an invoice that was sent does not change';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER invoice_guard BEFORE UPDATE OR DELETE ON "invoice" FOR EACH ROW EXECUTE FUNCTION invoice_guard();
