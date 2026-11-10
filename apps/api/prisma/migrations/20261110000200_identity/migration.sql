-- CreateEnum
CREATE TYPE "OtpPurpose" AS ENUM ('SIGN_UP', 'SIGN_IN', 'PASSWORD_RESET', 'STEP_UP');

-- CreateTable
CREATE TABLE "person" (
    "id" UUID NOT NULL,
    "phone" VARCHAR(16) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "person_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "person_credential" (
    "person_id" UUID NOT NULL,
    "password_hash" VARCHAR(200) NOT NULL,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "person_credential_pkey" PRIMARY KEY ("person_id")
);

-- CreateTable
CREATE TABLE "otp_challenge" (
    "id" UUID NOT NULL,
    "phone" VARCHAR(16) NOT NULL,
    "purpose" "OtpPurpose" NOT NULL,
    "code_hash" CHAR(64) NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "consumed_at" TIMESTAMPTZ(6),
    "client_hash" CHAR(64),
    "ip" INET,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "otp_challenge_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "device_session" (
    "id" UUID NOT NULL,
    "person_id" UUID NOT NULL,
    "installation_hash" CHAR(64) NOT NULL,
    "refresh_hash" CHAR(64) NOT NULL,
    "previous_hash" CHAR(64),
    "rotated_at" TIMESTAMPTZ(6),
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "stepped_up_at" TIMESTAMPTZ(6),
    "revoked_at" TIMESTAMPTZ(6),
    "revoked_reason" VARCHAR(40),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "device_session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "web_session" (
    "id" UUID NOT NULL,
    "person_id" UUID NOT NULL,
    "token_hash" CHAR(64) NOT NULL,
    "browser_hash" CHAR(64) NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "stepped_up_at" TIMESTAMPTZ(6),
    "revoked_at" TIMESTAMPTZ(6),
    "revoked_reason" VARCHAR(40),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "web_session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "login_attempt" (
    "id" UUID NOT NULL,
    "phone" VARCHAR(16) NOT NULL,
    "ip" INET,
    "succeeded" BOOLEAN NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "login_attempt_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "person_phone_key" ON "person"("phone");

-- CreateIndex
CREATE INDEX "otp_challenge_phone_created_at_idx" ON "otp_challenge"("phone", "created_at");

-- CreateIndex
CREATE INDEX "otp_challenge_client_hash_created_at_idx" ON "otp_challenge"("client_hash", "created_at");

-- CreateIndex
CREATE INDEX "otp_challenge_ip_created_at_idx" ON "otp_challenge"("ip", "created_at");

-- CreateIndex
CREATE INDEX "device_session_person_id_installation_hash_idx" ON "device_session"("person_id", "installation_hash");

-- CreateIndex
CREATE UNIQUE INDEX "web_session_token_hash_key" ON "web_session"("token_hash");

-- CreateIndex
CREATE INDEX "web_session_person_id_browser_hash_idx" ON "web_session"("person_id", "browser_hash");

-- CreateIndex
CREATE INDEX "login_attempt_phone_created_at_idx" ON "login_attempt"("phone", "created_at");

-- CreateIndex
CREATE INDEX "login_attempt_ip_created_at_idx" ON "login_attempt"("ip", "created_at");

-- AddForeignKey
ALTER TABLE "person_credential" ADD CONSTRAINT "person_credential_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "person"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "device_session" ADD CONSTRAINT "device_session_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "person"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "web_session" ADD CONSTRAINT "web_session_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "person"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- The identity tables are global: a person exists before any business does,
-- so they carry no business_id and no row-level security. Grants, deny by
-- default. A phone number, a challenge's code and a session's owner are
-- never rewritten.
GRANT SELECT, INSERT ON "person" TO omari_app;
GRANT SELECT, INSERT ON "person_credential" TO omari_app;
GRANT UPDATE (password_hash, updated_at) ON "person_credential" TO omari_app;
GRANT SELECT, INSERT, DELETE ON "otp_challenge" TO omari_app;
GRANT UPDATE (attempts, consumed_at) ON "otp_challenge" TO omari_app;
GRANT SELECT, INSERT, DELETE ON "device_session" TO omari_app;
GRANT UPDATE (refresh_hash, previous_hash, rotated_at, expires_at, stepped_up_at, revoked_at, revoked_reason)
  ON "device_session" TO omari_app;
GRANT SELECT, INSERT, DELETE ON "web_session" TO omari_app;
GRANT UPDATE (stepped_up_at, revoked_at, revoked_reason) ON "web_session" TO omari_app;
GRANT SELECT, INSERT, DELETE ON "login_attempt" TO omari_app;
