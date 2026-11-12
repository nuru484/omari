-- Where a branch stands: a point the owner's phone or browser gave, so a
-- business's place is a real one and not only words (design 7.3).
ALTER TABLE "branch" ADD COLUMN "latitude" DECIMAL(8,6),
ADD COLUMN "longitude" DECIMAL(9,6);

-- A point is whole or absent, and it is in or just beside Ghana.
ALTER TABLE "branch" ADD CONSTRAINT "branch_point_whole"
  CHECK (("latitude" IS NULL) = ("longitude" IS NULL));
ALTER TABLE "branch" ADD CONSTRAINT "branch_point_in_ghana"
  CHECK ("latitude" BETWEEN 4.5 AND 11.5 AND "longitude" BETWEEN -3.5 AND 1.5);
