-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "ActorType" AS ENUM ('PERSON', 'OPERATOR', 'SYSTEM');

-- CreateEnum
CREATE TYPE "Realm" AS ENUM ('APP', 'WEB', 'CONSOLE', 'SYSTEM');

-- CreateTable
CREATE TABLE "outbox_event" (
    "id" UUID NOT NULL,
    "business_id" UUID,
    "type" VARCHAR(120) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "aggregate_type" VARCHAR(80) NOT NULL,
    "aggregate_id" VARCHAR(80) NOT NULL,
    "payload" JSONB NOT NULL,
    "occurred_at" TIMESTAMPTZ(6) NOT NULL,
    "dispatched_at" TIMESTAMPTZ(6),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "last_error" TEXT,
    "next_attempt_at" TIMESTAMPTZ(6),

    CONSTRAINT "outbox_event_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_event" (
    "id" UUID NOT NULL,
    "business_id" UUID,
    "actor_type" "ActorType" NOT NULL,
    "actor_id" UUID,
    "realm" "Realm" NOT NULL,
    "action" VARCHAR(120) NOT NULL,
    "resource_type" VARCHAR(80) NOT NULL,
    "resource_id" VARCHAR(80),
    "before" JSONB,
    "after" JSONB,
    "reason" TEXT,
    "request_id" VARCHAR(80),
    "device_id" UUID,
    "ip" INET,
    "occurred_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_event_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "idempotency_record" (
    "scope" VARCHAR(80) NOT NULL,
    "key" VARCHAR(120) NOT NULL,
    "fingerprint" CHAR(64) NOT NULL,
    "status_code" INTEGER,
    "response_body" JSONB,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "idempotency_record_pkey" PRIMARY KEY ("scope","key")
);

-- CreateIndex
CREATE INDEX "outbox_event_dispatched_at_occurred_at_idx" ON "outbox_event"("dispatched_at", "occurred_at");

-- CreateIndex
CREATE INDEX "audit_event_business_id_occurred_at_idx" ON "audit_event"("business_id", "occurred_at");

-- CreateIndex
CREATE INDEX "idempotency_record_expires_at_idx" ON "idempotency_record"("expires_at");


-- The business a transaction serves, set by withTenant through
-- set_config('app.business_id', ..., true). Null outside one.
CREATE FUNCTION app_business_id() RETURNS uuid
  LANGUAGE sql STABLE
  AS $$ SELECT NULLIF(current_setting('app.business_id', true), '')::uuid $$;

-- Row-level security. A platform row (no business) can be written by any
-- transaction but read only by omari_ops, which bypasses these policies.
ALTER TABLE "outbox_event" ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
CREATE POLICY outbox_event_insert ON "outbox_event" FOR INSERT
  WITH CHECK (business_id IS NULL OR business_id = app_business_id());

ALTER TABLE "audit_event" ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
CREATE POLICY audit_event_read ON "audit_event" FOR SELECT
  USING (business_id = app_business_id());
CREATE POLICY audit_event_insert ON "audit_event" FOR INSERT
  WITH CHECK (business_id IS NULL OR business_id = app_business_id());

-- Grants, deny by default: each table names what each role may do.
GRANT INSERT ON "outbox_event" TO omari_app;
GRANT SELECT, INSERT, UPDATE ON "outbox_event" TO omari_ops;
GRANT SELECT, INSERT ON "audit_event" TO omari_app, omari_ops;
GRANT SELECT, INSERT, UPDATE, DELETE ON "idempotency_record" TO omari_app;
