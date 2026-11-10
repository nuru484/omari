-- CreateEnum
CREATE TYPE "LegalKind" AS ENUM ('TERMS', 'PRIVACY');

-- DropIndex
DROP INDEX "person_phone_key";

-- AlterTable
ALTER TABLE "person" ADD COLUMN     "deleted_at" TIMESTAMPTZ(6);

-- CreateTable
CREATE TABLE "legal_document" (
    "id" UUID NOT NULL,
    "kind" "LegalKind" NOT NULL,
    "version" VARCHAR(20) NOT NULL,
    "body" TEXT NOT NULL,
    "published_by" UUID,
    "published_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "legal_document_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "legal_document_kind_published_at_idx" ON "legal_document"("kind", "published_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "legal_document_kind_version_key" ON "legal_document"("kind", "version");

-- One live account per number. A deleted account keeps its number on the
-- records it left behind, and the number is free to sign up again.
CREATE UNIQUE INDEX "person_phone_live_key" ON "person"("phone") WHERE "deleted_at" IS NULL;

-- Deleting an account marks the person and removes their password.
GRANT UPDATE (deleted_at) ON "person" TO omari_app;
GRANT DELETE ON "person_credential" TO omari_app;

-- The legal texts are public reading. Only the console publishes, and a
-- published version is never changed or removed.
GRANT SELECT ON "legal_document" TO omari_app;
GRANT SELECT, INSERT ON "legal_document" TO omari_ops;

-- Design 4.6, widened: an application can be withdrawn by closing the
-- business before any decision. A rejected, suspended or closed business
-- still cannot be closed by its owner.
CREATE OR REPLACE FUNCTION business_status_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status = OLD.status THEN
    RETURN NEW;
  END IF;
  IF NOT (
    (OLD.status = 'DRAFT' AND NEW.status IN ('SUBMITTED', 'CLOSED'))
    OR (OLD.status = 'SUBMITTED' AND NEW.status IN ('IN_REVIEW', 'CLOSED'))
    OR (OLD.status = 'IN_REVIEW' AND NEW.status IN ('APPROVED', 'NEEDS_INFO', 'REJECTED', 'CLOSED'))
    OR (OLD.status = 'NEEDS_INFO' AND NEW.status IN ('SUBMITTED', 'CLOSED'))
    OR (OLD.status = 'APPROVED' AND NEW.status IN ('SUSPENDED', 'CLOSED'))
    OR (OLD.status = 'SUSPENDED' AND NEW.status = 'APPROVED')
  ) THEN
    RAISE EXCEPTION 'business % is % and cannot become %', OLD.id, OLD.status, NEW.status
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
