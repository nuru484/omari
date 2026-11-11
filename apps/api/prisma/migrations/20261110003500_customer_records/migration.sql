-- AlterTable
ALTER TABLE "customer" ADD COLUMN     "anonymised_at" TIMESTAMPTZ(6);

-- CreateTable
CREATE TABLE "customer_note" (
    "business_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "text" VARCHAR(500) NOT NULL,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "customer_note_pkey" PRIMARY KEY ("business_id","id")
);

-- CreateIndex
CREATE INDEX "customer_note_business_id_customer_id_created_at_idx" ON "customer_note"("business_id", "customer_id", "created_at");

-- AddForeignKey
ALTER TABLE "customer_note" ADD CONSTRAINT "customer_note_business_id_customer_id_fkey" FOREIGN KEY ("business_id", "customer_id") REFERENCES "customer"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;



ALTER TABLE "customer_note" ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
CREATE POLICY customer_note_tenant ON "customer_note"
  USING (business_id = app_business_id());

-- A note is written once. Forgetting a customer removes their notes.
GRANT SELECT, INSERT, DELETE ON "customer_note" TO omari_app;
GRANT SELECT ON "customer_note" TO omari_ops;
ALTER TABLE "customer_note" ADD CONSTRAINT customer_note_text
  CHECK (length(btrim("text")) > 0);

-- A customer's number can be put right, and a customer can be forgotten.
GRANT UPDATE ("phone", "anonymised_at") ON "customer" TO omari_app;
-- A sale that waits for a payment takes the paying customer when it is paid.
GRANT UPDATE ("customer_id") ON "sale" TO omari_app;
