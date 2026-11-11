-- CreateTable
CREATE TABLE "plan" (
    "id" UUID NOT NULL,
    "name" VARCHAR(60) NOT NULL,
    "price" BIGINT NOT NULL,
    "max_branches" INTEGER,
    "max_staff" INTEGER,
    "max_devices" INTEGER,
    "sms_allowance" INTEGER NOT NULL DEFAULT 0,
    "fee_basis_points" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "position" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "plan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscription" (
    "business_id" UUID NOT NULL,
    "plan_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "subscription_pkey" PRIMARY KEY ("business_id")
);

-- CreateIndex
CREATE INDEX "subscription_plan_id_idx" ON "subscription"("plan_id");

-- AddForeignKey
ALTER TABLE "subscription" ADD CONSTRAINT "subscription_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscription" ADD CONSTRAINT "subscription_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "plan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


ALTER TABLE "subscription" ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
CREATE POLICY subscription_tenant ON "subscription"
  USING (business_id = app_business_id());

-- Plans are the platform's: read by everyone, set in the console. A
-- business is put on its plan when it is made, and moved by Omari.
GRANT SELECT ON "plan" TO omari_app;
GRANT SELECT, INSERT, UPDATE ON "plan" TO omari_ops;
GRANT SELECT, INSERT ON "subscription" TO omari_app;
GRANT SELECT, INSERT, UPDATE ("plan_id", "updated_at") ON "subscription" TO omari_ops;

ALTER TABLE "plan" ADD CONSTRAINT plan_amounts CHECK (
  "price" >= 0
  AND ("max_branches" IS NULL OR "max_branches" >= 1)
  AND ("max_staff" IS NULL OR "max_staff" >= 0)
  AND ("max_devices" IS NULL OR "max_devices" >= 1)
  AND "sms_allowance" >= 0
  AND "fee_basis_points" BETWEEN 0 AND 1000
);
-- The plan new businesses start on is offered, and there is one.
ALTER TABLE "plan" ADD CONSTRAINT plan_default_is_offered CHECK (NOT "is_default" OR "active");
CREATE UNIQUE INDEX plan_one_default ON "plan" ("is_default") WHERE "is_default";

-- Until the client sets prices (OPEN-1), one plan with no limits, free,
-- with the fee rate the platform setting it replaces held.
INSERT INTO "plan" ("id", "name", "price", "fee_basis_points", "is_default")
VALUES (
  '019a7000-0000-7000-8000-000000000001', 'Pilot', 0,
  COALESCE((SELECT ("value" #>> '{}')::int FROM "platform_setting"
            WHERE "key" = 'fee.platform_basis_points'), 0),
  true
);
-- Every business so far goes on it. Row-level security binds the tables'
-- owner too, so it is lifted for the copy and put back.
ALTER TABLE "business" NO FORCE ROW LEVEL SECURITY;
ALTER TABLE "subscription" NO FORCE ROW LEVEL SECURITY;
INSERT INTO "subscription" ("business_id", "plan_id")
SELECT "business"."id", "plan"."id" FROM "business", "plan" WHERE "plan"."is_default";
ALTER TABLE "business" FORCE ROW LEVEL SECURITY;
ALTER TABLE "subscription" FORCE ROW LEVEL SECURITY;
DELETE FROM "platform_setting" WHERE "key" = 'fee.platform_basis_points';
