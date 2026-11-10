-- CreateTable
CREATE TABLE "customer" (
    "business_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "phone" VARCHAR(16) NOT NULL,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "customer_pkey" PRIMARY KEY ("business_id","id")
);

-- CreateTable
CREATE TABLE "customer_alias" (
    "business_id" UUID NOT NULL,
    "alias_id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "customer_alias_pkey" PRIMARY KEY ("business_id","alias_id")
);

-- CreateIndex
CREATE INDEX "customer_business_id_updated_at_id_idx" ON "customer"("business_id", "updated_at", "id");

-- CreateIndex
CREATE UNIQUE INDEX "customer_business_id_phone_key" ON "customer"("business_id", "phone");

-- CreateIndex
CREATE INDEX "customer_alias_business_id_customer_id_idx" ON "customer_alias"("business_id", "customer_id");

-- AddForeignKey
ALTER TABLE "customer_alias" ADD CONSTRAINT "customer_alias_business_id_customer_id_fkey" FOREIGN KEY ("business_id", "customer_id") REFERENCES "customer"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['customer', 'customer_alias'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY %I ON %I USING (business_id = app_business_id())', t || '_tenant', t);
  END LOOP;
END $$;

-- Grants, deny by default. Customers belong to the business: no role reads
-- them across businesses but the operator role, and that only to help.
GRANT SELECT, INSERT ON "customer", "customer_alias" TO omari_app;
GRANT UPDATE (name, updated_at) ON "customer" TO omari_app;
GRANT SELECT ON "customer", "customer_alias" TO omari_ops;
