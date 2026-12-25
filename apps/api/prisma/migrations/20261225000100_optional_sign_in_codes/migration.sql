-- A code to sign in from a new browser is a person's own choice, off until
-- they turn it on (design 6.2, as changed on 25 Dec 2026).
ALTER TABLE "person" ADD COLUMN "code_on_new_browser" BOOLEAN NOT NULL DEFAULT false;
GRANT UPDATE ("code_on_new_browser") ON "person" TO omari_app;
