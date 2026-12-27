-- What the retention schedule drops (design Appendix B), by the nightly
-- `retention` job as the platform role: USSD sessions whole, the words of
-- texts but never their rows, and what providers sent once it is years old.
GRANT DELETE ON "ussd_session" TO omari_ops;
GRANT UPDATE ("body") ON "sms_message", "campaign", "campaign_recipient" TO omari_ops;
GRANT DELETE ON "provider_event" TO omari_ops;

-- What a provider sent is the proof of a payment, and tax law asks for six
-- years of it: whatever a setting or a mistake says, nobody deletes it sooner.
CREATE FUNCTION provider_event_kept() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.received_at > now() - interval '6 years' THEN
    RAISE EXCEPTION 'a provider event is kept for at least six years'
      USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN OLD;
END $$;
CREATE TRIGGER provider_event_kept BEFORE DELETE ON "provider_event"
  FOR EACH ROW EXECUTE FUNCTION provider_event_kept();
