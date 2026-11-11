-- AlterTable
ALTER TABLE "sale" ADD COLUMN     "tax" BIGINT NOT NULL DEFAULT 0,
ADD COLUMN     "tax_inclusive" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "tax_parts" JSONB;

-- AlterTable
ALTER TABLE "sale_line" ADD COLUMN     "tax" BIGINT NOT NULL DEFAULT 0,
ADD COLUMN     "tax_added" BIGINT NOT NULL DEFAULT 0,
ADD COLUMN     "tax_parts" JSONB;

-- AlterTable
ALTER TABLE "sale_return" ADD COLUMN     "tax" BIGINT NOT NULL DEFAULT 0,
ADD COLUMN     "tax_parts" JSONB;

-- AlterTable
ALTER TABLE "sale_return_line" ADD COLUMN     "tax" BIGINT NOT NULL DEFAULT 0;


-- A line's total is its price times count, less its discount, plus the
-- tax that was added on top of it: none where prices hold the tax.
ALTER TABLE "sale_line" DROP CONSTRAINT sale_line_total_check;
ALTER TABLE "sale_line" ADD CONSTRAINT sale_line_total_check
  CHECK ("line_total" = ("unit_price" * "count" + 500) / 1000 - "discount" + "tax_added");
ALTER TABLE "sale_line" ADD CONSTRAINT sale_line_tax_check
  CHECK ("tax" >= 0 AND ("tax_added" = 0 OR "tax_added" = "tax")
    AND ("tax" = 0) = ("tax_parts" IS NULL));
ALTER TABLE "sale" ADD CONSTRAINT sale_tax_check
  CHECK ("tax" >= 0 AND "tax" <= "total" AND ("tax" = 0) = ("tax_parts" IS NULL));
ALTER TABLE "sale_return" ADD CONSTRAINT sale_return_tax_check
  CHECK ("tax" >= 0 AND "tax" <= "total" AND ("tax" = 0) = ("tax_parts" IS NULL));
ALTER TABLE "sale_return_line" ADD CONSTRAINT sale_return_line_tax_check
  CHECK ("tax" >= 0 AND "tax" <= "amount");
