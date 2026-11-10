-- CreateEnum
CREATE TYPE "OperatorStatus" AS ENUM ('INVITED', 'ACTIVE', 'DEACTIVATED');

-- CreateTable
CREATE TABLE "operator_role" (
    "id" UUID NOT NULL,
    "name" VARCHAR(60) NOT NULL,
    "permissions" TEXT[],
    "system" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "operator_role_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "operator" (
    "id" UUID NOT NULL,
    "email" VARCHAR(254) NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "status" "OperatorStatus" NOT NULL DEFAULT 'INVITED',
    "role_id" UUID NOT NULL,
    "password_hash" VARCHAR(200),
    "setup_hash" CHAR(64),
    "setup_expires_at" TIMESTAMPTZ(6),
    "totp_secret_enc" VARCHAR(200),
    "totp_confirmed_at" TIMESTAMPTZ(6),
    "totp_last_step" BIGINT,
    "recovery_hashes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "failed_sign_ins" INTEGER NOT NULL DEFAULT 0,
    "locked_until" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "operator_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "operator_session" (
    "id" UUID NOT NULL,
    "operator_id" UUID NOT NULL,
    "token_hash" CHAR(64) NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "revoked_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "operator_session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "platform_setting" (
    "key" VARCHAR(80) NOT NULL,
    "value" JSONB NOT NULL,
    "updated_by" UUID,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "platform_setting_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE UNIQUE INDEX "operator_role_name_key" ON "operator_role"("name");

-- CreateIndex
CREATE UNIQUE INDEX "operator_email_key" ON "operator"("email");

-- CreateIndex
CREATE UNIQUE INDEX "operator_setup_hash_key" ON "operator"("setup_hash");

-- CreateIndex
CREATE INDEX "operator_role_id_idx" ON "operator"("role_id");

-- CreateIndex
CREATE UNIQUE INDEX "operator_session_token_hash_key" ON "operator_session"("token_hash");

-- CreateIndex
CREATE INDEX "operator_session_operator_id_idx" ON "operator_session"("operator_id");

-- AddForeignKey
ALTER TABLE "operator" ADD CONSTRAINT "operator_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "operator_role"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "operator_session" ADD CONSTRAINT "operator_session_operator_id_fkey" FOREIGN KEY ("operator_id") REFERENCES "operator"("id") ON DELETE CASCADE ON UPDATE CASCADE;



-- The console's tables belong to the operator role alone: the merchant API
-- and worker, as omari_app, cannot read an operator, a role or a session.
-- Settings are the exception: the merchant API reads them, and only
-- operators write them.
GRANT SELECT, INSERT, UPDATE, DELETE ON "operator_role" TO omari_ops;
GRANT SELECT, INSERT, UPDATE ON "operator" TO omari_ops;
GRANT SELECT, INSERT, UPDATE, DELETE ON "operator_session" TO omari_ops;
GRANT SELECT, INSERT, UPDATE ON "platform_setting" TO omari_ops;
GRANT SELECT ON "platform_setting" TO omari_app;

-- The roles the console starts with (design 2.1). Administrator is built in
-- and holds every permission, present and future; the others are ordinary
-- rows an administrator may change, rename or remove.
INSERT INTO "operator_role" (id, name, permissions, system) VALUES
  ('01900000-0000-7000-8000-000000000001', 'Administrator', ARRAY[]::text[], true),
  ('01900000-0000-7000-8000-000000000002', 'Verification',
    ARRAY['verification.review', 'wallet.review', 'merchant.read'], false),
  ('01900000-0000-7000-8000-000000000003', 'Finance',
    ARRAY['payment.resolve', 'refund.initiate', 'merchant.read', 'audit.read'], false),
  ('01900000-0000-7000-8000-000000000004', 'Support',
    ARRAY['merchant.read'], false);
