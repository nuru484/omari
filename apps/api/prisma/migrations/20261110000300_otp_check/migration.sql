-- A code checked on its own screen stays good while the person chooses a
-- password: the check extends its life, so omari_app may move expires_at.
GRANT UPDATE (expires_at) ON "otp_challenge" TO omari_app;
