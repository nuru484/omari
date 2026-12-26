-- Whether the phone app shows the finer stock work: receiving, adjusting,
-- transfers, stocktakes and expiry. Off, it lists what is on hand.
ALTER TABLE "business_settings" ADD COLUMN "app_stock_tools" BOOLEAN NOT NULL DEFAULT false;
GRANT UPDATE ("app_stock_tools") ON "business_settings" TO omari_app;

-- Something a member of a business wrote to Omari, and what Omari answered.
CREATE TABLE "support_request" (
    "business_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "membership_id" UUID NOT NULL,
    "topic" VARCHAR(20) NOT NULL,
    "message" VARCHAR(1000) NOT NULL,
    "reply" VARCHAR(1000),
    "replied_at" TIMESTAMPTZ(6),
    "replied_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "support_request_pkey" PRIMARY KEY ("business_id", "id")
);
ALTER TABLE "support_request" ADD CONSTRAINT "support_request_business_id_membership_id_fkey" FOREIGN KEY ("business_id", "membership_id") REFERENCES "membership"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "support_request_business_id_membership_id_idx" ON "support_request"("business_id", "membership_id");
CREATE INDEX "support_request_replied_at_created_at_idx" ON "support_request"("replied_at", "created_at");

ALTER TABLE "support_request" ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
CREATE POLICY support_request_tenant ON "support_request"
  USING (business_id = app_business_id());
GRANT SELECT, INSERT ON "support_request" TO omari_app;
GRANT SELECT ON "support_request" TO omari_ops;
GRANT UPDATE ("reply", "replied_at", "replied_by") ON "support_request" TO omari_ops;
