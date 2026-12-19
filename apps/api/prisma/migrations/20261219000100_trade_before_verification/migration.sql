-- A business trades from sign-up and is verified afterwards (design 7.2, D13
-- as changed on 19 Dec 2026). Each carries the day its verification details
-- fall due; one that has sent none by then stops until it does.
ALTER TABLE "business" ADD COLUMN "verification_due_at" TIMESTAMPTZ(6);
-- The owner of the table fills every business's row, which the forced
-- policy would otherwise hide from it.
ALTER TABLE "business" NO FORCE ROW LEVEL SECURITY;
UPDATE "business" SET "verification_due_at" = "created_at" + INTERVAL '3 days';
ALTER TABLE "business" FORCE ROW LEVEL SECURITY;
ALTER TABLE "business" ALTER COLUMN "verification_due_at" SET NOT NULL;

-- Design 4.6, widened: Omari can stop an unverified business at any point
-- before a decision, which is a rejection.
CREATE OR REPLACE FUNCTION business_status_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status = OLD.status THEN
    RETURN NEW;
  END IF;
  IF NOT (
    (OLD.status = 'DRAFT' AND NEW.status IN ('SUBMITTED', 'REJECTED', 'CLOSED'))
    OR (OLD.status = 'SUBMITTED' AND NEW.status IN ('IN_REVIEW', 'REJECTED', 'CLOSED'))
    OR (OLD.status = 'IN_REVIEW' AND NEW.status IN ('APPROVED', 'NEEDS_INFO', 'REJECTED', 'CLOSED'))
    OR (OLD.status = 'NEEDS_INFO' AND NEW.status IN ('SUBMITTED', 'REJECTED', 'CLOSED'))
    OR (OLD.status = 'APPROVED' AND NEW.status IN ('SUSPENDED', 'CLOSED'))
    OR (OLD.status = 'SUSPENDED' AND NEW.status = 'APPROVED')
  ) THEN
    RAISE EXCEPTION 'business % is % and cannot become %', OLD.id, OLD.status, NEW.status
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
