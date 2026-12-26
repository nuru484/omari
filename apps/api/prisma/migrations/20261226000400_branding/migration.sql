-- A business's own look: its logo, the number customers call and a short
-- line about it, shown on its receipts and its pages.
ALTER TABLE "business" ADD COLUMN "logo_key" VARCHAR(80);
ALTER TABLE "business" ADD COLUMN "contact_phone" VARCHAR(16);
ALTER TABLE "business" ADD COLUMN "tagline" VARCHAR(80);
GRANT UPDATE ("logo_key", "contact_phone", "tagline") ON "business" TO omari_app;
