-- The names an invited person is shown. They are not yet a member, so row-level
-- security hides the business and its staff from them; the offer carries both.
ALTER TABLE "invitation" ADD COLUMN "business_name" VARCHAR(120) NOT NULL,
  ADD COLUMN "inviter_name" VARCHAR(80) NOT NULL;
