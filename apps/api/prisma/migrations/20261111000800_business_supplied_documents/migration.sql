-- CreateTable
CREATE TABLE "business_supplied_document" (
    "business_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "title" VARCHAR(120) NOT NULL,
    "content_type" VARCHAR(40) NOT NULL,
    "size" INTEGER NOT NULL,
    "sha256" CHAR(64) NOT NULL,
    "storage_key" VARCHAR(200) NOT NULL,
    "uploaded_by" UUID NOT NULL,
    "uploaded_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "removed_at" TIMESTAMPTZ(6),

    CONSTRAINT "business_supplied_document_pkey" PRIMARY KEY ("business_id","id")
);

-- CreateIndex
CREATE INDEX "business_supplied_document_business_id_uploaded_at_idx" ON "business_supplied_document"("business_id", "uploaded_at");


ALTER TABLE "business_supplied_document" ADD CONSTRAINT business_supplied_document_size
  CHECK ("size" > 0);

ALTER TABLE "business_supplied_document" ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
CREATE POLICY business_supplied_document_tenant ON "business_supplied_document"
  USING (business_id = app_business_id());

-- A document is put up once and may be taken down: nothing else of it changes.
GRANT SELECT, INSERT ON "business_supplied_document" TO omari_app;
GRANT UPDATE ("removed_at") ON "business_supplied_document" TO omari_app;
GRANT SELECT ON "business_supplied_document" TO omari_ops;
