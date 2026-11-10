-- CreateEnum
CREATE TYPE "MembershipStatus" AS ENUM ('ACTIVE', 'SUSPENDED', 'REMOVED');

-- CreateEnum
CREATE TYPE "BranchStatus" AS ENUM ('OPEN', 'CLOSED');

-- CreateEnum
CREATE TYPE "InvitationStatus" AS ENUM ('PENDING', 'ACCEPTED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "TransferStatus" AS ENUM ('PENDING', 'CONFIRMED', 'CANCELLED');

-- AlterTable
ALTER TABLE "branch" ADD COLUMN     "closed_at" TIMESTAMPTZ(6),
ADD COLUMN     "status" "BranchStatus" NOT NULL DEFAULT 'OPEN';

-- AlterTable
ALTER TABLE "device" ADD COLUMN     "installation_hash" CHAR(64),
ADD COLUMN     "last_seen_at" TIMESTAMPTZ(6),
ADD COLUMN     "name" VARCHAR(60),
ADD COLUMN     "registered_by" UUID;

-- AlterTable
ALTER TABLE "membership" ADD COLUMN     "all_branches" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "name" VARCHAR(80),
ADD COLUMN     "pin_salt" CHAR(32),
ADD COLUMN     "pin_verifier" CHAR(64),
ADD COLUMN     "status" "MembershipStatus" NOT NULL DEFAULT 'ACTIVE',
ADD COLUMN     "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "sale" ADD COLUMN     "created_by" UUID;

-- CreateTable
CREATE TABLE "membership_branch" (
    "business_id" UUID NOT NULL,
    "membership_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,

    CONSTRAINT "membership_branch_pkey" PRIMARY KEY ("business_id","membership_id","branch_id")
);

-- CreateTable
CREATE TABLE "invitation" (
    "business_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "phone" VARCHAR(16) NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "role" "MemberRole" NOT NULL,
    "all_branches" BOOLEAN NOT NULL DEFAULT true,
    "branch_ids" UUID[] DEFAULT ARRAY[]::UUID[],
    "status" "InvitationStatus" NOT NULL DEFAULT 'PENDING',
    "invited_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "decided_at" TIMESTAMPTZ(6),

    CONSTRAINT "invitation_pkey" PRIMARY KEY ("business_id","id")
);

-- CreateTable
CREATE TABLE "ownership_transfer" (
    "business_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "from_membership_id" UUID NOT NULL,
    "to_membership_id" UUID NOT NULL,
    "status" "TransferStatus" NOT NULL DEFAULT 'PENDING',
    "requested_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decided_at" TIMESTAMPTZ(6),

    CONSTRAINT "ownership_transfer_pkey" PRIMARY KEY ("business_id","id")
);

-- CreateTable
CREATE TABLE "device_event" (
    "business_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "device_id" UUID NOT NULL,
    "kind" VARCHAR(20) NOT NULL,
    "actor_id" UUID NOT NULL,
    "at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "device_event_pkey" PRIMARY KEY ("business_id","id")
);

-- CreateIndex
CREATE INDEX "membership_branch_business_id_branch_id_idx" ON "membership_branch"("business_id", "branch_id");

-- CreateIndex
CREATE INDEX "invitation_phone_idx" ON "invitation"("phone");

-- CreateIndex
CREATE INDEX "device_event_business_id_device_id_idx" ON "device_event"("business_id", "device_id");

-- CreateIndex
CREATE INDEX "sale_business_id_created_by_idx" ON "sale"("business_id", "created_by");

-- AddForeignKey
ALTER TABLE "membership_branch" ADD CONSTRAINT "membership_branch_business_id_membership_id_fkey" FOREIGN KEY ("business_id", "membership_id") REFERENCES "membership"("business_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "membership_branch" ADD CONSTRAINT "membership_branch_business_id_branch_id_fkey" FOREIGN KEY ("business_id", "branch_id") REFERENCES "branch"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invitation" ADD CONSTRAINT "invitation_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ownership_transfer" ADD CONSTRAINT "ownership_transfer_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "device_event" ADD CONSTRAINT "device_event_business_id_device_id_fkey" FOREIGN KEY ("business_id", "device_id") REFERENCES "device"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale" ADD CONSTRAINT "sale_business_id_created_by_fkey" FOREIGN KEY ("business_id", "created_by") REFERENCES "membership"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;



-- One pending offer per number in a business, and one open transfer.
CREATE UNIQUE INDEX invitation_one_pending ON "invitation" (business_id, phone)
  WHERE status = 'PENDING';
CREATE UNIQUE INDEX ownership_transfer_one_pending ON "ownership_transfer" (business_id)
  WHERE status = 'PENDING';

-- An install is registered once at a time, across all businesses: its local
-- store holds one business's records.
CREATE UNIQUE INDEX device_installation_live ON "device" (installation_hash)
  WHERE status <> 'REVOKED';

-- Row-level security (design 3.6).
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['membership_branch', 'invitation', 'ownership_transfer',
    'device_event'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY %I ON %I USING (business_id = app_business_id())', t || '_tenant', t);
  END LOOP;
END $$;

-- A person reads the offers made to their own number before they belong to
-- the business that made them. Nothing else is exposed this way.
CREATE POLICY invitation_invitee ON "invitation" FOR SELECT
  USING (phone = (SELECT p.phone FROM "person" p WHERE p.id = app_person_id()));

-- Grants, deny by default. Who a membership or an offer is for, where a
-- phone is registered, and what happened to it are never rewritten.
GRANT UPDATE (role, status, name, all_branches, pin_salt, pin_verifier, version, updated_at)
  ON "membership" TO omari_app;
GRANT SELECT, INSERT, DELETE ON "membership_branch" TO omari_app;
GRANT SELECT, INSERT ON "invitation", "ownership_transfer", "device_event" TO omari_app;
GRANT UPDATE (status, decided_at) ON "invitation", "ownership_transfer" TO omari_app;
GRANT INSERT ON "device" TO omari_app;
GRANT UPDATE (status, name, last_seen_at) ON "device" TO omari_app;
GRANT UPDATE (status, closed_at) ON "branch" TO omari_app;

-- Operator paths: reading a business's staff and phones, and confirming a
-- change of owner.
GRANT SELECT ON "membership_branch", "invitation", "device_event" TO omari_ops;
GRANT SELECT, UPDATE ON "ownership_transfer" TO omari_ops;
GRANT UPDATE (role, version, updated_at) ON "membership" TO omari_ops;
