-- Statements a business makes of its records, for a lender. Each is written
-- once: the number printed on it confirms these figures and no others.
CREATE TABLE "business_statement" (
    "business_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "number" VARCHAR(12) NOT NULL,
    "from_day" DATE NOT NULL,
    "to_day" DATE NOT NULL,
    -- None is the whole business.
    "branch_ids" UUID[],
    "covers" VARCHAR(500),
    "name" VARCHAR(120) NOT NULL,
    "verified" BOOLEAN NOT NULL,
    "summary" JSONB NOT NULL,
    "issued_at" TIMESTAMPTZ(6) NOT NULL,
    "issued_by" UUID NOT NULL,

    CONSTRAINT "business_statement_pkey" PRIMARY KEY ("business_id", "id"),
    CONSTRAINT business_statement_days_check CHECK ("from_day" <= "to_day")
);
CREATE UNIQUE INDEX "business_statement_number_key" ON "business_statement" ("number");
CREATE INDEX "business_statement_business_id_issued_at_idx" ON "business_statement" ("business_id", "issued_at");
CREATE INDEX "business_statement_business_id_issued_by_idx" ON "business_statement" ("business_id", "issued_by");
ALTER TABLE "business_statement" ADD CONSTRAINT "business_statement_business_id_issued_by_fkey" FOREIGN KEY ("business_id", "issued_by") REFERENCES "membership"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "business_statement" ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
CREATE POLICY business_statement_tenant ON "business_statement" USING (business_id = app_business_id());
-- Nobody may change or remove one.
GRANT SELECT, INSERT ON "business_statement" TO omari_app;
GRANT SELECT ON "business_statement" TO omari_ops;
