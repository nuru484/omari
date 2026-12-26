-- Something the people of a business, or of Omari, should know. It is
-- addressed to whoever holds a permission, not to a list of names, so a
-- person sees it as soon as their role does and no longer than it lasts.
CREATE TABLE "notification" (
    "business_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "realm" VARCHAR(8) NOT NULL,
    "kind" VARCHAR(40) NOT NULL,
    "permission" VARCHAR(40) NOT NULL,
    "membership_id" UUID,
    "branch_id" UUID,
    "title" VARCHAR(160) NOT NULL,
    "body" VARCHAR(300) NOT NULL,
    "link" VARCHAR(200),
    "key" VARCHAR(160) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "notification_pkey" PRIMARY KEY ("business_id", "id"),
    CONSTRAINT "notification_realm_check" CHECK ("realm" IN ('BUSINESS', 'CONSOLE'))
);
-- The same thing said twice is said once.
CREATE UNIQUE INDEX "notification_business_id_realm_key_key" ON "notification"("business_id", "realm", "key");
CREATE INDEX "notification_realm_created_at_idx" ON "notification"("realm", "created_at");
CREATE INDEX "notification_expires_at_idx" ON "notification"("expires_at");

-- Who has read it: a member of the business, or an operator.
CREATE TABLE "notification_read" (
    "business_id" UUID NOT NULL,
    "notification_id" UUID NOT NULL,
    "reader_id" UUID NOT NULL,
    "read_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notification_read_pkey" PRIMARY KEY ("business_id", "notification_id", "reader_id")
);
ALTER TABLE "notification_read" ADD CONSTRAINT "notification_read_business_id_notification_id_fkey" FOREIGN KEY ("business_id", "notification_id") REFERENCES "notification"("business_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "notification" ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
CREATE POLICY notification_tenant ON "notification"
  USING (business_id = app_business_id() AND realm = 'BUSINESS');
ALTER TABLE "notification_read" ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
CREATE POLICY notification_read_tenant ON "notification_read"
  USING (business_id = app_business_id());

GRANT SELECT ON "notification" TO omari_app;
GRANT SELECT, INSERT ON "notification_read" TO omari_app;
GRANT SELECT, INSERT, DELETE ON "notification" TO omari_ops;
GRANT SELECT, INSERT, DELETE ON "notification_read" TO omari_ops;
