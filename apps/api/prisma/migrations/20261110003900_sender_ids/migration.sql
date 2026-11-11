-- CreateEnum
CREATE TYPE "SenderIdStatus" AS ENUM ('REQUESTED', 'APPROVED', 'REJECTED', 'RETIRED');

-- CreateTable
CREATE TABLE "sender_id" (
    "business_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "name" VARCHAR(11) NOT NULL,
    "status" "SenderIdStatus" NOT NULL DEFAULT 'REQUESTED',
    "requested_by" UUID NOT NULL,
    "requested_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decided_by" UUID,
    "decided_at" TIMESTAMPTZ(6),
    "reason" VARCHAR(300),

    CONSTRAINT "sender_id_pkey" PRIMARY KEY ("business_id","id")
);

-- CreateIndex
CREATE INDEX "sender_id_status_requested_at_idx" ON "sender_id"("status", "requested_at");

-- AddForeignKey
ALTER TABLE "sender_id" ADD CONSTRAINT "sender_id_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;



ALTER TABLE "sender_id" ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
CREATE POLICY sender_id_tenant ON "sender_id"
  USING (business_id = app_business_id());

-- A business asks and reads; a person at Omari decides.
GRANT SELECT, INSERT ON "sender_id" TO omari_app;
GRANT SELECT ON "sender_id" TO omari_ops;
GRANT UPDATE ("status", "decided_by", "decided_at", "reason") ON "sender_id" TO omari_ops;

ALTER TABLE "sender_id" ADD CONSTRAINT sender_id_name
  CHECK ("name" ~ '^[A-Za-z0-9 ]{3,11}$' AND "name" !~ '^[0-9 ]+$');
-- One name in use, and one waiting, a business.
CREATE UNIQUE INDEX sender_id_one_in_use ON "sender_id" ("business_id")
  WHERE "status" = 'APPROVED';
CREATE UNIQUE INDEX sender_id_one_waiting ON "sender_id" ("business_id")
  WHERE "status" = 'REQUESTED';
