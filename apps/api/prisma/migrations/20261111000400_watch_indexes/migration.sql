-- The watch (design 13.2) counts payments begun in the last minutes and
-- hours across every business, and the events nobody signed in the last hour.
CREATE INDEX "payment_attempt_initiated_at_idx" ON "payment_attempt"("initiated_at");

-- Unsigned events are few among the signed ones: only they are indexed.
CREATE INDEX provider_event_unsigned_recent ON "provider_event" ("received_at")
  WHERE NOT "signature_valid";
