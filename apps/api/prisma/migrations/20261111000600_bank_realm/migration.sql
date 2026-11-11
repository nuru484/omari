-- A bank's person is a kind of actor of their own, in a realm of their own.
ALTER TYPE "ActorType" ADD VALUE 'BANK_USER';
ALTER TYPE "Realm" ADD VALUE 'BANK';

-- CreateEnum
CREATE TYPE "BankUserStatus" AS ENUM ('INVITED', 'ACTIVE', 'DEACTIVATED');

-- CreateTable
CREATE TABLE "bank" (
    "id" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "bank_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bank_user" (
    "id" UUID NOT NULL,
    "bank_id" UUID NOT NULL,
    "email" VARCHAR(254) NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "status" "BankUserStatus" NOT NULL DEFAULT 'INVITED',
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

    CONSTRAINT "bank_user_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bank_session" (
    "id" UUID NOT NULL,
    "bank_user_id" UUID NOT NULL,
    "token_hash" CHAR(64) NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "revoked_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "bank_session_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "bank_name_key" ON "bank"("name");

-- CreateIndex
CREATE UNIQUE INDEX "bank_user_email_key" ON "bank_user"("email");

-- CreateIndex
CREATE UNIQUE INDEX "bank_user_setup_hash_key" ON "bank_user"("setup_hash");

-- CreateIndex
CREATE INDEX "bank_user_bank_id_idx" ON "bank_user"("bank_id");

-- CreateIndex
CREATE UNIQUE INDEX "bank_session_token_hash_key" ON "bank_session"("token_hash");

-- CreateIndex
CREATE INDEX "bank_session_bank_user_id_idx" ON "bank_session"("bank_user_id");

-- AddForeignKey
ALTER TABLE "bank_user" ADD CONSTRAINT "bank_user_bank_id_fkey" FOREIGN KEY ("bank_id") REFERENCES "bank"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bank_session" ADD CONSTRAINT "bank_session_bank_user_id_fkey" FOREIGN KEY ("bank_user_id") REFERENCES "bank_user"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- A bank's people are their own realm (design 6.2, 7.28). Their accounts
-- and sessions belong to the operator role, as operators' do: the merchant
-- API, as omari_app, cannot read a bank user or a session. It reads the
-- banks themselves, so an owner can choose one to authorise.
GRANT SELECT, INSERT, UPDATE ON "bank" TO omari_ops;
GRANT SELECT ON "bank" TO omari_app;
GRANT SELECT, INSERT, UPDATE ON "bank_user" TO omari_ops;
GRANT SELECT, INSERT, UPDATE, DELETE ON "bank_session" TO omari_ops;
