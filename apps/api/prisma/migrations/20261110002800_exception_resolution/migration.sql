-- An exception is closed by saying how it was put right: a payout that
-- arrived after all closes its own, and people close the rest (design 7.15).
-- What was found, and when, is never rewritten.
GRANT UPDATE ("status", "resolution", "resolved_by", "resolved_at", "note") ON "payment_exception" TO omari_app;
