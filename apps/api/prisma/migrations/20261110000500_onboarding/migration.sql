-- CreateEnum
CREATE TYPE "BusinessCategory" AS ENUM ('RETAIL', 'PHARMACY', 'MARKET', 'FOOD', 'OTHER');

-- CreateEnum
CREATE TYPE "BusinessRegistration" AS ENUM ('REGISTERED', 'INFORMAL');

-- CreateEnum
CREATE TYPE "MemberRole" AS ENUM ('OWNER', 'MANAGER', 'CASHIER', 'STOCK_KEEPER');

-- CreateEnum
CREATE TYPE "DocumentKind" AS ENUM ('GHANA_CARD_FRONT', 'GHANA_CARD_BACK', 'SELFIE', 'CERTIFICATE', 'TRADING_PLACE');


-- AlterTable
ALTER TABLE "branch" ADD COLUMN     "digital_address" VARCHAR(16),
ADD COLUMN     "location" VARCHAR(200);

-- AlterTable
ALTER TABLE "business" ADD COLUMN     "category" "BusinessCategory" NOT NULL DEFAULT 'OTHER',
ADD COLUMN     "registration" "BusinessRegistration" NOT NULL DEFAULT 'INFORMAL',
ADD COLUMN     "tin" VARCHAR(20),
ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1;

-- CreateTable
CREATE TABLE "membership" (
    "business_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "person_id" UUID NOT NULL,
    "role" "MemberRole" NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "membership_pkey" PRIMARY KEY ("business_id","id")
);

-- CreateTable
CREATE TABLE "verification_case" (
    "business_id" UUID NOT NULL,
    "ghana_card_enc" VARCHAR(200),
    "wallet_msisdn" VARCHAR(16),
    "wallet_network" "PayerNetwork",
    "wallet_verified_at" TIMESTAMPTZ(6),
    "terms_version" VARCHAR(20),
    "terms_accepted_at" TIMESTAMPTZ(6),
    "submissions" INTEGER NOT NULL DEFAULT 0,
    "submitted_at" TIMESTAMPTZ(6),
    "decided_at" TIMESTAMPTZ(6),
    "review_note" VARCHAR(500),
    "reopened_steps" TEXT[] DEFAULT ARRAY[]::TEXT[],

    CONSTRAINT "verification_case_pkey" PRIMARY KEY ("business_id")
);

-- CreateTable
CREATE TABLE "verification_document" (
    "business_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "kind" "DocumentKind" NOT NULL,
    "storage_key" VARCHAR(120) NOT NULL,
    "content_type" VARCHAR(40) NOT NULL,
    "size" INTEGER NOT NULL,
    "sha256" CHAR(64) NOT NULL,
    "uploaded_by" UUID NOT NULL,
    "uploaded_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "replaced_at" TIMESTAMPTZ(6),

    CONSTRAINT "verification_document_pkey" PRIMARY KEY ("business_id","id")
);

-- CreateTable
CREATE TABLE "verification_check" (
    "business_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "kind" VARCHAR(40) NOT NULL,
    "passed" BOOLEAN NOT NULL,
    "detail" VARCHAR(200),
    "checked_by" UUID,
    "checked_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "verification_check_pkey" PRIMARY KEY ("business_id","id")
);

-- CreateTable
CREATE TABLE "business_settings" (
    "business_id" UUID NOT NULL,
    "offline_window_days" INTEGER NOT NULL DEFAULT 7,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "business_settings_pkey" PRIMARY KEY ("business_id")
);

-- CreateIndex
CREATE INDEX "membership_person_id_idx" ON "membership"("person_id");

-- CreateIndex
CREATE UNIQUE INDEX "membership_business_id_person_id_key" ON "membership"("business_id", "person_id");

-- CreateIndex
CREATE INDEX "verification_document_business_id_kind_idx" ON "verification_document"("business_id", "kind");

-- AddForeignKey
ALTER TABLE "membership" ADD CONSTRAINT "membership_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "membership" ADD CONSTRAINT "membership_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "person"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "verification_case" ADD CONSTRAINT "verification_case_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "verification_document" ADD CONSTRAINT "verification_document_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "verification_case"("business_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "verification_check" ADD CONSTRAINT "verification_check_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "verification_case"("business_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "business_settings" ADD CONSTRAINT "business_settings_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;



-- A business always has exactly one owner (design 7.3).
CREATE UNIQUE INDEX membership_one_owner ON "membership" (business_id) WHERE role = 'OWNER';

-- The person a transaction acts for, set beside app.business_id. Null
-- outside one.
CREATE FUNCTION app_person_id() RETURNS uuid
  LANGUAGE sql STABLE
  AS $$ SELECT NULLIF(current_setting('app.person_id', true), '')::uuid $$;

-- Design 4.6: a business makes only these moves, whoever asks.
CREATE FUNCTION business_status_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status = OLD.status THEN
    RETURN NEW;
  END IF;
  IF NOT (
    (OLD.status = 'DRAFT' AND NEW.status = 'SUBMITTED')
    OR (OLD.status = 'SUBMITTED' AND NEW.status = 'IN_REVIEW')
    OR (OLD.status = 'IN_REVIEW' AND NEW.status IN ('APPROVED', 'NEEDS_INFO', 'REJECTED'))
    OR (OLD.status = 'NEEDS_INFO' AND NEW.status = 'SUBMITTED')
    OR (OLD.status = 'APPROVED' AND NEW.status IN ('SUSPENDED', 'CLOSED'))
    OR (OLD.status = 'SUSPENDED' AND NEW.status = 'APPROVED')
  ) THEN
    RAISE EXCEPTION 'business % is % and cannot become %', OLD.id, OLD.status, NEW.status
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER business_status_guard BEFORE UPDATE OF status ON "business"
  FOR EACH ROW EXECUTE FUNCTION business_status_guard();

-- Row-level security (design 3.6).
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['membership', 'verification_case', 'verification_document',
    'verification_check', 'business_settings'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY %I ON %I USING (business_id = app_business_id())', t || '_tenant', t);
  END LOOP;
END $$;

-- A person reads their own memberships, and the businesses they belong to,
-- before any one business is chosen. Nothing else is exposed this way.
CREATE POLICY membership_self ON "membership" FOR SELECT
  USING (person_id = app_person_id());
CREATE POLICY business_member ON "business" FOR SELECT
  USING (EXISTS (
    SELECT 1 FROM "membership" m
    WHERE m.business_id = "business".id AND m.person_id = app_person_id()));

-- Grants, deny by default. A merchant code, a membership's person and an
-- uploaded file's facts are never rewritten; checks are append-only.
GRANT INSERT ON "business", "branch" TO omari_app;
GRANT UPDATE (name, category, registration, tin, status, version) ON "business" TO omari_app;
GRANT UPDATE (name, location, digital_address) ON "branch" TO omari_app;
GRANT SELECT, INSERT ON "membership", "verification_check" TO omari_app;
GRANT SELECT, INSERT, UPDATE ON "verification_case", "business_settings" TO omari_app;
GRANT SELECT, INSERT ON "verification_document" TO omari_app;
GRANT UPDATE (replaced_at) ON "verification_document" TO omari_app;

-- Operator paths: reviewing an application and deciding it.
GRANT SELECT, INSERT ON "membership", "verification_check" TO omari_ops;
GRANT SELECT, INSERT, UPDATE ON "verification_case", "business_settings" TO omari_ops;
GRANT SELECT ON "verification_document", "person" TO omari_ops;
