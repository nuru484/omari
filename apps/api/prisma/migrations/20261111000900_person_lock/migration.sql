-- AlterTable
ALTER TABLE "person" ADD COLUMN     "locked_at" TIMESTAMPTZ(6),
ADD COLUMN     "locked_by" UUID,
ADD COLUMN     "locked_reason" VARCHAR(500);


-- Locked by someone, for a reason: all three or none.
ALTER TABLE "person" ADD CONSTRAINT person_lock
  CHECK (("locked_at" IS NULL) = ("locked_reason" IS NULL) AND ("locked_at" IS NULL) = ("locked_by" IS NULL));

-- Only an operator locks a person and lifts it, and ends their sessions when
-- they do. The merchant API reads the lock and can never set it.
GRANT UPDATE ("locked_at", "locked_reason", "locked_by") ON "person" TO omari_ops;
GRANT SELECT ON "device_session", "web_session" TO omari_ops;
GRANT UPDATE ("revoked_at", "revoked_reason") ON "device_session" TO omari_ops;
GRANT UPDATE ("revoked_at", "revoked_reason") ON "web_session" TO omari_ops;
