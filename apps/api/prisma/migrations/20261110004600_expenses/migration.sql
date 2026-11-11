-- CreateTable
CREATE TABLE "expense_category" (
    "business_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "name" VARCHAR(60) NOT NULL,
    "archived_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "expense_category_pkey" PRIMARY KEY ("business_id","id")
);

-- CreateTable
CREATE TABLE "expense" (
    "business_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "category_id" UUID NOT NULL,
    "amount" BIGINT NOT NULL,
    "spent_on" DATE NOT NULL,
    "note" VARCHAR(300),
    "photo_key" VARCHAR(120),
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMPTZ(6),
    "deleted_by" UUID,
    "delete_reason" VARCHAR(300),

    CONSTRAINT "expense_pkey" PRIMARY KEY ("business_id","id")
);

-- CreateIndex
CREATE INDEX "expense_business_id_spent_on_id_idx" ON "expense"("business_id", "spent_on", "id");

-- AddForeignKey
ALTER TABLE "expense" ADD CONSTRAINT "expense_business_id_branch_id_fkey" FOREIGN KEY ("business_id", "branch_id") REFERENCES "branch"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expense" ADD CONSTRAINT "expense_business_id_category_id_fkey" FOREIGN KEY ("business_id", "category_id") REFERENCES "expense_category"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


ALTER TABLE "expense_category" ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
CREATE POLICY expense_category_tenant ON "expense_category"
  USING (business_id = app_business_id());
ALTER TABLE "expense" ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
CREATE POLICY expense_tenant ON "expense"
  USING (business_id = app_business_id());

GRANT SELECT, INSERT ON "expense_category", "expense" TO omari_app;
GRANT UPDATE ("name", "archived_at") ON "expense_category" TO omari_app;
-- Who recorded an expense, and when, never change.
GRANT UPDATE ("branch_id", "category_id", "amount", "spent_on", "note",
  "photo_key", "updated_at", "deleted_at", "deleted_by", "delete_reason")
  ON "expense" TO omari_app;
GRANT SELECT ON "expense_category", "expense" TO omari_ops;

ALTER TABLE "expense" ADD CONSTRAINT expense_amount CHECK ("amount" > 0);
ALTER TABLE "expense" ADD CONSTRAINT expense_deleted
  CHECK (("deleted_at" IS NULL) = ("deleted_by" IS NULL)
    AND ("deleted_at" IS NULL) = ("delete_reason" IS NULL));
-- One category of a name in use, whatever its capitals.
CREATE UNIQUE INDEX expense_category_name ON "expense_category" ("business_id", lower("name"))
  WHERE "archived_at" IS NULL;
