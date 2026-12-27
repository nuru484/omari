-- Whether the business makes things to order, and so is shown recipes. Most
-- shops only resell. Off hides the pages: nothing is deleted.
ALTER TABLE "business" ADD COLUMN "made_to_order" BOOLEAN NOT NULL DEFAULT false;
GRANT UPDATE ("made_to_order") ON "business" TO omari_app;

-- Who already has something made to order keeps it. Row-level security binds
-- the tables' owner too, so it is lifted for the read and put back.
ALTER TABLE "business" NO FORCE ROW LEVEL SECURITY;
ALTER TABLE "product" NO FORCE ROW LEVEL SECURITY;
UPDATE "business" SET "made_to_order" = true
WHERE EXISTS (
  SELECT 1 FROM "product"
  WHERE "product"."business_id" = "business"."id" AND "product"."kind" = 'RECIPE'
);
ALTER TABLE "business" FORCE ROW LEVEL SECURITY;
ALTER TABLE "product" FORCE ROW LEVEL SECURITY;
