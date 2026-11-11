-- CreateEnum
CREATE TYPE "BankScope" AS ENUM ('SALES', 'SALES_AND_STOCK');

-- CreateEnum
CREATE TYPE "BankReadKind" AS ENUM ('VIEW', 'EXPORT');

-- CreateTable
CREATE TABLE "data_authorization" (
    "business_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "bank_id" UUID NOT NULL,
    "scope" "BankScope" NOT NULL,
    "history_months" INTEGER NOT NULL,
    "granted_by" UUID NOT NULL,
    "granted_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "revoked_at" TIMESTAMPTZ(6),
    "revoked_by" UUID,

    CONSTRAINT "data_authorization_pkey" PRIMARY KEY ("business_id","id")
);

-- CreateTable
CREATE TABLE "report_access_log" (
    "business_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "authorization_id" UUID NOT NULL,
    "bank_user_id" UUID NOT NULL,
    "reader_name" VARCHAR(80) NOT NULL,
    "kind" "BankReadKind" NOT NULL,
    "what" VARCHAR(40) NOT NULL,
    "reference" VARCHAR(60),
    "ip" INET,
    "at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "report_access_log_pkey" PRIMARY KEY ("business_id","id")
);

-- CreateIndex
CREATE INDEX "data_authorization_bank_id_expires_at_idx" ON "data_authorization"("bank_id", "expires_at");

-- CreateIndex
CREATE INDEX "report_access_log_business_id_at_idx" ON "report_access_log"("business_id", "at");

-- AddForeignKey
ALTER TABLE "data_authorization" ADD CONSTRAINT "data_authorization_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "data_authorization" ADD CONSTRAINT "data_authorization_bank_id_fkey" FOREIGN KEY ("bank_id") REFERENCES "bank"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "report_access_log" ADD CONSTRAINT "report_access_log_business_id_authorization_id_fkey" FOREIGN KEY ("business_id", "authorization_id") REFERENCES "data_authorization"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "report_access_log" ADD CONSTRAINT "report_access_log_bank_user_id_fkey" FOREIGN KEY ("bank_user_id") REFERENCES "bank_user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- A period has an end after its start, and a sensible reach back.
ALTER TABLE "data_authorization" ADD CONSTRAINT data_authorization_period
  CHECK ("expires_at" > "granted_at" AND "history_months" BETWEEN 1 AND 60);
-- Ended by someone, at a time: both or neither.
ALTER TABLE "data_authorization" ADD CONSTRAINT data_authorization_revoked
  CHECK (("revoked_at" IS NULL) = ("revoked_by" IS NULL));
-- One authorisation of a bank stands at a time; a new one ends the last.
CREATE UNIQUE INDEX data_authorization_one_standing ON "data_authorization" ("business_id", "bank_id")
  WHERE "revoked_at" IS NULL;

ALTER TABLE "data_authorization" ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
CREATE POLICY data_authorization_tenant ON "data_authorization"
  USING (business_id = app_business_id());
ALTER TABLE "report_access_log" ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
CREATE POLICY report_access_log_tenant ON "report_access_log"
  USING (business_id = app_business_id());

-- An authorisation is made by its business and only ever ended: what it
-- allowed is never rewritten. The bank realm finds which businesses
-- authorise a bank as omari_ops, and reads nothing else that way.
GRANT SELECT, INSERT ON "data_authorization" TO omari_app;
GRANT UPDATE ("revoked_at", "revoked_by") ON "data_authorization" TO omari_app;
GRANT SELECT ON "data_authorization" TO omari_ops;
-- A read is written once, in the transaction of the read, and never changed.
GRANT SELECT, INSERT ON "report_access_log" TO omari_app;
GRANT SELECT ON "report_access_log" TO omari_ops;
