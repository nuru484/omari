-- What Omari tells the businesses. Each business gets it as a notification,
-- made as it is published, so the bells and the strips read one thing.
CREATE TABLE "announcement" (
    "id" UUID NOT NULL,
    "title" VARCHAR(120) NOT NULL,
    "body" VARCHAR(1000) NOT NULL,
    "kind" VARCHAR(12) NOT NULL,
    "plan_id" UUID,
    "ends_at" TIMESTAMPTZ(6),
    "withdrawn_at" TIMESTAMPTZ(6),
    "businesses" INTEGER NOT NULL,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "announcement_pkey" PRIMARY KEY ("id"),
    CONSTRAINT announcement_kind_check CHECK ("kind" IN ('INFO', 'MAINTENANCE', 'INCIDENT'))
);
ALTER TABLE "announcement" ADD CONSTRAINT "announcement_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "plan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "announcement" ADD CONSTRAINT "announcement_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "operator"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
GRANT SELECT, INSERT ON "announcement" TO omari_ops;
GRANT UPDATE ("withdrawn_at") ON "announcement" TO omari_ops;

-- An announcement says more than any other notice.
ALTER TABLE "notification" ALTER COLUMN "body" TYPE VARCHAR(1000);
-- Finds one announcement's notices, to count who read it or take it back.
CREATE INDEX notification_announcement ON "notification" ("key") WHERE "kind" LIKE 'announcement.%';
