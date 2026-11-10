-- Products attached later to a sale recorded as an amount (design 7.9).
-- The lines are sale lines; this row marks that they were added afterwards.

-- AlterTable
ALTER TABLE "business_settings" ADD COLUMN     "attach_window_days" INTEGER NOT NULL DEFAULT 7;

-- CreateTable
CREATE TABLE "sale_detail_attachment" (
    "business_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "sale_id" UUID NOT NULL,
    "attached_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sale_detail_attachment_pkey" PRIMARY KEY ("business_id","id")
);

-- CreateIndex
CREATE UNIQUE INDEX "sale_detail_attachment_business_id_sale_id_key" ON "sale_detail_attachment"("business_id", "sale_id");

-- AddForeignKey
ALTER TABLE "sale_detail_attachment" ADD CONSTRAINT "sale_detail_attachment_business_id_sale_id_fkey" FOREIGN KEY ("business_id", "sale_id") REFERENCES "sale"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_detail_attachment" ADD CONSTRAINT "sale_detail_attachment_business_id_attached_by_fkey" FOREIGN KEY ("business_id", "attached_by") REFERENCES "membership"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


ALTER TABLE "business_settings" ADD CONSTRAINT business_settings_attach_check
  CHECK ("attach_window_days" >= 0);

ALTER TABLE "sale_detail_attachment" ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
CREATE POLICY sale_detail_attachment_tenant ON "sale_detail_attachment"
  USING (business_id = app_business_id());

-- Written once. The sale's own money still has no UPDATE grant (INV-3).
GRANT SELECT, INSERT ON "sale_detail_attachment" TO omari_app;
GRANT SELECT ON "sale_detail_attachment" TO omari_ops;
GRANT UPDATE (attach_window_days) ON "business_settings" TO omari_app;
