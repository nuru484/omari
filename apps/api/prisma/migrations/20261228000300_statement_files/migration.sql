-- A statement's PDF or Excel file, made by the worker and kept for a day.
CREATE TABLE "statement_file" (
    "business_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "statement_id" UUID NOT NULL,
    "format" VARCHAR(4) NOT NULL,
    "status" VARCHAR(8) NOT NULL DEFAULT 'QUEUED',
    -- Why there is none: a code from the one catalogue.
    "error" VARCHAR(40),
    "size" BIGINT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" TIMESTAMPTZ(6),

    CONSTRAINT "statement_file_pkey" PRIMARY KEY ("business_id", "id"),
    CONSTRAINT statement_file_format_check CHECK ("format" IN ('PDF', 'XLSX')),
    CONSTRAINT statement_file_status_check CHECK ("status" IN ('QUEUED', 'READY', 'FAILED')),
    CONSTRAINT statement_file_ready_check CHECK (("status" = 'READY') = ("size" IS NOT NULL))
);
CREATE INDEX "statement_file_business_id_statement_id_idx" ON "statement_file" ("business_id", "statement_id");
CREATE INDEX "statement_file_created_at_idx" ON "statement_file" ("created_at");
-- However often it is asked for, one is being made or is ready.
CREATE UNIQUE INDEX statement_file_live ON "statement_file" ("business_id", "statement_id", "format") WHERE "status" <> 'FAILED';
ALTER TABLE "statement_file" ADD CONSTRAINT "statement_file_business_id_statement_id_fkey" FOREIGN KEY ("business_id", "statement_id") REFERENCES "business_statement"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "statement_file" ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
CREATE POLICY statement_file_tenant ON "statement_file" USING (business_id = app_business_id());
GRANT SELECT, INSERT, UPDATE ON "statement_file" TO omari_app;
GRANT SELECT, DELETE ON "statement_file" TO omari_ops;
