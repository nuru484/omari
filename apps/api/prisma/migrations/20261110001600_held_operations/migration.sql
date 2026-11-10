-- Operations the server could not simply apply (design 7.10). A held or
-- rejected one keeps what the phone sent, so a person can see it and a
-- held one can be applied exactly as it was sent once a manager accepts.

-- AlterTable
ALTER TABLE "sync_op" ADD COLUMN     "membership_id" UUID,
ADD COLUMN     "occurred_at" TIMESTAMPTZ(6),
ADD COLUMN     "payload" JSONB,
ADD COLUMN     "review_note" VARCHAR(300),
ADD COLUMN     "reviewed_at" TIMESTAMPTZ(6),
ADD COLUMN     "reviewed_by" UUID,
ADD COLUMN     "schema_version" INTEGER;

-- AddForeignKey
ALTER TABLE "sync_op" ADD CONSTRAINT "sync_op_business_id_membership_id_fkey" FOREIGN KEY ("business_id", "membership_id") REFERENCES "membership"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sync_op" ADD CONSTRAINT "sync_op_business_id_reviewed_by_fkey" FOREIGN KEY ("business_id", "reviewed_by") REFERENCES "membership"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- What waits for a person, newest first.
CREATE INDEX "sync_op_attention" ON "sync_op" ("business_id", "op_id" DESC)
  WHERE "status" IN ('HELD', 'REJECTED') AND "reviewed_at" IS NULL;

-- The application may record a decision, and nothing else about an
-- operation: what the phone sent is never rewritten.
GRANT UPDATE ("status", "code", "reviewed_by", "reviewed_at", "review_note")
  ON "sync_op" TO omari_app;

-- Only a held operation is decided. One that was applied stays applied,
-- and a rejected one stays rejected: it can only be marked as seen.
CREATE FUNCTION sync_op_review_guard() RETURNS trigger AS $$
BEGIN
  IF OLD.status IN ('APPLIED', 'DUPLICATE') THEN
    RAISE EXCEPTION 'an applied operation cannot be changed';
  END IF;
  IF OLD.status = 'REJECTED' AND NEW.status <> 'REJECTED' THEN
    RAISE EXCEPTION 'a rejected operation stays rejected';
  END IF;
  IF OLD.reviewed_at IS NOT NULL THEN
    RAISE EXCEPTION 'this operation was already decided';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER sync_op_review_guard BEFORE UPDATE ON "sync_op"
  FOR EACH ROW EXECUTE FUNCTION sync_op_review_guard();
